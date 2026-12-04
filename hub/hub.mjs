#!/usr/bin/env node
// yein Hub — 作者の PC で動く、小さなサーバー。画面はブラウザで開く。
//   node hub/hub.mjs            起動して、ブラウザで開く
//   node hub/hub.mjs --no-open  ブラウザを開かない
// 設定（環境変数）
//   YEIN_HUB_HOME  プロジェクトの置き場（既定: 書類フォルダの yein-projects）
//   YEIN_HUB_PORT  待ち受けるポート（既定: 4717。使われていたら空いている番号）
// 守り
//   ・127.0.0.1 だけで待つ（外からは入れない）
//   ・Host と Origin を確かめる（ほかのサイトや、プレビュー中のゲームから Hub を操作できないように）
//   ・依存ゼロ（Node の標準機能だけ）
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "./lib/wsmini.js";
import { createRooms } from "./lib/rooms.mjs";
import { createProjects, TEMPLATES, ID_RE } from "./lib/projects.mjs";
import { createHistory } from "./lib/history.mjs";
import { cleanDoc, defaultDoc, renderRule } from "./lib/rule.mjs";
import { createLan } from "./lib/lan.mjs";
import { ensureAssets } from "./tools/make-assets.mjs";
import { createDepotClient } from "./lib/depot-client.mjs";

export const VERSION = "0.3.0"; // hub/version.json と同じにする（テストで確かめる）
const UPDATE_URL = "https://raw.githubusercontent.com/dvyozakura/yein-studio/master/hub/version.json"; // 新しい版の知らせ（公開している git の中のファイル）
const UPDATE_LINKS = new Set(["github.com", "dev.yein.jp", "yein.jp"]); // 知らせに付ける行き先は、ここだけ
const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "public");
const RUNTIME = path.join(HERE, "runtime");
const ASSETS = path.join(HERE, "assets");
const ENGINE = path.join(HERE, "engine");
export const PACKS = { cards: "トランプ", dice: "サイコロ", chips: "チップ" };
const BANNED_PORTS = new Set([1001, 1002, 8789, 3000, 3001, 1111]); // 本番などが使う番号。Hub は絶対に使わない
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8" };

// プレビューのときだけ、ゲームの先頭に入れる小さな部品。エラーと console を Hub のログへ送る（ゲームのフォルダは書き換えない）
const LOG_TAP = `<script>(function(){var P=window.parent;if(!P||P===window)return;function S(l,a){try{var t=[].map.call(a,function(x){if(x instanceof Error)return x.stack||x.message;if(typeof x==="object"){try{return JSON.stringify(x)}catch(e){return String(x)}}return String(x)}).join(" ");P.postMessage({yeinHubLog:true,level:l,text:t.slice(0,2000)},"*")}catch(e){}}["log","info","warn","error"].forEach(function(l){var o=console[l];console[l]=function(){S(l,arguments);return o.apply(console,arguments)}});window.addEventListener("error",function(e){S("error",[(e.message||"エラー")+(e.filename?" ("+(String(e.filename).split("/").pop().split("?")[0]||"index.html")+":"+e.lineno+")":"")])});window.addEventListener("unhandledrejection",function(e){S("error",["Promise: "+(e.reason&&(e.reason.stack||e.reason.message)||e.reason)])})})();</script>`;

export async function startHub({ home = process.env.YEIN_HUB_HOME || path.join(os.homedir(), "Documents", "yein-projects"), port = process.env.YEIN_HUB_PORT ?? 4717, quiet = false, depotUrl = process.env.YEIN_DEPOT_URL || "https://dev.yein.jp", lanAddresses = null, updateUrl = process.env.YEIN_HUB_UPDATE_URL || UPDATE_URL, onQuit = null, appWindow = false } = {}) {
  const shell = { onQuit, appWindow }; // 起動した側が、あとから入れることもある（アプリの窓を開いたあと）
  port = Number(port);
  if (!Number.isInteger(port) || port < 0 || port > 65535 || BANNED_PORTS.has(port)) throw new Error(`ポート ${port} は使えません`);
  ensureAssets(); // 配る素材（トランプなど）が無ければ作る
  const projects = createProjects({ home });
  const history = createHistory({ projects });
  const settingsFile = path.join(home, ".yein-hub.json");
  const readSettings = () => { try { const s = JSON.parse(fs.readFileSync(settingsFile, "utf8")); return s && typeof s === "object" ? s : {}; } catch { return {}; } };
  const writeSettings = (s) => { fs.mkdirSync(projects.home, { recursive: true }); fs.writeFileSync(settingsFile + "~", JSON.stringify(s, null, 2) + "\n"); fs.renameSync(settingsFile + "~", settingsFile); };
  const depot = createDepotClient({ projects, history, readSettings, writeSettings, defaultUrl: depotUrl });
  const publicSettings = () => { const s = readSettings(); const { depot: _d, ...rest } = s; return rest; }; // 倉庫の合言葉は、画面には渡さない
  const sse = new Map(); // projectId -> Set<res>
  const emit = (id, event, data) => { for (const res of sse.get(id) || []) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  const rooms = createRooms({ findGame: (id) => (projects.exists(id) ? { id } : null), log: (room, entry) => emit(room.gameId, "log", { run: room.run, ...entry }) });

  let origin = ""; // http://127.0.0.1:<port>
  const lan = createLan({ projects, rooms, publicDir: PUBLIC, runtimeDir: RUNTIME, quiet, addresses: lanAddresses });
  // 新しい版があるかを、公開している git のファイルで確かめる。送るものは無い（ファイルを1つ読むだけ）。
  // 自動では 6時間に1回まで。設定で止められる。つながらないときは、だまって何も出さない。
  let updateCache = null;
  async function checkUpdate(force) {
    const base = { ok: true, current: VERSION, auto: readSettings().updateCheck !== false };
    if (!updateUrl || updateUrl === "off") return { ...base, off: true };
    if (!force && !base.auto) return base;
    if (!force && updateCache && Date.now() - updateCache.at < 6 * 3600 * 1000) return { ...base, ...updateCache.data };
    let data = { checked: false };
    try {
      const r = await fetch(updateUrl, { signal: AbortSignal.timeout(4000), redirect: "error", headers: { Accept: "application/json" } });
      const text = r.ok ? (await r.text()).slice(0, 4000) : "";
      const j = text ? JSON.parse(text) : null;
      if (j && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(String(j.version))) {
        let link = ""; try { const u = new URL(String(j.url || "")); if (u.protocol === "https:" && UPDATE_LINKS.has(u.hostname)) link = u.href; } catch {}
        data = { checked: true, latest: j.version, newer: newer(j.version, VERSION), notes: String(j.notes || "").replace(/[\u0000-\u001f]/g, " ").slice(0, 300), url: link };
      }
    } catch {}
    if (data.checked) updateCache = { at: Date.now(), data };
    return { ...base, ...data };
  }
  const hostsOk = () => new Set([`127.0.0.1:${address.port}`, `localhost:${address.port}`]);
  let address = { port: 0 };

  const send = (res, status, body, type = "application/json; charset=utf-8", extra = {}) => { res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra }); res.end(body); };
  const json = (res, obj, status = 200) => send(res, status, JSON.stringify(obj));
  const readRaw = (req, max) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > max) { reject(new Error("too big")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
  const readBody = (req, max = 256 * 1024) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > max) { reject(new Error("too big")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch { reject(new Error("bad json")); } });
    req.on("error", reject);
  });
  function serveFile(res, fp, { inject = null, sandboxed = false, sandbox = false } = {}) {
    let st; try { st = fs.statSync(fp); } catch { return send(res, 404, "見つかりません", "text/plain; charset=utf-8"); }
    if (!st.isFile()) return send(res, 404, "見つかりません", "text/plain; charset=utf-8");
    const type = MIME[path.extname(fp).toLowerCase()] || "application/octet-stream";
    const head = { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    if (sandboxed) head["Access-Control-Allow-Origin"] = "*"; // ゲームは sandbox の中（出どころが null）なので、自分のファイルを読めるようにする
    // プロジェクトのページは、直接ひらいても囲いの中で動かす（Hub と同じ出どころにしない。Hub の API をさわれないように）
    if (sandbox && type.startsWith("text/html")) head["Content-Security-Policy"] = "sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-pointer-lock allow-downloads";
    if (inject && type.startsWith("text/html")) {
      let html = fs.readFileSync(fp, "utf8");
      const at = html.search(/<head[^>]*>/i);
      html = at >= 0 ? html.replace(/<head[^>]*>/i, (m) => m + inject) : inject + html;
      res.writeHead(200, head); return res.end(html);
    }
    res.writeHead(200, { ...head, "Content-Length": st.size });
    fs.createReadStream(fp).pipe(res);
  }
  function reveal(dir) {
    const cmd = process.platform === "win32" ? ["explorer.exe", [dir]] : process.platform === "darwin" ? ["open", [dir]] : ["xdg-open", [dir]];
    try { const c = spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true }); c.on("error", () => {}); c.unref(); return true; } catch { return false; }
  }

  async function api(req, res, url) {
    const parts = url.pathname.split("/").filter(Boolean).slice(1); // ["projects", id, ...]
    const m = req.method;
    // 書き換える操作は、Hub の画面からの頼みだけ受ける
    if (m !== "GET") {
      if (req.headers["x-yein-hub"] !== "1" || (req.headers.origin && req.headers.origin !== origin)) return json(res, { ok: false, error: "Hub の画面からだけ使えます" }, 403);
    } else if (req.headers.origin && req.headers.origin !== origin) return json(res, { ok: false, error: "Hub の画面からだけ使えます" }, 403);

    if (parts[0] === "hub" && m === "GET") return json(res, { ok: true, hub: true, version: VERSION, home: projects.home, platform: process.platform, templates: TEMPLATES, settings: publicSettings(), packs: PACKS, depot: depot.state(), appWindow: !!shell.appWindow, canQuit: typeof shell.onQuit === "function", node: process.execPath, mcp: path.join(HERE, "mcp.mjs") });
    if (parts[0] === "settings" && m === "PUT") {
      const b = await readBody(req);
      const cur = readSettings();
      if (typeof b.updateCheck === "boolean") cur.updateCheck = b.updateCheck;
      if (b.author && typeof b.author === "object") cur.author = { name: String(b.author.name ?? "").trim().slice(0, 40), id: String(b.author.id ?? "").trim().replace(/^@/, "").slice(0, 40) };
      writeSettings(cur);
      return json(res, { ok: true, settings: publicSettings() });
    }
    // --- Hub を終わる（画面のメニューから）---
    if (parts[0] === "quit" && m === "POST") {
      if (typeof shell.onQuit !== "function") return json(res, { ok: false, error: "この Hub は、ここからは終われません" }, 400);
      json(res, { ok: true }); setTimeout(() => shell.onQuit(), 150); return;
    }
    // --- 新しい版の知らせ ---
    if (parts[0] === "update" && m === "GET") return json(res, await checkUpdate(url.searchParams.get("force") === "1"));
    // --- スマホで試す（同じ Wi-Fi のスマホ用に、別の入口を開く）---
    if (parts[0] === "lan") {
      if (parts.length === 1 && m === "GET") return json(res, lan.info());
      if (m !== "POST") return json(res, { ok: false, error: "見つかりません" }, 404);
      if (parts[1] === "start") { const r = await lan.start(); return json(res, r, r.ok ? 200 : 400); }
      if (parts[1] === "stop") return json(res, lan.stop());
      if (parts[1] === "run") return json(res, lan.setRun(await readBody(req)));
      return json(res, { ok: false, error: "見つかりません" }, 404);
    }
    // --- 倉庫（投稿と審査）---
    if (parts[0] === "depot") {
      const send2 = (r) => { const { res: _r, status: _s, ...rest } = r; return json(res, rest, rest.ok ? 200 : 400); };
      if (parts.length === 1 && m === "GET") return send2(await depot.me());
      if (m !== "POST") return json(res, { ok: false, error: "見つかりません" }, 404);
      const b = await readBody(req);
      if (parts[1] === "login") return send2(await depot.login(String(b.loginId || "").trim(), String(b.password || ""), b.url));
      if (parts[1] === "logout") return send2(await depot.logout());
      if (parts[1] === "submit") { const pid = String(b.project || ""); if (!ID_RE.test(pid) || !projects.exists(pid)) return json(res, { ok: false, error: "プロジェクトが見つかりません" }, 404); return send2(await depot.submit(pid, String(b.version || ""))); }
      if (parts[1] === "withdraw") return send2(await depot.withdraw(String(b.id || "")));
      if (parts[1] === "admin") {
        if (parts[2] === "overview") return send2(await depot.overview());
        if (parts[2] === "fetch") return send2(await depot.fetchForReview(String(b.id || "")));
        if (parts[2] === "decide") return send2(await depot.decide(String(b.id || ""), String(b.action || ""), String(b.note || "")));
        if (parts[2] === "game") return send2(await depot.gameSettings(String(b.id || ""), { stage: b.stage, limitMB: b.limitMB, owners: b.owners }));
        if (parts[2] === "unpublish") return send2(await depot.unpublish(String(b.id || "")));
      }
      return json(res, { ok: false, error: "見つかりません" }, 404);
    }
    if (parts[0] === "home" && parts[1] === "reveal" && m === "POST") { fs.mkdirSync(projects.home, { recursive: true }); return json(res, { ok: reveal(projects.home) }); }
    if (parts[0] === "home" && parts[1] === "trash" && m === "POST") { const bin = path.join(projects.home, ".trash"); fs.mkdirSync(bin, { recursive: true }); return json(res, { ok: reveal(bin) }); }
    if (parts[0] === "projects") {
      if (parts.length === 1 && m === "GET") return json(res, { ok: true, home: projects.home, projects: projects.list() });
      if (parts.length === 1 && m === "POST") {
        const b = await readBody(req);
        const r = projects.create(b);
        if (r.ok && b.author && typeof b.author === "object") { const cur = readSettings(); cur.author = { name: String(b.author.name ?? "").trim().slice(0, 40), id: String(b.author.id ?? "").trim().replace(/^@/, "").slice(0, 40) }; try { fs.writeFileSync(settingsFile, JSON.stringify(cur, null, 2) + "\n"); } catch {} }
        return json(res, r, r.ok ? 200 : 400);
      }
      const id = parts[1];
      if (!ID_RE.test(id || "") || !projects.exists(id)) return json(res, { ok: false, error: "プロジェクトが見つかりません" }, 404);
      if (parts.length === 2 && m === "GET") return json(res, { ok: true, project: projects.detail(id) });
      if (parts.length === 2 && m === "DELETE") { // プロジェクトを消す（置き場の .trash へ動かす）。先に、フォルダの見はりを止める
        const set = sse.get(id); if (set) { set.stopWatch?.(); for (const r of set) r.end(); sse.delete(id); }
        const r = projects.trash(id); return json(res, r, r.ok ? 200 : 400);
      }
      if (parts[2] === "game" && m === "PUT") { const r = projects.updateGame(id, await readBody(req)); return json(res, r, r.ok ? 200 : 400); }
      if (parts[2] === "reveal" && m === "POST") return json(res, { ok: reveal(projects.dirOf(id)) });
      // --- アプリアイコンの画像（画面で正方形の PNG にしてから届く）。icon.png として置き、game.json の iconImage に書く ---
      if (parts[2] === "icon" && m === "POST") {
        if (String(req.headers["content-type"] || "").split(";")[0].trim() !== "image/png") return json(res, { ok: false, error: "PNG の画像だけ受け取れます" }, 400);
        let buf; try { buf = await readRaw(req, 2 * 1024 * 1024); } catch { return json(res, { ok: false, error: "画像が大きすぎます（2MB まで）" }, 413); }
        if (buf.length < 24 || buf.subarray(0, 8).toString("latin1") !== "\x89PNG\r\n\x1a\n") return json(res, { ok: false, error: "画像として読めませんでした" }, 400);
        projects.writeAtomic(path.join(projects.dirOf(id), "icon.png"), buf);
        const r = projects.setIconImage(id, "icon.png"); return json(res, r, r.ok ? 200 : 400);
      }
      if (parts[2] === "icon" && m === "DELETE") { const r = projects.setIconImage(id, null); return json(res, r, r.ok ? 200 : 400); } // 画像を外す（ファイルは消さない。game.json から書き方を外すだけ）
      const reply = (r) => json(res, r, r.ok ? 200 : 400);
      // --- リリースとバックアップ ---
      if (parts[2] === "history" && m === "GET") return json(res, { ok: true, next: history.nextVersions(id), releases: history.listReleases(id), backups: history.listBackups(id) });
      if (parts[2] === "releases") {
        if (parts.length === 3 && m === "POST") return reply(history.createRelease(id, await readBody(req)));
        const ver = String(parts[3] || "");
        if (parts[4] === "zip" && m === "GET") {
          const f = history.releaseZipPath(id, ver);
          if (!f) return json(res, { ok: false, error: "そのリリースはありません" }, 404);
          res.writeHead(200, { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${id}-v${ver}.zip"`, "Content-Length": fs.statSync(f).size, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
          return fs.createReadStream(f).pipe(res);
        }
        if (parts[4] === "restore" && m === "POST") return reply(history.restoreRelease(id, ver));
        if (parts.length === 4 && m === "DELETE") return reply(history.deleteRelease(id, ver));
      }
      if (parts[2] === "backups") {
        if (parts.length === 3 && m === "POST") { const b = await readBody(req); return reply(b.auto ? history.autoBackup(id, "プレビューの前") : history.backup(id, { label: b.label, auto: false, force: true })); }
        const name = String(parts[3] || "");
        if (parts[4] === "restore" && m === "POST") return reply(history.restoreBackup(id, name));
        if (parts.length === 4 && m === "DELETE") return reply(history.deleteBackup(id, name));
      }
      // --- ファイルとフォルダ（左の一覧・コードの場面）---
      if (parts[2] === "files") {
        if (m === "GET") return reply(projects.readText(id, url.searchParams.get("path")));
        const b = await readBody(req, 1200 * 1024);
        if (m === "POST" && parts[3] === "rename") return reply(projects.renameEntry(id, b.from, b.to));
        if (m === "POST") return reply(projects.createEntry(id, b.path, { dir: !!b.dir, content: b.content }));
        if (m === "PUT") return reply(projects.writeText(id, b.path, b.content));
        if (m === "DELETE") { history.backup(id, { label: `「${String(b.path).slice(0, 40)}」を消す前`, auto: true, force: false }); return reply(projects.removeEntry(id, b.path)); } // 消す前の状態を残す
      }
      // --- エンジンのプロジェクト（部品・値・ルール）---
      if (parts[2] === "engine") {
        if (m === "GET") { const project = projects.getEngine(id); return json(res, project ? { ok: true, project } : { ok: false, error: "これはエンジンのプロジェクトではありません" }, project ? 200 : 404); }
        if (m === "PUT") {
          if (!projects.getEngine(id)) return json(res, { ok: false, error: "これはエンジンのプロジェクトではありません" }, 404);
          const b = await readBody(req, 2 * 1024 * 1024);
          return json(res, { ok: true, project: projects.setEngine(id, b.project) });
        }
      }
      // --- 素材（トランプなど）を入れる ---
      if (parts[2] === "packs" && m === "POST") {
        const b = await readBody(req);
        const pack = String(b.pack || "");
        if (!Object.hasOwn(PACKS, pack)) return json(res, { ok: false, error: "その素材はありません" }, 400);
        const from = path.join(ASSETS, pack), to = path.join(projects.dirOf(id), pack);
        fs.mkdirSync(to, { recursive: true });
        let n = 0; for (const f of fs.readdirSync(from)) { fs.copyFileSync(path.join(from, f), path.join(to, f)); n++; }
        return json(res, { ok: true, files: n, folder: pack });
      }
      // --- 遊び方ページ（ブロックで書く）---
      if (parts[2] === "rule") {
        const dir = projects.dirOf(id), draft = path.join(dir, "rule.yein.json");
        const game = projects.readGame(id);
        if (m === "GET") {
          let doc = null; try { doc = cleanDoc(JSON.parse(fs.readFileSync(draft, "utf8"))); } catch {}
          let html = null; try { html = fs.readFileSync(path.join(dir, "rule.html"), "utf8").slice(0, 400000); } catch {}
          return json(res, { ok: true, doc, html, fallback: defaultDoc(game), hasCards: fs.existsSync(path.join(dir, "cards", "sA.svg")) });
        }
        if (m === "PUT") {
          const b = await readBody(req, 1024 * 1024);
          const doc = cleanDoc(b.doc);
          if (b.first) history.backup(id, { label: "遊び方ページをブロックで書く前", auto: true, force: false }); // 手で書いた rule.html を上書きする前に残す
          projects.writeAtomic(draft, JSON.stringify(doc, null, 2) + "\n");
          projects.writeAtomic(path.join(dir, "rule.html"), renderRule(game, id, doc));
          return json(res, { ok: true, doc });
        }
      }
      // --- 画像を入れる（遊び方ページ用。ブラウザで小さくしてから届く）---
      if (parts[2] === "images" && m === "POST") {
        const type = String(req.headers["content-type"] || "").split(";")[0].trim();
        const ext = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif" }[type];
        if (!ext) return json(res, { ok: false, error: "画像（png・jpg・webp・gif）だけ入れられます" }, 400);
        let buf; try { buf = await readRaw(req, 3 * 1024 * 1024); } catch { return json(res, { ok: false, error: "画像が大きすぎます（3MB まで）" }, 413); }
        const magic = { webp: buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP", jpg: buf[0] === 0xff && buf[1] === 0xd8, png: buf.subarray(1, 4).toString("latin1") === "PNG", gif: buf.subarray(0, 3).toString("latin1") === "GIF" }[ext];
        if (!magic) return json(res, { ok: false, error: "画像として読めませんでした" }, 400);
        const sub = url.searchParams.get("dir") === "img" ? "img" : "rule-img"; // img = ゲームの中で使う画像、rule-img = 遊び方ページの画像
        const dir = path.join(projects.dirOf(id), sub);
        fs.mkdirSync(dir, { recursive: true });
        let base = decodeURIComponent(String(req.headers["x-file-name"] || "")).toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "image";
        let name = `${base}.${ext}`; for (let i = 2; fs.existsSync(path.join(dir, name)); i++) name = `${base}-${i}.${ext}`;
        fs.writeFileSync(path.join(dir, name), buf);
        return json(res, { ok: true, src: sub + "/" + name, bytes: buf.length });
      }
      if (parts[2] === "events" && m === "GET") {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
        res.write(": ok\n\n");
        let set = sse.get(id);
        if (!set) { set = new Set(); sse.set(id, set); set.stopWatch = projects.watch(id, (files) => {
          // ほかのエディタ（VS Code など）で scripts の中を直したら、エンジンのゲームを作り直す
          if (files.some((f) => f.startsWith("scripts/")) && !files.includes("index.html")) { try { projects.rebuildEngine(id); } catch (e) { if (!quiet) console.error("[hub] 作り直せませんでした", e); } }
          emit(id, "change", { files });
        }); }
        set.add(res);
        const ping = setInterval(() => res.write(": ping\n\n"), 25000);
        req.on("close", () => { clearInterval(ping); set.delete(res); if (set.size === 0) { set.stopWatch?.(); sse.delete(id); } });
        return;
      }
    }
    return json(res, { ok: false, error: "見つかりません" }, 404);
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!hostsOk().has(String(req.headers.host || ""))) return send(res, 403, "この Hub には、このパソコンからだけ入れます", "text/plain; charset=utf-8");
      let url; try { url = new URL(req.url, origin); decodeURIComponent(url.pathname); } catch { return send(res, 400, "アドレスが正しくありません", "text/plain; charset=utf-8"); }
      const p = decodeURIComponent(url.pathname);
      if (p.startsWith("/api/")) return await api(req, res, url);
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "使えない頼み方です", "text/plain; charset=utf-8");
      // ゲームから読む共通の部品（本番と同じ場所）
      if (p === "/yein-sdk.js" || p === "/yein-assets.js" || p === "/game-base.css" || p === "/rule-base.css") return serveFile(res, path.join(RUNTIME, p.slice(1)), { sandboxed: true });
      // プロジェクトのファイル（本番と同じ /games/<id>/...）
      const g = /^\/games\/([a-z0-9-]+)\/(.*)$/.exec(p);
      if (g) {
        const game = projects.readGame(g[1]);
        const rel = g[2] || (game && typeof game.entry === "string" ? game.entry : "index.html");
        const fp = game ? projects.resolveFile(g[1], rel) : null;
        if (!fp) return send(res, 404, "見つかりません", "text/plain; charset=utf-8");
        return serveFile(res, fp, { sandboxed: true, sandbox: true, inject: url.searchParams.has("hubseat") ? LOG_TAP : null });
      }
      // エンジンの編集画面で使うもの（画面の見え方を描くページ。囲いの中で動かす）
      if (p.startsWith("/hub-engine/")) {
        const name = p.slice(12);
        if (!["engine.js", "engine.css", "design.html", "design-boot.js"].includes(name)) return send(res, 404, "見つかりません", "text/plain; charset=utf-8");
        if (name !== "design.html") return serveFile(res, path.join(ENGINE, name), { sandboxed: true });
        const pid = url.searchParams.get("p") || "";
        if (!ID_RE.test(pid) || !projects.exists(pid)) return send(res, 404, "見つかりません", "text/plain; charset=utf-8");
        return send(res, 200, fs.readFileSync(path.join(ENGINE, "design.html"), "utf8").replace("__BASE__", `/games/${pid}/`), "text/html; charset=utf-8", { "Content-Security-Policy": "sandbox allow-scripts" });
      }
      // 配る素材の見本（Hub の画面で絵を見せる）
      if (p.startsWith("/hub-assets/")) { const fp = path.join(ASSETS, ...p.slice(12).split("/")); if (!/^[A-Za-z0-9./-]+$/.test(p.slice(12)) || p.includes("..") || !fp.startsWith(ASSETS + path.sep)) return send(res, 404, "見つかりません", "text/plain; charset=utf-8"); return serveFile(res, fp); }
      // Hub の画面
      const rel = p === "/" || /^\/(p|new|mcp|depot)(\/|$)/.test(p) ? "index.html" : p.slice(1);
      if (rel.includes("..") || rel.includes("\\")) return send(res, 404, "見つかりません", "text/plain; charset=utf-8");
      const fp = path.join(PUBLIC, rel);
      if (!fp.startsWith(PUBLIC + path.sep)) return send(res, 404, "見つかりません", "text/plain; charset=utf-8");
      const hubPage = rel.endsWith(".html");
      if (hubPage) res.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'");
      return serveFile(res, fp);
    } catch (e) {
      if (!quiet) console.error("[hub]", e);
      try { if (!res.headersSent) json(res, { ok: false, error: "Hub の中でうまくいきませんでした" }, 500); else res.end(); } catch {}
    }
  });

  const wss = new WebSocketServer({ server, path: "/ws" });
  wss.on("connection", (ws, req) => {
    // 部屋につなげるのは Hub の画面だけ（プレビュー中のゲームは出どころが null なので入れない）
    if (!hostsOk().has(String(req.headers.host || "")) || req.headers.origin !== origin) return ws.terminate();
    rooms.connection(ws);
  });
  const beat = setInterval(() => { for (const ws of wss.clients) { if (ws.isAlive === false) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 30000);
  beat.unref();

  const listen = (p) => new Promise((resolve, reject) => { server.once("error", reject); server.listen(p, "127.0.0.1", () => { server.off("error", reject); resolve(); }); });
  try { await listen(port); }
  catch (e) { if (e.code !== "EADDRINUSE" || port === 0) throw e; const err = new Error("in use"); err.code = "EADDRINUSE"; err.port = port; throw err; }
  address = server.address();
  if (BANNED_PORTS.has(address.port)) { server.close(); throw new Error(`ポート ${address.port} は使えません`); }
  origin = `http://127.0.0.1:${address.port}`;

  const close = () => new Promise((resolve) => {
    clearInterval(beat); rooms.stop(); lan.stop();
    for (const set of sse.values()) { set.stopWatch?.(); for (const res of set) res.end(); }
    for (const ws of wss.clients) ws.terminate();
    server.close(() => resolve()); server.closeAllConnections?.();
  });
  return { url: origin, port: address.port, home: projects.home, close, shell };
}

// ---- アプリの窓 ----
// Hub の画面は、ブラウザのタブではなく「アプリの窓」で開く（アドレスの欄やタブが無い、Hub だけの窓）。
// パソコンに入っている Edge か Chrome の「アプリの窓」の機能を使う（Windows には Edge が初めから入っている）。
// 窓のための設定は、ふだんのブラウザとは別の場所に置く（拡張機能やログインは、まざらない）。
export function findAppBrowser() {
  const list = [];
  if (process.platform === "win32") {
    for (const root of [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA]) {
      if (!root) continue;
      list.push(path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"), path.join(root, "Google", "Chrome", "Application", "chrome.exe"));
    }
    list.sort((a, b) => a.includes("chrome.exe") - b.includes("chrome.exe")); // Edge を先に
  } else if (process.platform === "darwin") {
    for (const app of ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"]) list.push(`/Applications/${app}.app/Contents/MacOS/${app}`, path.join(os.homedir(), `Applications/${app}.app/Contents/MacOS/${app}`));
  } else list.push("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge");
  for (const f of list) { try { if (fs.statSync(f).isFile()) return f; } catch {} }
  return null;
}
export function appWindowDir() {
  if (process.platform === "win32" && process.env.LOCALAPPDATA) return path.join(process.env.LOCALAPPDATA, "yein-hub", "window");
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", "yein-hub", "window");
  return path.join(os.homedir(), ".yein-hub", "window");
}
// 窓を開く。開けたら、その窓のプロセスを返す（閉じられたら exit が起きる）。開けなければ null
export function openAppWindow(url, { exe = findAppBrowser(), dir = appWindowDir() } = {}) {
  if (!exe) return null;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const c = spawn(exe, [`--app=${url}`, `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", "--window-size=1440,900", "--disable-features=Translate", "--disable-background-mode"], { stdio: "ignore", windowsHide: false });
    c.on("error", () => {});
    return c;
  } catch { return null; }
}

function openBrowser(url) {
  const cmd = process.platform === "win32" ? ["cmd.exe", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { const c = spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true, windowsHide: true }); c.on("error", () => {}); c.unref(); } catch {}
}
async function alreadyRunning(port) {
  try { const r = await fetch(`http://127.0.0.1:${port}/api/hub`, { signal: AbortSignal.timeout(1500) }); const j = await r.json(); return !!(j && j.hub); } catch { return false; }
}

// 直接起動されたとき
const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const noOpen = process.argv.includes("--no-open");
  const useBrowser = process.argv.includes("--browser"); // ふだんのブラウザで開く（アプリの窓にしない）
  const want = Number(process.env.YEIN_HUB_PORT ?? 4717);
  let hub;
  try { hub = await startHub({ port: want }); }
  catch (e) {
    if (e.code === "EADDRINUSE") {
      if (await alreadyRunning(want)) { // もう動いている: その Hub の窓を、もう1つ開くだけ
        const url = `http://127.0.0.1:${want}`; console.log(`yein Hub はもう動いています: ${url}`);
        if (!noOpen) { const w = useBrowser ? null : openAppWindow(url); if (w) { w.unref(); await new Promise((r) => setTimeout(r, 1500)); } else openBrowser(url); }
        process.exit(0);
      }
      hub = await startHub({ port: 0 }); // ほかのソフトが使っていたら、空いている番号で
    } else { console.error("yein Hub を起動できませんでした:", e.message); process.exit(1); }
  }
  console.log(`yein Hub ${VERSION}`);
  console.log(`  画面:               ${hub.url}`);
  console.log(`  プロジェクトの置き場: ${hub.home}`);
  let win = null, stopping = false;
  const stop = () => { if (stopping) return; stopping = true; try { win?.kill(); } catch {} hub.close().then(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
  hub.shell.onQuit = stop; // 画面の「yein Hub を終わる」から
  if (!noOpen) {
    win = useBrowser ? null : openAppWindow(hub.url);
    if (win) {
      hub.shell.appWindow = true;
      const openedAt = Date.now();
      // 窓を閉じたら、Hub も終わる。開いてすぐ消えたとき（窓を開けなかった）は、ふだんのブラウザで開き直す
      win.on("exit", () => { if (stopping) return; if (Date.now() - openedAt < 2500) { win = null; hub.shell.appWindow = false; console.log("  アプリの窓を開けなかったので、ブラウザで開きます"); openBrowser(hub.url); } else stop(); });
      console.log("  窓を閉じると、yein Hub も終わります");
    } else { openBrowser(hub.url); console.log("  止めるときは、画面の「ファイル」→「yein Hub を終わる」を押します"); }
  }
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
}
