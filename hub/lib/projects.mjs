// プロジェクト（= yein のゲームのフォルダ）の一覧・新規作成・設定の読み書き。
// プロジェクトは作者の PC の「プロジェクトの置き場」（HOME）の下に、1ゲーム1フォルダで置く。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkDir, LIMITS as CHECK_LIMITS, ALLOWED_EXT } from "./checks.mjs";
import { STARTERS, cleanProject, writeEngineProject, readEngineProject } from "./engine.mjs";
import { SCRIPT_STARTERS } from "./starters.mjs";
import { cleanDoc, renderRule } from "./rule.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES_DIR = path.join(HERE, "..", "templates");
export const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const IGNORE = (name) => name.startsWith(".") || name === "node_modules" || name.endsWith("~") || name === "Thumbs.db";

export const TEMPLATES = [
  { id: "engine-quiz", name: "エンジン: クイズ", hint: "コードなし。部品とルールだけで動く見本", minPlayers: 1, maxPlayers: 16, engine: true, rule: "quiz" },
  { id: "engine-blank", name: "エンジン: 白紙", hint: "コードなし。部品を置いて、ルールを選んで作る", minPlayers: 1, maxPlayers: 16, engine: true, rule: "blank" },
  { id: "engine-hilo", name: "エンジン: ハイ&ロー", hint: "yoin を賭ける見本。当てた人で場の yoin を分ける", minPlayers: 1, maxPlayers: 16, engine: true, icon: "🃏" },
  { id: "engine-king", name: "エンジン: 王様ゲーム", hint: "ひとりずつに、くじをこっそり配る見本", minPlayers: 2, maxPlayers: 16, engine: true, icon: "👑" },
  { id: "engine-eight", name: "エンジン: エイトルール", hint: "番を回す・脱落・かくれたルールの見本", minPlayers: 1, maxPlayers: 8, engine: true, icon: "🎱" },
  { id: "engine-bluff", name: "エンジン: ブラフ", hint: "手札を伏せて出す・うそを指摘する見本", minPlayers: 2, maxPlayers: 7, engine: true, icon: "🤥" },
  { id: "simultaneous", name: "同時に出す", hint: "全員がこっそり選んで、そろったら見せ合う", minPlayers: 2, maxPlayers: 12 },
  { id: "turns", name: "順番に1人ずつ", hint: "番が回ってきた人だけが動かせる", minPlayers: 2, maxPlayers: 8 },
  { id: "quiz", name: "クイズ", hint: "4つから答えを選ぶ。早く正しく答えるほど高い点", minPlayers: 1, maxPlayers: 16 },
  { id: "cards", name: "トランプ", hint: "次のカードは大きい？小さい？ トランプの素材つき", minPlayers: 1, maxPlayers: 16, packs: ["cards"] },
  { id: "vote", name: "話し合って投票", hint: "ひとりだけ違うお題。話してから投票する", minPlayers: 3, maxPlayers: 12 },
  { id: "blank", name: "白紙", hint: "部屋につながるだけの、いちばん小さい形", minPlayers: 1, maxPlayers: 16 },
];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const str = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };

export function createProjects({ home }) {
  const dirOf = (id) => path.join(home, id);
  const ensureHome = () => fs.mkdirSync(home, { recursive: true });

  function readGame(id) {
    try { const g = JSON.parse(fs.readFileSync(path.join(dirOf(id), "game.json"), "utf8")); return g && typeof g === "object" && !Array.isArray(g) ? g : null; } catch { return null; }
  }
  function authorOf(v) {
    if (v && typeof v === "object") return { name: str(v.name, 40), id: str(v.id, 40).replace(/^@/, "") };
    if (typeof v === "string") return { name: "", id: v.replace(/^@/, "") };
    return { name: "", id: "" };
  }
  function summary(id) {
    const g = readGame(id);
    if (!g) return null;
    let mtime = 0;
    try { for (const f of walk(id, 400)) mtime = Math.max(mtime, f.mtime); } catch {}
    return { id, name: str(g.name, 60) || id, description: str(g.description, 200), icon: str(g.icon, 8) || "🎲", iconImage: typeof g.iconImage === "string" ? g.iconImage : null, minPlayers: int(g.minPlayers, 1, 16, 2), maxPlayers: int(g.maxPlayers, 1, 16, 8), minutes: int(g.minutes, 1, 180, 5), tags: Array.isArray(g.tags) ? g.tags.map((t) => str(t, 20)).filter(Boolean).slice(0, 3) : [], author: authorOf(g.author), entry: typeof g.entry === "string" ? g.entry : "index.html", mtime };
  }
  function list() {
    ensureHome();
    const out = [];
    for (const d of fs.readdirSync(home, { withFileTypes: true })) {
      if (!d.isDirectory() || !ID_RE.test(d.name)) continue;
      const s = summary(d.name);
      if (s) out.push(s);
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  }
  function* walk(id, max = 2000, rel = "") {
    const base = path.join(dirOf(id), rel);
    let n = 0;
    for (const d of fs.readdirSync(base, { withFileTypes: true }).sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name))) {
      if (IGNORE(d.name) || d.isSymbolicLink()) continue;
      const r = rel ? rel + "/" + d.name : d.name;
      if (d.isDirectory()) { yield { path: r, dir: true, size: 0, mtime: 0 }; for (const x of walk(id, max - n, r)) { yield x; if (++n >= max) return; } }
      else { const st = fs.statSync(path.join(base, d.name)); yield { path: r, dir: false, size: st.size, mtime: st.mtimeMs }; if (++n >= max) return; }
    }
  }
  // 提出前チェック（lib/checks.mjs）。Hub だけが使う下書き（*.yein.json）は見ない
  const limitOf = () => CHECK_LIMITS.totalBytes; // いまは全部 100MB（許可されたゲームの 1GB は、倉庫とつないでから）
  function problems(id) {
    let files; try { files = [...walk(id)]; } catch { return [{ level: "error", text: "フォルダを読めませんでした" }]; }
    return checkDir(dirOf(id), files.filter((f) => !/\.yein\.json$/.test(f.path)), limitOf(id));
  }
  function detail(id) {
    const s = summary(id);
    if (!s) return null;
    const files = [...walk(id)];
    return { ...s, engine: fs.existsSync(path.join(dirOf(id), "project.yein.json")), dir: dirOf(id), files, bytes: files.reduce((a, f) => a + f.size, 0), limitBytes: limitOf(id), problems: problems(id) };
  }

  function cleanSettings(b, prev = {}) {
    const g = { ...prev };
    if ("name" in b) g.name = str(b.name, 60);
    if ("description" in b) g.description = str(b.description, 200);
    if ("icon" in b) g.icon = [...str(b.icon, 16)].slice(0, 4).join("") || "🎲";
    if ("minPlayers" in b) g.minPlayers = int(b.minPlayers, 1, 16, 2);
    if ("maxPlayers" in b) g.maxPlayers = int(b.maxPlayers, 1, 16, 8);
    if (g.minPlayers > g.maxPlayers) g.maxPlayers = g.minPlayers;
    if ("minutes" in b) g.minutes = int(b.minutes, 1, 180, 5);
    if ("tags" in b && Array.isArray(b.tags)) g.tags = b.tags.map((t) => str(t, 20)).filter(Boolean).slice(0, 3);
    if ("author" in b) { const a = authorOf(b.author); if (a.name || a.id) g.author = { name: a.name || a.id, id: a.id }; else delete g.author; }
    return g;
  }
  function updateGame(id, body) {
    const prev = readGame(id);
    if (!prev) return { ok: false, error: "プロジェクトが見つかりません" };
    const next = cleanSettings(body, prev);
    if (!next.name) return { ok: false, error: "ゲームの名前を入れてください" };
    writeAtomic(path.join(dirOf(id), "game.json"), JSON.stringify(next, null, 2) + "\n");
    if (next.name !== prev.name) rebuildEngine(id); // エンジンのゲームは、名前が index.html にも入っている
    return { ok: true };
  }
  function writeAtomic(file, text) { const tmp = file + ".hubtmp~"; fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); }

  function create(body) {
    ensureHome();
    const id = String(body.id ?? "").trim().toLowerCase();
    if (!ID_RE.test(id)) return { ok: false, field: "id", error: "ID は英小文字・数字・ハイフンで、2〜40文字にしてください（例: card-battle）" };
    if (fs.existsSync(dirOf(id))) return { ok: false, field: "id", error: "同じ ID のプロジェクトがもうあります" };
    const tpl = TEMPLATES.find((t) => t.id === body.template) || TEMPLATES.at(-1);
    const g = cleanSettings({ name: body.name, description: body.description, icon: body.icon || "🎲", minPlayers: body.minPlayers ?? tpl.minPlayers, maxPlayers: body.maxPlayers ?? tpl.maxPlayers, minutes: body.minutes ?? 5, tags: body.tags || [], author: body.author });
    if (!g.name) return { ok: false, field: "name", error: "ゲームの名前を入れてください" };
    const game = { name: g.name, description: g.description, icon: g.icon, minPlayers: g.minPlayers, maxPlayers: g.maxPlayers, minutes: g.minutes, tags: g.tags, ...(g.author ? { author: g.author } : {}), entry: "index.html" };
    const vars = { NAME: esc(game.name), DESC: esc(game.description || `${game.name}で遊ぼう`), ICON: esc(game.icon), ID: id, MIN: game.minPlayers, MAX: game.maxPlayers, MINUTES: game.minutes, PLAYERS: game.minPlayers === game.maxPlayers ? `${game.minPlayers}人` : `${game.minPlayers}〜${game.maxPlayers}人`, TAGS: game.tags.map((t) => `<li>#${esc(t)}</li>`).join("") };
    const fill = (s) => s.replace(/\{\{([A-Z]+)\}\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    const dir = dirOf(id);
    fs.mkdirSync(dir);
    try {
      fs.writeFileSync(path.join(dir, "game.json"), JSON.stringify(game, null, 2) + "\n");
      if (tpl.engine) { // エンジンのプロジェクト: 下書き（project.yein.json）から index.html を作る
        const extra = SCRIPT_STARTERS[tpl.id] || null; // スクリプトつきの見本は、scripts フォルダも作る
        for (const [name, code] of Object.entries(extra?.files || {})) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), code); }
        const raw = JSON.stringify(extra ? extra.project : STARTERS[tpl.id]()).replaceAll("{{NAME}}", JSON.stringify(game.name).slice(1, -1)).replaceAll("{{ICON}}", JSON.stringify(game.icon).slice(1, -1));
        writeEngineProject({ dir, project: cleanProject(JSON.parse(raw)), game, writeAtomic, assetsDir: path.join(HERE, "..", "assets") });
      } else fs.writeFileSync(path.join(dir, "index.html"), fill(fs.readFileSync(path.join(TEMPLATES_DIR, tpl.id + ".html"), "utf8")));
      const ruleDoc = SCRIPT_STARTERS[tpl.id]?.rule;
      if (ruleDoc) { const doc = cleanDoc(ruleDoc); fs.writeFileSync(path.join(dir, "rule.yein.json"), JSON.stringify(doc, null, 2) + "\n"); fs.writeFileSync(path.join(dir, "rule.html"), renderRule(game, id, doc)); } // 遊び方ページも、ブロックで直せる形で入れる
      else fs.writeFileSync(path.join(dir, "rule.html"), fill(fs.readFileSync(path.join(TEMPLATES_DIR, "rule." + (tpl.rule || tpl.id) + ".html"), "utf8")));
      for (const pack of tpl.packs || []) { const from = path.join(HERE, "..", "assets", pack); fs.mkdirSync(path.join(dir, pack)); for (const f of fs.readdirSync(from)) if (!f.startsWith(".")) fs.copyFileSync(path.join(from, f), path.join(dir, pack, f)); } // ひな形が使う素材
    } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
    return { ok: true, id };
  }

  // ---- エンジンのプロジェクト ----
  const assetsDir = path.join(HERE, "..", "assets");
  const getEngine = (id) => readEngineProject(dirOf(id));
  function setEngine(id, input) { const project = cleanProject(input); writeEngineProject({ dir: dirOf(id), project, game: readGame(id), writeAtomic, assetsDir }); return project; }
  const rebuildEngine = (id) => { const p = getEngine(id); if (p) writeEngineProject({ dir: dirOf(id), project: p, game: readGame(id), writeAtomic, assetsDir }); };

  // ---- ファイルとフォルダを作る・書く・名前を変える・消す（Hub の左の一覧と、コードの場面から）----
  const TEXT_EXT = ["html", "js", "css", "json", "txt", "md", "svg"];
  const GENERATED = ["index.html", "engine.js", "engine.css"]; // エンジンのプロジェクトでは Hub が作るファイル
  const fail = (error) => ({ ok: false, error });
  function entry(id, rel, { file = null } = {}) { // 場所を確かめて { rel, fp, ext } を返す。だめなら { error }
    rel = String(rel ?? "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const segs = rel.split("/");
    if (!rel || rel.length > 200 || segs.length > 8 || segs.some((p) => !p || p.length > 80 || p.startsWith(".") || p.endsWith(".") || p.endsWith(" ") || /[\\:*?"<>|\u0000-\u001f]/.test(p) || p === "node_modules")) return fail("名前に使えない文字があります（\\ : * ? \" < > | と、点で始まる名前は使えません）");
    if (/\.yein\.json$/.test(rel)) return fail("これは Hub が使うファイルです");
    const base = segs.at(-1), ext = base.includes(".") ? base.split(".").pop().toLowerCase() : "";
    if (file === true && !ALLOWED_EXT.includes(ext)) return fail(`ファイルの名前は、終わりを .${TEXT_EXT.slice(0, 4).join(" .")} などにしてください（使える種類: ${ALLOWED_EXT.join("・")}）`);
    const fp = path.join(dirOf(id), ...segs);
    if (!fp.startsWith(dirOf(id) + path.sep)) return fail("場所が正しくありません");
    return { rel, fp, ext, base };
  }
  const locked = (id, rel) => rel === "game.json" || (getEngine(id) && GENERATED.includes(rel));
  const touchesScripts = (rel) => rel === "scripts" || rel.startsWith("scripts/");
  function createEntry(id, rel, { dir = false, content = "" } = {}) {
    const e = entry(id, rel, { file: !dir }); if (e.error) return e;
    if (fs.existsSync(e.fp)) return fail("同じ名前のものが、もうあります");
    if (dir) fs.mkdirSync(e.fp, { recursive: true });
    else { if (!TEXT_EXT.includes(e.ext)) return fail("ここから作れるのは、文字のファイル（html・js・css・json・txt・md・svg）だけです。画像や音は、フォルダに入れてください"); fs.mkdirSync(path.dirname(e.fp), { recursive: true }); fs.writeFileSync(e.fp, String(content ?? "").slice(0, 1024 * 1024)); }
    if (touchesScripts(e.rel)) rebuildEngine(id);
    return { ok: true, path: e.rel };
  }
  function readText(id, rel) {
    const e = entry(id, rel); if (e.error) return e;
    let st; try { st = fs.statSync(e.fp); } catch { return fail("そのファイルはありません"); }
    if (!st.isFile()) return fail("そのファイルはありません");
    if (!TEXT_EXT.includes(e.ext)) return fail("このファイルは、Hub の中では開けません（文字のファイルだけ開けます）");
    if (st.size > 1024 * 1024) return fail("大きすぎて開けません（1MB まで）");
    return { ok: true, path: e.rel, content: fs.readFileSync(e.fp, "utf8"), mtime: st.mtimeMs, generated: !!locked(id, e.rel) && e.rel !== "game.json" };
  }
  function writeText(id, rel, content) {
    const e = entry(id, rel, { file: true }); if (e.error) return e;
    if (!TEXT_EXT.includes(e.ext)) return fail("このファイルは、Hub の中では書けません");
    if (locked(id, e.rel)) return fail(e.rel === "game.json" ? "game.json は「ゲームの設定」から変えてください" : "これは Hub のエンジンが作るファイルです。エンジンの場面か、scripts フォルダのファイルを直してください");
    if (!fs.existsSync(e.fp)) return fail("そのファイルはありません");
    const text = String(content ?? ""); if (Buffer.byteLength(text) > 1024 * 1024) return fail("大きすぎます（1MB まで）");
    writeAtomic(e.fp, text);
    if (touchesScripts(e.rel)) rebuildEngine(id);
    return { ok: true, mtime: fs.statSync(e.fp).mtimeMs };
  }
  function renameEntry(id, from, to) {
    const a = entry(id, from); if (a.error) return a;
    let st; try { st = fs.statSync(a.fp); } catch { return fail("それは見つかりません"); }
    const b = entry(id, to, { file: st.isFile() }); if (b.error) return b;
    if (locked(id, a.rel) || locked(id, b.rel)) return fail("このファイルの名前は変えられません");
    if (fs.existsSync(b.fp)) return fail("同じ名前のものが、もうあります");
    fs.mkdirSync(path.dirname(b.fp), { recursive: true }); fs.renameSync(a.fp, b.fp);
    const p = getEngine(id);
    if (p && (touchesScripts(a.rel) || touchesScripts(b.rel))) { // 部品や画面に付けたスクリプトなら、付け先も直す
      const fix = (x) => { if (x.script === a.rel) x.script = b.rel; else if (x.script && x.script.startsWith(a.rel + "/")) x.script = b.rel + x.script.slice(a.rel.length); };
      for (const s of p.screens) { fix(s); s.parts.forEach(fix); }
      setEngine(id, p);
    }
    return { ok: true, path: b.rel };
  }
  function removeEntry(id, rel) {
    const e = entry(id, rel); if (e.error) return e;
    if (locked(id, e.rel)) return fail("このファイルは消せません");
    if (!fs.existsSync(e.fp)) return fail("それは見つかりません");
    fs.rmSync(e.fp, { recursive: true, force: true });
    const p = touchesScripts(e.rel) ? getEngine(id) : null;
    if (p) { const drop = (x) => { if (x.script === e.rel || (x.script && x.script.startsWith(e.rel + "/"))) delete x.script; }; for (const s of p.screens) { drop(s); s.parts.forEach(drop); } setEngine(id, p); } // 付けていた部品からも外す
    return { ok: true };
  }

  // プロジェクトの中のファイルの場所（外へ出る書き方は断る）
  function resolveFile(id, rel) {
    if (!ID_RE.test(id)) return null;
    const base = dirOf(id);
    const parts = String(rel).split("/");
    if (parts.some((p) => p === "" || p === "." || p === ".." || p.includes("\\") || p.includes(":") || p.startsWith("."))) return null;
    const fp = path.join(base, ...parts);
    if (fp !== base && !fp.startsWith(base + path.sep)) return null;
    try { const real = fs.realpathSync(fp), realBase = fs.realpathSync(base); if (real !== realBase && !real.startsWith(realBase + path.sep)) return null; } catch { return null; }
    return fp;
  }

  // 保存を見張る。変わったら（少しまとめてから）知らせる
  function watch(id, onChange) {
    const dir = dirOf(id);
    let timer = null, w = null, files = new Set();
    try {
      w = fs.watch(dir, { recursive: true }, (ev, name) => {
        const n = String(name || "").replace(/\\/g, "/");
        if (n && n.split("/").some(IGNORE)) return;
        if (n) files.add(n);
        clearTimeout(timer);
        timer = setTimeout(() => { const list = [...files]; files = new Set(); onChange(list); }, 180);
      });
      w.on("error", () => {});
    } catch {}
    return () => { clearTimeout(timer); try { w?.close(); } catch {} };
  }

  // プロジェクトを消す。フォルダは、置き場の中の「.trash」へ動かす（まちがえても、そこから戻せる）
  function trash(id) {
    if (!ID_RE.test(id) || !fs.existsSync(path.join(dirOf(id), "game.json")) && !fs.existsSync(dirOf(id))) return { ok: false, error: "プロジェクトが見つかりません" };
    const bin = path.join(home, ".trash"); fs.mkdirSync(bin, { recursive: true });
    const d = new Date(), p2 = (n) => String(n).padStart(2, "0");
    let name = `${id}-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`, n = 1;
    while (fs.existsSync(path.join(bin, name))) name = name.replace(/(-\d+)?$/, "") + "-" + ++n;
    try { fs.renameSync(dirOf(id), path.join(bin, name)); }
    catch (e) { return { ok: false, error: e.code === "EBUSY" || e.code === "EPERM" || e.code === "EACCES" ? "フォルダを、ほかのソフトが使っています。エディタやエクスプローラーを閉じてから、もう一度ためしてください" : "消せませんでした" }; }
    return { ok: true, movedTo: path.join(bin, name), trash: bin };
  }
  // game.json の iconImage（アプリアイコンの画像の場所）を書く・外す
  function setIconImage(id, value) {
    const g = readGame(id); if (!g) return { ok: false, error: "game.json を読めません" };
    if (value) g.iconImage = value; else delete g.iconImage;
    writeAtomic(path.join(dirOf(id), "game.json"), JSON.stringify(g, null, 2) + "\n");
    return { ok: true, iconImage: value || null };
  }
  return { home, trash, setIconImage, list, detail, summary, readGame, updateGame, create, resolveFile, watch, dirOf, problems, limitOf, getEngine, setEngine, rebuildEngine, createEntry, readText, writeText, renameEntry, removeEntry, files: (id) => [...walk(id)], writeAtomic, exists: (id) => ID_RE.test(id) && !!readGame(id) };
}
