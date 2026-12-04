// Hub から倉庫（dev.yein.jp）へつなぐ所。ログインの合言葉は Hub の設定ファイルに置く（パスワードは置かない）。
// 投稿は、リリースの zip を小分けにして送る。管理者は、審査する投稿を自分の Hub にダウンロードして遊ぶ。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { unzip } from "./zip.mjs";
import { checkProject } from "./checks.mjs";

export function createDepotClient({ projects, history, readSettings, writeSettings, defaultUrl }) {
  const conf = () => { const s = readSettings().depot || {}; return { url: String(s.url || defaultUrl).replace(/\/+$/, ""), token: s.token || null, login: s.login || null, admin: !!s.admin }; };
  const setConf = (patch) => { const s = readSettings(); s.depot = { ...(s.depot || {}), ...patch }; writeSettings(s); };
  async function call(method, p, { body, raw, token = conf().token, timeout = 30000 } = {}) {
    try {
      const r = await fetch(conf().url + p, { method, headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined), signal: AbortSignal.timeout(timeout) });
      if ((r.headers.get("content-type") || "").includes("json")) { const j = await r.json(); if (r.status === 401 && token) setConf({ token: null }); return { status: r.status, ...(j && typeof j === "object" ? j : { ok: false, error: "返事を読めませんでした" }) }; }
      return { status: r.status, ok: r.ok, res: r, error: r.ok ? null : `倉庫がエラーを返しました（${r.status}）` };
    } catch { return { ok: false, status: 0, error: "倉庫につながりません。インターネットにつながっているか、少し待ってから、もう一度ためしてください" }; }
  }
  const state = () => { const c = conf(); return { url: c.url, user: c.token ? { loginId: c.login, admin: c.admin } : null }; };
  async function login(loginId, password, url) {
    if (url) { let u; try { u = new URL(String(url)); } catch { return { ok: false, error: "倉庫の場所が正しくありません" }; } if (u.protocol !== "https:" && !(u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname))) return { ok: false, error: "倉庫の場所は https:// で始まるものにしてください" }; setConf({ url: u.origin, token: null }); }
    const r = await call("POST", "/api/login", { body: { loginId, password }, token: null });
    if (!r.ok) return { ok: false, error: r.error || "ログインできませんでした" };
    setConf({ token: r.token, login: r.user.loginId, admin: !!r.user.admin });
    return { ok: true, ...state() };
  }
  async function logout() { if (conf().token) await call("POST", "/api/logout"); setConf({ token: null, login: null, admin: false }); return { ok: true, ...state() }; }
  async function me() { if (!conf().token) return { ok: true, ...state(), games: [], submissions: [] }; const r = await call("GET", "/api/me"); if (r.status === 401) return { ok: true, ...state(), games: [], submissions: [], expired: true }; if (!r.ok) return r; setConf({ login: r.user.loginId, admin: !!r.user.admin }); return { ok: true, ...state(), games: r.games, submissions: r.submissions, canPublish: r.canPublish }; }
  // リリースを投稿する（小分けで送る。途中で順番がずれたら、倉庫の言う所から続ける）
  async function submit(id, version) {
    if (!conf().token) return { ok: false, error: "先に、yein のアカウントでログインしてください", needLogin: true };
    const file = history.releaseZipPath(id, version);
    if (!file) return { ok: false, error: "そのリリースが見つかりません" };
    const rel = history.listReleases(id).find((r) => r.version === version);
    const buf = fs.readFileSync(file);
    const start = await call("POST", "/api/uploads", { body: { gameId: id, version, note: rel?.note || "", bytes: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex") } });
    if (!start.ok) return { ok: false, error: start.error, needLogin: start.status === 401 };
    const size = Math.max(64 * 1024, Math.min(Number(start.chunkBytes) || 8 * 1024 * 1024, 8 * 1024 * 1024));
    let n = 0, tries = 0;
    while (n * size < buf.length) {
      const r = await call("PUT", `/api/uploads/${start.uploadId}/chunks?n=${n}`, { raw: buf.subarray(n * size, (n + 1) * size), timeout: 120000 });
      if (r.ok) { n = r.next; tries = 0; continue; }
      if (r.status === 409 && Number.isInteger(r.next)) { n = r.next; continue; }
      if (r.status === 0 && ++tries <= 3) { await new Promise((x) => setTimeout(x, 800 * tries)); continue; } // 回線が切れたら、少し待ってやり直す
      return { ok: false, error: r.error || "送れませんでした" };
    }
    const done = await call("POST", `/api/uploads/${start.uploadId}/finish`, { timeout: 120000 });
    if (!done.ok) return { ok: false, error: done.error, problems: done.problems || [] };
    return { ok: true, submission: done.submission, published: !!done.published };
  }
  const withdraw = (subId) => call("POST", `/api/submissions/${encodeURIComponent(subId)}/withdraw`);
  // ---- 管理者 ----
  const overview = () => call("GET", "/api/admin/overview");
  const reviewId = (gameId) => ("review-" + gameId).slice(0, 40).replace(/-+$/, "");
  // 審査する投稿を、自分の Hub にダウンロードして開く（プロジェクト「review-<ID>」になる。遊ぶのは囲いの中）
  async function fetchForReview(subId) {
    const ov = await overview(); if (!ov.ok) return ov;
    const sub = (ov.pending || []).find((s) => s.id === subId); if (!sub) return { ok: false, error: "その投稿は、もう待っていません" };
    const r = await call("GET", `/api/admin/submissions/${encodeURIComponent(subId)}/zip`, { timeout: 300000 });
    if (!r.ok || !r.res) return { ok: false, error: r.error || "ダウンロードできませんでした" };
    const buf = Buffer.from(await r.res.arrayBuffer());
    let entries; try { entries = unzip(buf); } catch (e) { return { ok: false, error: "zip を開けませんでした（" + e.message + "）" }; }
    if (entries.some((e) => e.name.split("/").some((p) => p.startsWith(".")))) return { ok: false, error: "zip の中に、使えない名前があります" };
    const map = new Map(entries.map((e) => [e.name, e.data]));
    const problems = checkProject({ files: entries.map((e) => ({ path: e.name, size: e.data.length })), read: (p) => map.get(p) || Buffer.alloc(0) }); // Hub に入れる前にも、もう一度確かめる
    if (problems.some((p) => p.level === "error")) return { ok: false, error: "チェックで止まったので、開きませんでした", problems };
    const pid = reviewId(sub.gameId), dir = projects.dirOf(pid);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    for (const e of entries) { const fp = path.join(dir, ...e.name.split("/")); if (!fp.startsWith(dir + path.sep)) continue; fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, e.data); }
    return { ok: true, project: pid, submission: sub, problems };
  }
  async function decide(subId, action, note) {
    const ov = await overview(); const sub = ov.ok ? (ov.pending || []).find((s) => s.id === subId) : null;
    const r = await call("POST", `/api/admin/submissions/${encodeURIComponent(subId)}/decide`, { body: { action, note }, timeout: 300000 });
    if (r.ok && sub) { try { fs.rmSync(projects.dirOf(reviewId(sub.gameId)), { recursive: true, force: true }); } catch {} } // 決めたら、試した写しは消す
    return r;
  }
  const gameSettings = (gameId, body) => call("POST", `/api/admin/games/${encodeURIComponent(gameId)}`, { body });
  const unpublish = (gameId) => call("POST", `/api/admin/games/${encodeURIComponent(gameId)}/unpublish`);
  return { state, login, logout, me, submit, withdraw, overview, fetchForReview, decide, gameSettings, unpublish };
}
