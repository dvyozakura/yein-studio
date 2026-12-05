#!/usr/bin/env node
// yein の倉庫（dev.yein.jp）。作者の Hub から投稿（リリースの zip）を受け取り、管理者が決めたら本番の games フォルダへ置く。
//   node depot/depot.mjs      本番用の起動は、人が start-depot.bat で行う（ポート 1001）
// 設定（環境変数。yein-dev/.env に書いてもよい）
//   PORT_DEV        待ち受けるポート（既定 1001）
//   DATA_DIR        倉庫のデータの置き場（既定 yein-dev/data/depot）
//   YEIN_URL        本番 yein の場所（既定 http://127.0.0.1:8789）。ログインの確かめに使う
//   YEIN_GAMES_DIR  本番の games フォルダ。掲載のときだけ書きこむ
//   ADMIN_LOGIN     管理者の yein の ID（例: partsofd）
// 考え方
//   ・作りかけと版の履歴は預からない。預かるのは「審査を待つ zip（開かない・配らない・動かさない）」と記録だけ
//   ・アカウントは本番 yein と同じ。ID とパスワードは本番に聞いて確かめるだけで、ここには残さない
//   ・掲載の前に、もう一度 zip を開いてチェックする。server.mjs などは通さない
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { unzip } from "./lib/zip.mjs";
import { checkProject, LIMITS as CHECK_LIMITS } from "./lib/checks.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VERSION = "0.1.0";
export const LIMITS = { chunkBytes: 8 * 1024 * 1024, defaultGameBytes: 100 * 1024 * 1024, maxGameBytes: 1024 * 1024 * 1024, uploadsPerDay: 20, loginPerIpPerMin: 10, uploadTtlMs: 60 * 60 * 1000, tokenTtlMs: 90 * 86400 * 1000, noteChars: 500 };
const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/, VER_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/, LOGIN_RE = /^[A-Za-z0-9_.-]{1,40}$/;
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const rand = (n = 24) => crypto.randomBytes(n).toString("base64url");

export async function startDepot({ port = process.env.PORT_DEV ?? 1001, dataDir = process.env.DATA_DIR ? path.join(process.env.DATA_DIR, "depot") : path.join(HERE, "..", "data", "depot"), yeinUrl = process.env.YEIN_URL || "http://127.0.0.1:8789", gamesDir = process.env.YEIN_GAMES_DIR || "", adminLogin = process.env.ADMIN_LOGIN || "", quiet = false, now = () => Date.now() } = {}) {
  fs.mkdirSync(path.join(dataDir, "pending"), { recursive: true }); fs.mkdirSync(path.join(dataDir, "uploads"), { recursive: true });
  // ---- 記録（小さいので JSON のファイル1つ。書くときは、別名で書いてから入れかえる）----
  const dbFile = path.join(dataDir, "depot.json");
  let db = { games: {}, submissions: [], tokens: {}, log: [] };
  try { const j = JSON.parse(fs.readFileSync(dbFile, "utf8")); if (j && typeof j === "object") db = { games: j.games || {}, submissions: j.submissions || [], tokens: j.tokens || {}, log: j.log || [] }; } catch {}
  const save = () => { fs.writeFileSync(dbFile + "~", JSON.stringify(db, null, 1)); fs.renameSync(dbFile + "~", dbFile); };
  const audit = (who, what, detail = "") => { db.log.push({ at: now(), who, what, detail: String(detail).slice(0, 200) }); if (db.log.length > 2000) db.log.splice(0, db.log.length - 2000); };
  const isAdmin = (login) => !!adminLogin && login.toLowerCase() === adminLogin.toLowerCase();

  // ---- 回数の制限 ----
  const hits = new Map();
  const tooMany = (key, max, windowMs) => { const t = now(), list = (hits.get(key) || []).filter((x) => t - x < windowMs); if (list.length >= max) { hits.set(key, list); return true; } list.push(t); hits.set(key, list); return false; };
  const sweep = setInterval(() => { const t = now(); for (const [k, v] of hits) if (!v.some((x) => t - x < 86400000)) hits.delete(k); for (const [id, u] of uploads) if (t - u.at > LIMITS.uploadTtlMs) dropUpload(id); for (const [k, v] of Object.entries(db.tokens)) if (t - v.at > LIMITS.tokenTtlMs) delete db.tokens[k]; }, 10 * 60 * 1000); sweep.unref();

  // ---- 本番 yein に、ID とパスワードが合っているか聞く（パスワードは残さない）----
  // 本番が同じ PC（127.0.0.1）のときだけ、相手の IP を CF-Connecting-IP で伝える（本番の回数制限のため）。
  // https://yein.jp のように Cloudflare を通るときは付けない（付けると Cloudflare が 403 で断り、ログインできなくなる）。
  const yeinIsLocal = (() => { try { const h = new URL(yeinUrl).hostname; return h === "127.0.0.1" || h === "localhost" || h === "[::1]"; } catch { return false; } })();
  async function askYein(loginId, password, ip) {
    let status = 0;
    try {
      const r = await fetch(yeinUrl + "/api/account/login", { method: "POST", headers: { "Content-Type": "application/json", ...(ip && yeinIsLocal ? { "CF-Connecting-IP": ip } : {}) }, body: JSON.stringify({ loginId, password }), signal: AbortSignal.timeout(8000) });
      status = r.status;
      const j = await r.json();
      if (!j || j.ok === false || !j.account || !j.account.loggedIn) return { ok: false, error: (j && j.error) || "ID かパスワードがちがいます" };
      // 使い終わった本番のセッションは閉じておく（ここでは倉庫の合言葉だけ使う）
      if (j.session) fetch(yeinUrl + "/api/account/logout", { method: "POST", headers: { "Content-Type": "application/json", "X-Yein-Session": j.session }, body: "{}" }).catch(() => {});
      return { ok: true, loginId: String(j.account.loginId || loginId) };
    } catch (e) {
      // 原因を記録に残す（ID・パスワードは書かない）。status が 0 なら届いていない、数字があれば「返事が JSON でなかった」
      if (!quiet) console.error(`[login] 本番 yein（${yeinUrl}）に確かめられませんでした: ${status ? "返事 " + status + "（JSON でない）" : String(e?.cause?.code || e?.name || "error")}`);
      return { ok: false, error: "yein につながりません。少し待ってから、もう一度ためしてください", down: true };
    }
  }

  // ---- 途中の送信（小分け）----
  const uploads = new Map(); // id -> { login, gameId, version, note, bytes, sha256, got, next, file, at }
  const dropUpload = (id) => { const u = uploads.get(id); if (u) { try { fs.rmSync(u.file, { force: true }); } catch {} uploads.delete(id); } };
  const limitOf = (gameId) => Math.min(LIMITS.maxGameBytes, db.games[gameId]?.limitBytes || LIMITS.defaultGameBytes);
  const pendingFile = (subId) => path.join(dataDir, "pending", subId + ".zip");
  const liveGame = (gameId) => { if (!gamesDir) return false; try { return fs.statSync(path.join(gamesDir, gameId, "game.json")).isFile(); } catch { return false; } };
  const viewSub = (s) => ({ id: s.id, gameId: s.gameId, by: s.by, version: s.version, note: s.note, at: s.at, bytes: s.bytes, zipBytes: s.zipBytes, files: s.files, status: s.status, warnings: s.warnings || [], adminNote: s.adminNote || "", decidedAt: s.decidedAt || null, name: s.name || s.gameId, icon: s.icon || "🎲", direct: !!s.direct });
  const viewGame = (id) => { const g = db.games[id]; return { id, owners: g.owners, stage: g.stage, limitBytes: limitOf(id), live: g.live || null }; };

  // zip を開いて確かめる。返す: { ok, entries, problems, game } / { ok:false, error, problems? }
  function inspect(buf, gameId) {
    let entries;
    try { entries = unzip(buf, { maxFiles: 5000, maxBytes: limitOf(gameId) }); } catch (e) { return { ok: false, error: "zip を開けませんでした（" + e.message + "）" }; }
    if (entries.some((e) => e.name.split("/").some((p) => p.startsWith(".")))) return { ok: false, error: "zip の中に、点で始まる名前のファイルがあります" };
    const map = new Map(entries.map((e) => [e.name, e.data]));
    const problems = checkProject({ files: entries.map((e) => ({ path: e.name, size: e.data.length })), read: (p) => map.get(p) || Buffer.alloc(0), limitBytes: limitOf(gameId) });
    if (problems.some((p) => p.level === "error")) return { ok: false, error: "チェックで止まりました", problems };
    let game = {}; try { game = JSON.parse(map.get("game.json").toString("utf8")); } catch {}
    return { ok: true, entries, problems, game };
  }
  // 本番の games フォルダへ置く。新しいフォルダを作ってから入れかえる（途中で止まっても、今の版は壊れない）
  function publish(sub, buf) {
    if (!gamesDir) return { ok: false, error: "YEIN_GAMES_DIR が決まっていないので、掲載できません" };
    const r = inspect(buf, sub.gameId); // 置く前に、もう一度確かめる
    if (!r.ok) return r;
    const dest = path.join(gamesDir, sub.gameId), tmp = path.join(gamesDir, `.${sub.gameId}.new-${rand(4)}`), old = path.join(gamesDir, `.${sub.gameId}.old-${rand(4)}`);
    try {
      fs.mkdirSync(tmp, { recursive: true });
      for (const e of r.entries) { const fp = path.join(tmp, ...e.name.split("/")); if (!fp.startsWith(tmp + path.sep)) throw new Error("場所が正しくありません"); fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, e.data); }
      const had = fs.existsSync(dest);
      if (had) fs.renameSync(dest, old);
      try { fs.renameSync(tmp, dest); } catch (e) { if (had) fs.renameSync(old, dest); throw e; }
      if (had) fs.rmSync(old, { recursive: true, force: true }); // 古い版は残さない
    } catch (e) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} return { ok: false, error: "games フォルダへ置けませんでした（" + e.message + "）" }; }
    const g = db.games[sub.gameId];
    g.live = { version: sub.version, at: now(), by: sub.by, sha256: sub.sha256, bytes: sub.bytes };
    return { ok: true };
  }

  // ---- HTTP ----
  const send = (res, status, body, type = "application/json; charset=utf-8", extra = {}) => { res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", ...extra }); res.end(body); };
  const json = (res, obj, status = 200) => send(res, status, JSON.stringify(obj));
  const fail = (res, error, status = 400, extra = {}) => json(res, { ok: false, error, ...extra }, status);
  const readRaw = (req, max) => new Promise((resolve, reject) => { let size = 0; const chunks = []; req.on("data", (c) => { size += c.length; if (size > max) { reject(new Error("too big")); req.destroy(); } else chunks.push(c); }); req.on("end", () => resolve(Buffer.concat(chunks))); req.on("error", reject); });
  const readJson = async (req, max = 64 * 1024) => { const b = await readRaw(req, max); try { const j = JSON.parse(b.toString("utf8") || "{}"); return j && typeof j === "object" ? j : {}; } catch { return {}; } };
  const ipOf = (req) => String(req.headers["cf-connecting-ip"] || req.socket.remoteAddress || "").slice(0, 64);
  const auth = (req) => { const m = /^Bearer ([A-Za-z0-9_-]{20,80})$/.exec(String(req.headers.authorization || "")); if (!m) return null; const t = db.tokens[sha(m[1])]; if (!t || now() - t.at > LIMITS.tokenTtlMs) return null; return { login: t.login, admin: isAdmin(t.login), key: sha(m[1]) }; };

  async function api(req, res, url) {
    const p = url.pathname.split("/").filter(Boolean).slice(1), m = req.method, ip = ipOf(req);
    if (p[0] === "info" && m === "GET") return json(res, { ok: true, depot: true, version: VERSION, limits: { gameBytes: LIMITS.defaultGameBytes, chunkBytes: LIMITS.chunkBytes } });
    if (p[0] === "login" && m === "POST") {
      if (tooMany("login:" + ip, LIMITS.loginPerIpPerMin, 60000)) return fail(res, "ためす回数が多すぎます。1分待ってください", 429);
      const b = await readJson(req);
      const loginId = String(b.loginId || "").trim(), password = String(b.password || "");
      if (!LOGIN_RE.test(loginId) || !password || password.length > 200) return fail(res, "ID かパスワードがちがいます", 401);
      const r = await askYein(loginId, password, ip);
      if (!r.ok) return fail(res, r.error, r.down ? 503 : 401);
      const token = rand(32);
      db.tokens[sha(token)] = { login: r.loginId, at: now() }; audit(r.loginId, "login"); save();
      return json(res, { ok: true, token, user: { loginId: r.loginId, admin: isAdmin(r.loginId) } });
    }
    const me = auth(req);
    if (!me) return fail(res, "ログインが必要です", 401);
    if (p[0] === "logout" && m === "POST") { delete db.tokens[me.key]; save(); return json(res, { ok: true }); }
    if (p[0] === "me" && m === "GET") {
      const mine = Object.keys(db.games).filter((id) => db.games[id].owners.includes(me.login)).map(viewGame);
      return json(res, { ok: true, user: { loginId: me.login, admin: me.admin }, games: mine, submissions: db.submissions.filter((s) => s.by === me.login).slice(-50).reverse().map(viewSub), canPublish: !!gamesDir });
    }
    // ---- 投稿（小分けで送る）----
    if (p[0] === "uploads") {
      if (p.length === 1 && m === "POST") {
        const b = await readJson(req);
        const gameId = String(b.gameId || ""), version = String(b.version || ""), bytes = Number(b.bytes), hash = String(b.sha256 || "").toLowerCase();
        if (!ID_RE.test(gameId)) return fail(res, "ゲームの ID が正しくありません");
        if (!VER_RE.test(version)) return fail(res, "リリースの番号が正しくありません");
        if (!Number.isInteger(bytes) || bytes < 22 || !/^[0-9a-f]{64}$/.test(hash)) return fail(res, "送り方が正しくありません");
        const g = db.games[gameId];
        if (g && !g.owners.includes(me.login)) return fail(res, "この ID は、ほかの人のゲームが使っています。別の ID にしてください", 403);
        if (!g && liveGame(gameId) && !me.admin) return fail(res, "この ID は、もう yein にあるゲームが使っています。別の ID にしてください", 403);
        if (bytes > limitOf(gameId)) return fail(res, `大きすぎます（上限 ${Math.round(limitOf(gameId) / 1048576)}MB）`, 413);
        if (tooMany("up:" + me.login, LIMITS.uploadsPerDay, 86400000)) return fail(res, "今日は、これ以上投稿できません（1日 20 回まで）", 429);
        for (const [uid, u] of uploads) if (u.login === me.login && u.gameId === gameId) dropUpload(uid);
        const id = rand(12), file = path.join(dataDir, "uploads", id + ".part");
        fs.writeFileSync(file, "");
        uploads.set(id, { login: me.login, gameId, version, note: String(b.note || "").replace(/\r/g, "").slice(0, LIMITS.noteChars), bytes, sha256: hash, got: 0, next: 0, file, at: now() });
        return json(res, { ok: true, uploadId: id, chunkBytes: LIMITS.chunkBytes });
      }
      const u = uploads.get(String(p[1] || ""));
      if (!u || u.login !== me.login) return fail(res, "送信が見つかりません。最初からやり直してください", 404);
      if (p[2] === "chunks" && m === "PUT") {
        const n = Number(url.searchParams.get("n"));
        if (n !== u.next) return json(res, { ok: false, error: "順番がちがいます", next: u.next }, 409); // 途中で切れたら、ここから続ける
        let buf; try { buf = await readRaw(req, LIMITS.chunkBytes); } catch { return fail(res, "1回に送る分が大きすぎます", 413); }
        if (!buf.length || u.got + buf.length > u.bytes) { dropUpload(p[1]); return fail(res, "送った大きさが、はじめの約束とちがいます", 400); }
        fs.appendFileSync(u.file, buf); u.got += buf.length; u.next++; u.at = now();
        return json(res, { ok: true, got: u.got, next: u.next });
      }
      if (p[2] === "finish" && m === "POST") {
        if (u.got !== u.bytes) return json(res, { ok: false, error: "まだ全部届いていません", next: u.next, got: u.got }, 409);
        const buf = fs.readFileSync(u.file); dropUpload(p[1]);
        if (sha(buf) !== u.sha256) return fail(res, "届いた中身が、送ったものとちがいます。もう一度送ってください");
        const r = inspect(buf, u.gameId);
        if (!r.ok) return fail(res, r.error, 400, { problems: r.problems || [] });
        // 新しいゲームなら、ここで持ち主を決める（最初の投稿は、必ず審査あり）
        let g = db.games[u.gameId];
        if (!g) g = db.games[u.gameId] = { owners: [me.login], stage: "review", limitBytes: 0, createdAt: now(), live: null };
        // 同じゲームの「待っている投稿」は1つだけ。前のものは消す
        for (const s of db.submissions) if (s.gameId === u.gameId && s.status === "pending") { s.status = "replaced"; s.decidedAt = now(); try { fs.rmSync(pendingFile(s.id), { force: true }); } catch {} }
        const sub = { id: rand(9), gameId: u.gameId, by: me.login, version: u.version, note: u.note, at: now(), bytes: r.entries.reduce((a, e) => a + e.data.length, 0), zipBytes: buf.length, files: r.entries.length, sha256: u.sha256, status: "pending", warnings: r.problems.map((x) => (x.file ? x.file + ": " : "") + x.text).slice(0, 30), name: String(r.game.name || u.gameId).slice(0, 60), icon: String(r.game.icon || "🎲").slice(0, 8) };
        // yoin を使うゲームは、いつも審査あり
        const usesYoin = r.entries.some((e) => /\.(html|js)$/i.test(e.name) && e.data.length < 2 * 1024 * 1024 && /\byoin\s*\.\s*(stake|payout|refund|add|pot)\b/.test(e.data.toString("utf8")));
        if (g.stage === "direct" && g.live && !usesYoin) { // 直接公開: 更新だけ・チェックを通ったらそのまま本番へ
          const pr = publish(sub, buf);
          if (!pr.ok) return fail(res, pr.error, 400, { problems: pr.problems || [] });
          sub.status = "published"; sub.direct = true; sub.decidedAt = now();
          db.submissions.push(sub); audit(me.login, "direct-publish", `${u.gameId} v${u.version}`); save();
          return json(res, { ok: true, submission: viewSub(sub), published: true });
        }
        fs.writeFileSync(pendingFile(sub.id), buf);
        db.submissions.push(sub); audit(me.login, "submit", `${u.gameId} v${u.version}`); save();
        return json(res, { ok: true, submission: viewSub(sub), published: false });
      }
    }
    if (p[0] === "submissions" && p[2] === "withdraw" && m === "POST") {
      const s = db.submissions.find((x) => x.id === p[1]);
      if (!s || s.by !== me.login || s.status !== "pending") return fail(res, "取り下げられる投稿がありません", 404);
      s.status = "withdrawn"; s.decidedAt = now(); try { fs.rmSync(pendingFile(s.id), { force: true }); } catch {}
      audit(me.login, "withdraw", `${s.gameId} v${s.version}`); save();
      return json(res, { ok: true });
    }
    // ---- 管理者だけ ----
    if (p[0] === "admin") {
      if (!me.admin) return fail(res, "管理者だけが使えます", 403);
      if (p[1] === "overview" && m === "GET") return json(res, { ok: true, pending: db.submissions.filter((s) => s.status === "pending").map(viewSub), recent: db.submissions.filter((s) => s.status !== "pending").slice(-30).reverse().map(viewSub), games: Object.keys(db.games).map(viewGame), log: db.log.slice(-60).reverse(), canPublish: !!gamesDir });
      if (p[1] === "submissions") {
        const s = db.submissions.find((x) => x.id === p[2]);
        if (!s) return fail(res, "その投稿はありません", 404);
        if (p[3] === "zip" && m === "GET") {
          if (s.status !== "pending" || !fs.existsSync(pendingFile(s.id))) return fail(res, "この投稿の zip は、もうありません", 404);
          audit(me.login, "download", `${s.gameId} v${s.version}`); save();
          res.writeHead(200, { "Content-Type": "application/zip", "Content-Length": fs.statSync(pendingFile(s.id)).size, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": `attachment; filename="${s.gameId}-v${s.version}.zip"` });
          return fs.createReadStream(pendingFile(s.id)).pipe(res);
        }
        if (p[3] === "decide" && m === "POST") {
          const b = await readJson(req);
          if (s.status !== "pending") return fail(res, "この投稿は、もう決まっています");
          const note = String(b.note || "").replace(/\r/g, "").slice(0, LIMITS.noteChars);
          if (b.action === "publish") {
            let buf; try { buf = fs.readFileSync(pendingFile(s.id)); } catch { return fail(res, "zip が見つかりません"); }
            if (sha(buf) !== s.sha256) return fail(res, "預かっていた zip が、変わっています。掲載をやめました");
            const pr = publish(s, buf);
            if (!pr.ok) return fail(res, pr.error, 400, { problems: pr.problems || [] });
            s.status = "published";
          } else if (b.action === "reject") s.status = "rejected";
          else return fail(res, "「掲載」か「見送り」を選んでください");
          s.adminNote = note; s.decidedAt = now(); try { fs.rmSync(pendingFile(s.id), { force: true }); } catch {} // 決まったら、預かっていた zip は消す
          audit(me.login, s.status, `${s.gameId} v${s.version}`); save();
          return json(res, { ok: true, submission: viewSub(s) });
        }
      }
      if (p[1] === "games" && ID_RE.test(p[2] || "")) {
        const b = m === "POST" ? await readJson(req) : {};
        if (p[3] === "unpublish" && m === "POST") {
          const g = db.games[p[2]];
          if (!g || !g.live) return fail(res, "このゲームは、倉庫から掲載したものではありません", 404);
          if (!gamesDir) return fail(res, "YEIN_GAMES_DIR が決まっていません");
          fs.rmSync(path.join(gamesDir, p[2]), { recursive: true, force: true }); g.live = null;
          audit(me.login, "unpublish", p[2]); save();
          return json(res, { ok: true, game: viewGame(p[2]) });
        }
        if (p.length === 3 && m === "POST") { // 段階・容量・持ち主を決める（まだ無い ID なら、管理者が先に作れる）
          let g = db.games[p[2]];
          if (!g) g = db.games[p[2]] = { owners: [], stage: "review", limitBytes: 0, createdAt: now(), live: null };
          if (b.stage === "review" || b.stage === "direct") g.stage = b.stage;
          if (b.limitMB !== undefined) { const mb = Number(b.limitMB); g.limitBytes = mb > 0 ? Math.min(LIMITS.maxGameBytes, Math.round(mb) * 1048576) : 0; }
          if (Array.isArray(b.owners)) g.owners = [...new Set(b.owners.map((x) => String(x).trim()).filter((x) => LOGIN_RE.test(x)))].slice(0, 10);
          audit(me.login, "game-settings", `${p[2]} ${g.stage} ${Math.round(limitOf(p[2]) / 1048576)}MB ${g.owners.join(",")}`); save();
          return json(res, { ok: true, game: viewGame(p[2]) });
        }
      }
    }
    return fail(res, "見つかりません", 404);
  }

  const PAGE = fs.readFileSync(path.join(HERE, "public", "index.html"), "utf8");
  // タブに出る印（yein の「y.」を、開発用の色にしたもの）
  const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#2b1720"/><g transform="translate(0 -6)"><path d="M168 150 L256 300 M344 150 L230 372 Q212 404 176 404" fill="none" stroke="#fffdf9" stroke-width="64" stroke-linecap="round" stroke-linejoin="round"/><circle cx="372" cy="356" r="30" fill="#f0527f"/></g></svg>';
  const escHtml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hubBox = () => {
    let meta = null; try { meta = JSON.parse(fs.readFileSync(path.join(dataDir, "downloads", "yein-hub.json"), "utf8")); } catch {}
    if (!meta || !fs.existsSync(path.join(dataDir, "downloads", "yein-hub-win-x64.zip"))) return "<p>yein Hub は、いま準備中です。使えるようになったら、ここから受け取れるようにします。</p>";
    return `<p>yein のゲームを作るための道具です。Windows 用（ほかに入れるものはありません）。</p><p><a class="dl" href="/download/yein-hub-win-x64.zip">yein Hub ${escHtml(meta.version)} を受け取る（${(Number(meta.bytes) / 1024 / 1024).toFixed(0)}MB）</a></p><p>zip を全部ひらいて、「yein-hub.exe」をダブルクリックします。</p>${fs.existsSync(path.join(dataDir, "downloads", "yein-hub-mac.zip")) ? `<p><a href="/download/yein-hub-mac.zip">Mac 用はこちら</a>（zip をひらいて、「start-hub.command」を右クリック →「開く」）</p>` : ""}`;
  };
  const server = http.createServer(async (req, res) => {
    try {
      let url; try { url = new URL(req.url, "http://x"); decodeURIComponent(url.pathname); } catch { return send(res, 400, "アドレスが正しくありません", "text/plain; charset=utf-8"); }
      if (url.pathname.startsWith("/api/")) return await api(req, res, url);
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "使えない頼み方です", "text/plain; charset=utf-8");
      // yein Hub の受け取り口（tools/make-dist.mjs --publish で置いた zip だけを出す）
      if (url.pathname === "/download/yein-hub-win-x64.zip" || url.pathname === "/download/yein-hub-mac.zip") {
        const dlName = url.pathname.slice(10);
        const fp = path.join(dataDir, "downloads", dlName);
        let st; try { st = fs.statSync(fp); } catch { return send(res, 404, "まだ準備中です", "text/plain; charset=utf-8"); }
        res.writeHead(200, { "Content-Type": "application/zip", "Content-Length": st.size, "Content-Disposition": `attachment; filename="${dlName}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        if (req.method === "HEAD") return res.end();
        return fs.createReadStream(fp).pipe(res);
      }
      if (url.pathname === "/favicon.svg" || url.pathname === "/favicon.ico") return send(res, 200, FAVICON, "image/svg+xml", { "Cache-Control": "public, max-age=86400" });
      if (url.pathname === "/") return send(res, 200, PAGE.replace("<!--HUB-->", hubBox()), "text/html; charset=utf-8", { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" });
      return send(res, 404, "見つかりません", "text/plain; charset=utf-8");
    } catch (e) { if (!quiet) console.error("[depot]", e); try { if (!res.headersSent) fail(res, "倉庫の中でうまくいきませんでした", 500); else res.end(); } catch {} }
  });
  server.requestTimeout = 120000; server.headersTimeout = 30000;
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(Number(port), "127.0.0.1", resolve); });
  const close = () => new Promise((resolve) => { clearInterval(sweep); for (const id of [...uploads.keys()]) dropUpload(id); server.close(() => resolve()); server.closeAllConnections?.(); });
  return { url: `http://127.0.0.1:${server.address().port}`, port: server.address().port, dataDir, close, _db: () => db };
}

// .env を読む（あれば）。もう決まっている環境変数は変えない
function loadEnv(file) { let text; try { text = fs.readFileSync(file, "utf8"); } catch { return; } for (const line of text.split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2"); } }
const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  loadEnv(path.join(HERE, "..", ".env"));
  try {
    const d = await startDepot();
    console.log(`yein開発ポータル（倉庫） ${VERSION}`); console.log(`  場所:         ${d.url}`); console.log(`  データ:       ${d.dataDir}`);
    console.log(`  本番 yein:    ${process.env.YEIN_URL || "http://127.0.0.1:8789"}`); console.log(`  games フォルダ: ${process.env.YEIN_GAMES_DIR || "（決まっていません。掲載はできません）"}`); console.log(`  管理者:       ${process.env.ADMIN_LOGIN || "（決まっていません）"}`);
    const stop = () => d.close().then(() => process.exit(0)); process.on("SIGINT", stop); process.on("SIGTERM", stop);
  } catch (e) { console.error("倉庫を起動できませんでした:", e.message); process.exit(1); }
}
