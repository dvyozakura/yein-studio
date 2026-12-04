// 「スマホで試す」: 同じ Wi-Fi のスマホから、いま試しているプレビューに入れるようにする。
// ・ふだんの Hub は、このパソコンからしか入れない（127.0.0.1）。ここだけ、たのまれたときに別の入口を開く。
// ・入口には、長いランダムの合言葉（QR に入っている）が要る。合言葉なしでは、席にも部屋にも入れない。
// ・出すのは「席のページ」と「いま試しているプロジェクトのファイル」だけ。Hub の API や、ほかのプロジェクトは出さない。
// ・書きかえる頼みは受けない（GET と WebSocket だけ）。止めるか、Hub を閉じると入口も閉じる。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { WebSocketServer } from "./wsmini.js";

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8" };
const BANNED_PORTS = new Set([1001, 1002, 8789, 3000, 3001, 1111]);
const MAX_PHONES = 4;
const isPrivate = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
// このパソコンの、家の中のアドレス（192.168.x.x など）
export function systemAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === "IPv4" && !a.internal && isPrivate(a.address)) out.push(a.address);
  return out.sort((a, b) => (b.startsWith("192.168.") - a.startsWith("192.168.")) || a.localeCompare(b));
}

const PHONE_PAGE = (nonce) => `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>スマホで試す - yein Hub</title>
<style nonce="${nonce}">
html, body { margin: 0; height: 100%; background: #1c1917; color: #fafaf9; font-family: system-ui, -apple-system, "Hiragino Sans", "Yu Gothic UI", sans-serif; }
iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; background: #fff; }
#msg { position: fixed; inset: 0; display: grid; place-content: center; gap: 8px; padding: 24px; text-align: center; background: #1c1917; }
#msg[hidden] { display: none; }
#msg b { font-size: 18px; } #msg span { font-size: 14px; color: #d6d3d1; line-height: 1.7; }
</style>
</head>
<body>
<iframe id="seat" title="ゲーム" allow="autoplay; fullscreen"></iframe>
<div id="msg" role="status"><b>つないでいます</b><span id="sub"></span></div>
<script nonce="${nonce}">
(function () {
  var t = location.pathname.split("/")[1], frame = document.getElementById("seat"), msg = document.getElementById("msg"), cur = "";
  var d = ""; try { d = localStorage.getItem("yein-hub-phone") || ""; } catch (e) {}
  if (!/^[a-z0-9]{12,32}$/.test(d)) { d = ""; var a = new Uint8Array(12); crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) d += (a[i] % 36).toString(36); try { localStorage.setItem("yein-hub-phone", d); } catch (e) {} }
  function say(title, sub) { msg.hidden = false; msg.firstChild.textContent = title; document.getElementById("sub").textContent = sub || ""; }
  function tick() {
    fetch("/" + t + "/state?d=" + d, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (r) {
      if (!r.ok) { cur = ""; frame.removeAttribute("src"); return say(r.title || "入れません", r.message || ""); }
      var key = r.run + ":" + r.seat;
      if (key !== cur) { cur = key; frame.src = "/play.html?p=" + encodeURIComponent(r.project) + "&seat=" + r.seat + "&seats=" + r.seats + "&run=" + r.run + "&t=" + t; }
      msg.hidden = true;
    }).catch(function () { say("パソコンの Hub につながりません", "同じ Wi-Fi につながっているか、Hub の「スマホで試す」が開いているかを確かめてください。"); });
  }
  setInterval(tick, 2000); tick();
})();
</script>
</body>
</html>
`;

export function createLan({ projects, rooms, publicDir, runtimeDir, quiet = true, addresses = null }) {
  const lanAddresses = addresses ? () => addresses.slice() : systemAddresses; // テストでは、アドレスを決めて渡せる
  let server = null, wss = null, token = "", port = 0, beat = null;
  let cur = null; // { project, run, pc, phones }
  const devices = []; // スマホの目印（来た順）。同じスマホは、やり直しても同じ席
  const hosts = () => new Set(lanAddresses().map((ip) => `${ip}:${port}`));
  const plain = (res, status, text) => { res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }); res.end(text); };
  const json = (res, obj) => { res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }); res.end(JSON.stringify(obj)); };
  function file(res, fp, { game = false, csp = null } = {}) {
    let st; try { st = fs.statSync(fp); } catch { return plain(res, 404, "見つかりません"); }
    if (!st.isFile()) return plain(res, 404, "見つかりません");
    const type = MIME[path.extname(fp).toLowerCase()] || "application/octet-stream";
    const head = { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Length": st.size };
    if (game) { head["Access-Control-Allow-Origin"] = "*"; if (type.startsWith("text/html")) head["Content-Security-Policy"] = "sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-pointer-lock allow-downloads"; }
    if (csp) head["Content-Security-Policy"] = csp;
    res.writeHead(200, head); fs.createReadStream(fp).pipe(res);
  }
  // スマホの席を決める（パソコンの席のうしろ）
  function seatOf(d) {
    let i = devices.indexOf(d);
    if (i < 0) { if (devices.length >= 64) return -1; devices.push(d); i = devices.length - 1; }
    return i;
  }
  function handle(req, res) {
    const host = String(req.headers.host || "");
    if (!hosts().has(host)) return plain(res, 403, "ここには入れません");
    if (req.method !== "GET" && req.method !== "HEAD") return plain(res, 405, "使えない頼み方です");
    let url, p; try { url = new URL(req.url, "http://" + host); p = decodeURIComponent(url.pathname); } catch { return plain(res, 400, "アドレスが正しくありません"); }
    const safe = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
    const m = /^\/([A-Za-z0-9_-]{20,64})\/(state)?$/.exec(p);
    if (m) {
      if (!safe(m[1], token)) return plain(res, 404, "見つかりません");
      if (!m[2]) { const nonce = crypto.randomBytes(12).toString("base64url"); res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'` }); return res.end(PHONE_PAGE(nonce)); }
      const d = String(url.searchParams.get("d") || "");
      if (!/^[a-z0-9]{12,32}$/.test(d)) return json(res, { ok: false, title: "入れません", message: "もう一度、QR を読み取ってください。" });
      if (!cur) return json(res, { ok: false, title: "パソコンで「試す」を押してください", message: "プレビューが始まると、ここにゲームが出ます。" });
      const i = seatOf(d);
      if (i < 0 || i >= cur.phones) return json(res, { ok: false, title: "席がいっぱいです", message: "パソコンの Hub で「スマホの数」を増やしてください。" });
      return json(res, { ok: true, project: cur.project, run: cur.run, seat: cur.pc + i, seats: cur.pc + cur.phones });
    }
    // 席のページ（中身は Hub のものと同じ。合言葉が無いと部屋には入れない）
    if (p === "/play.html") return file(res, path.join(publicDir, "play.html"), { csp: `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://${host}; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'` });
    if (p === "/play.js" || p === "/play.css") return file(res, path.join(publicDir, p.slice(1)));
    if (p === "/yein-sdk.js" || p === "/yein-assets.js" || p === "/game-base.css" || p === "/rule-base.css") return file(res, path.join(runtimeDir, p.slice(1)), { game: true });
    // いま試しているプロジェクトのファイルだけ（下書きの *.yein.json は出さない）
    const g = /^\/games\/([a-z0-9-]+)\/(.*)$/.exec(p);
    if (g && cur && g[1] === cur.project && !/\.yein\.json$/i.test(g[2])) {
      const game = projects.readGame(g[1]);
      const fp = game ? projects.resolveFile(g[1], g[2] || (typeof game.entry === "string" ? game.entry : "index.html")) : null;
      if (fp) return file(res, fp, { game: true });
    }
    return plain(res, 404, "見つかりません");
  }

  async function start() {
    if (server) return info();
    if (!lanAddresses().length) return { ok: false, error: "このパソコンは、Wi-Fi や家のネットワークにつながっていないようです" };
    token = crypto.randomBytes(24).toString("base64url");
    for (let tries = 0; tries < 5; tries++) {
      const s = http.createServer((req, res) => { try { handle(req, res); } catch (e) { if (!quiet) console.error("[lan]", e); try { plain(res, 500, "うまくいきませんでした"); } catch {} } });
      await new Promise((resolve, reject) => { s.once("error", reject); s.listen(0, "0.0.0.0", resolve); });
      if (BANNED_PORTS.has(s.address().port)) { await new Promise((r) => s.close(r)); continue; }
      server = s; port = s.address().port; break;
    }
    if (!server) return { ok: false, error: "入口を開けませんでした" };
    wss = new WebSocketServer({ server, path: "/ws" });
    wss.on("connection", (ws, req) => {
      const host = String(req.headers.host || "");
      let t = ""; try { t = new URL(req.url, "http://" + host).searchParams.get("t") || ""; } catch {}
      const okToken = t.length === token.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(token));
      if (!hosts().has(host) || req.headers.origin !== "http://" + host || !okToken) return ws.terminate();
      // スマホが入れるのは、いま試している部屋の「スマホの席」だけ
      rooms.connection(ws, { guard: (msg) => !!cur && msg.run === cur.run && msg.project === cur.project && Number.isInteger(msg.seat) && msg.seat >= cur.pc && msg.seat < cur.pc + cur.phones && msg.playerId === `hub${msg.seat}-${msg.run}`.slice(0, 40) }) // パソコンの席の人には、なりすませない;
    });
    beat = setInterval(() => { for (const ws of wss.clients) { if (ws.isAlive === false) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 30000);
    beat.unref();
    return info();
  }
  function stop() {
    if (!server) return info();
    clearInterval(beat);
    for (const ws of wss.clients) ws.terminate();
    server.close(); server.closeAllConnections?.();
    server = null; wss = null; token = ""; port = 0; cur = null; devices.length = 0;
    return info();
  }
  // Hub の画面から: いま試している部屋を知らせる
  function setRun(b) {
    if (!server) return info();
    const project = String(b?.project || ""), run = String(b?.run || "");
    if (!run || !projects.exists(project) || !/^[A-Za-z0-9_-]{6,40}$/.test(run)) { cur = null; return info(); }
    const phones = Math.max(1, Math.min(MAX_PHONES, Number(b.phones) || 1));
    cur = { project, run, pc: Math.max(0, Math.min(8 - phones, Number(b.pc) || 0)), phones };
    return info();
  }
  function info() {
    if (!server) return { ok: true, on: false, addresses: lanAddresses().length };
    return { ok: true, on: true, urls: lanAddresses().map((ip) => `http://${ip}:${port}/${token}/`), run: cur?.run || null, project: cur?.project || null, phones: cur?.phones || 0 };
  }
  return { start, stop, setRun, info, get port() { return port; }, get token() { return token; } };
}
