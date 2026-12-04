// エンジンのプロジェクト（project.yein.json）を整えて、ふつうの yein のゲーム（index.html + engine.js + engine.css）にする。
// project.yein.json は Hub だけが使う下書き（リリースには入れない）。ビルドした index.html が、投稿されるゲーム本体。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ENGINE_DIR = path.join(HERE, "..", "engine");
export const PART_TYPES = ["text", "button", "choices", "input", "image", "spacer", "timer", "players", "ranking", "hand", "pile"];
export const VAR_TYPES = ["number", "text", "bool", "cards", "list"];
export const TRIGGERS = ["start", "press", "choose", "input", "card", "allAnswered", "timeup", "screen", "turn"];
export const ACTIONS = ["set", "add", "show", "nextTurn", "firstTurn", "timer", "stopTimer", "clearAnswers", "deck", "deal", "draw", "play", "say", "tell", "end", "call"];
const OPS = ["=", "≠", "<", ">", "≤", "≥"];
const str = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").replace(/\r/g, "").slice(0, max);
const idOf = (v, fallback) => (/^[A-Za-z0-9_-]{1,24}$/.test(String(v || "")) ? String(v) : fallback);
const one = (v, list, d) => (list.includes(v) ? v : d);
const SRC_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*\.(png|jpg|jpeg|webp|gif|svg)$/;
const color = (v) => (/^#[0-9a-fA-F]{3,8}$/.test(String(v || "")) ? String(v) : "");
let seq = 0;
const newId = (p) => p + (Date.now().toString(36).slice(-4)) + (seq++).toString(36);

// 受け取った下書きを、決まった形に整える（知らない項目・長すぎるものは落とす）
export function cleanProject(input) {
  const src = input && typeof input === "object" ? input : {};
  const out = { engine: 1, vars: [], screens: [], start: null, rules: [], script: str(src.script, 200000), theme: {} };
  const names = new Set();
  for (const v of Array.isArray(src.vars) ? src.vars.slice(0, 100) : []) {
    const name = str(v?.name, 30).trim().replace(/[{}]/g, "");
    if (!name || names.has(name)) continue; names.add(name);
    const type = one(v.type, VAR_TYPES, "number");
    const init = type === "number" ? Number(v.init) || 0 : type === "bool" ? v.init === true || v.init === "true" : type === "cards" || type === "list" ? (Array.isArray(v.init) ? v.init.slice(0, 200).map((x) => str(x, 100)) : []) : str(v.init, 500);
    out.vars.push({ id: idOf(v.id, newId("v")), name, scope: v.scope === "player" ? "player" : "shared", type, init, ...(v.scope === "player" && v.open ? { open: v.open === "count" ? "count" : true } : {}) });
  }
  const cleanShow = (s) => { if (!s || typeof s !== "object") return undefined; const o = { who: one(s.who, ["all", "host", "notHost", "turn", "notTurn", "answered", "notAnswered"], "all") }; if (s.part) o.part = idOf(s.part, ""); if (s.if && s.if.name) o.if = { name: str(s.if.name, 30), op: one(s.if.op, OPS, "="), value: str(s.if.value, 200) }; return o.who === "all" && !o.if ? undefined : o; };
  const ids = new Set();
  const uniq = (id, p) => { let x = idOf(id, newId(p)); while (ids.has(x)) x = newId(p); ids.add(x); return x; };
  for (const s of Array.isArray(src.screens) ? src.screens.slice(0, 40) : []) {
    const scr = { id: uniq(s?.id, "s"), name: str(s?.name, 30).trim() || "画面", parts: [] };
    if (SCRIPT_RE.test(String(s?.script || ""))) scr.script = String(s.script);
    for (const p of Array.isArray(s?.parts) ? s.parts.slice(0, 60) : []) {
      if (!p || !PART_TYPES.includes(p.type)) continue;
      const q = { id: uniq(p.id, "p"), type: p.type, name: str(p.name, 30).trim() };
      if (SCRIPT_RE.test(String(p.script || ""))) q.script = String(p.script);
      const show = cleanShow(p.show); if (show) q.show = show;
      if (p.css) q.css = str(p.css, 80).replace(/[^A-Za-z0-9_ -]/g, "");
      if (p.style) q.style = str(p.style, 600).replace(/[<>]/g, "");
      if (p.w === "half" || p.w === "third") q.w = p.w; // 横に並べる（半分・3分の1）
      switch (p.type) {
        case "text": q.text = str(p.text, 1000); q.kind = one(p.kind, ["title", "body", "small", "big", "center", "box"], "body"); if (["left", "center", "right"].includes(p.align)) q.align = p.align; break;
        case "button": q.label = str(p.label, 60); q.kind = one(p.kind, ["primary", "ghost"], "primary"); break;
        case "choices": q.options = str(p.options, 2000); q.once = p.once !== false; q.columns = Number(p.columns) === 2 ? 2 : 1; break;
        case "input": q.placeholder = str(p.placeholder, 80); q.kind = one(p.kind, ["text", "number"], "text"); q.label = str(p.label, 20) || "送る"; q.once = p.once !== false; break;
        case "image": q.src = SRC_RE.test(String(p.src || "")) ? String(p.src) : ""; q.alt = str(p.alt, 120); q.width = Math.max(10, Math.min(100, Number(p.width) || 100)); break;
        case "spacer": q.grow = p.grow !== false; q.size = Math.max(4, Math.min(200, Number(p.size) || 16)); break;
        case "players": case "ranking": q.value = str(p.value, 30); q.unit = str(p.unit, 8); if (p.type === "ranking") q.order = p.order === "asc" ? "asc" : "desc"; else { q.mark = p.mark === "answered" ? "answered" : ""; if (p.part) q.part = idOf(p.part, ""); } break;
        case "hand": q.value = str(p.value, 30); q.pick = p.pick !== false; break;
        case "pile": q.value = str(p.value, 30); q.face = one(p.face, ["top", "back", "all"], "top"); q.back = one(p.back, ["pink", "navy", "green"], "pink"); q.count = p.count !== false; break;
      }
      scr.parts.push(q);
    }
    out.screens.push(scr);
  }
  if (!out.screens.length) out.screens.push({ id: uniq(null, "s"), name: "はじめの画面", parts: [] });
  out.start = out.screens.some((s) => s.id === src.start) ? src.start : out.screens[0].id;
  for (const r of Array.isArray(src.rules) ? src.rules.slice(0, 200) : []) {
    if (!r || typeof r !== "object") continue;
    const on = { type: one(r.on?.type, TRIGGERS, "start") };
    if (r.on?.part) on.part = idOf(r.on.part, ""); if (r.on?.screen) on.screen = idOf(r.on.screen, "");
    const rule = { id: idOf(r.id, newId("r")), name: str(r.name, 40).trim(), on, when: [], do: [] };
    for (const c of Array.isArray(r.when) ? r.when.slice(0, 10) : []) if (c && c.name) rule.when.push({ name: str(c.name, 30), op: one(c.op, OPS, "="), value: str(c.value, 200) });
    for (const a of Array.isArray(r.do) ? r.do.slice(0, 40) : []) {
      if (!a || !ACTIONS.includes(a.t)) continue;
      const x = { t: a.t };
      for (const k of ["name", "from", "to"]) if (a[k] != null) x[k] = str(a[k], 30);
      for (const k of ["value", "text", "title"]) if (a[k] != null) x[k] = str(a[k], 300);
      if (a.screen != null) x.screen = str(a.screen, 30);
      if (a.part != null) x.part = str(a.part, 30);
      if (a.t === "firstTurn") x.who = one(a.who, ["first", "actor", "random"], "first");
      if (a.t === "end") x.order = a.order === "asc" ? "asc" : "desc";
      if (a.t === "deck") x.jokers = Math.max(0, Math.min(2, Number(a.jokers) || 0));
      if (a.t === "set" && a.all) x.all = true;
      rule.do.push(x);
    }
    out.rules.push(rule);
  }
  const t = src.theme && typeof src.theme === "object" ? src.theme : {};
  for (const k of ["accent", "bg", "ink", "card"]) { const c = color(t[k]); if (c) out.theme[k] = c; }
  if (t.radius !== undefined && t.radius !== "") out.theme.radius = Math.max(0, Math.min(40, Number(t.radius) || 0));
  if (t.size) out.theme.size = Math.max(12, Math.min(24, Number(t.size) || 16));
  if (SRC_RE.test(String(t.bgImage || ""))) out.theme.bgImage = String(t.bgImage);
  if (t.css) out.theme.css = str(t.css, 50000).replace(/<\/style/gi, "");
  return out;
}

export const usesCards = (p) => p.screens.some((s) => s.parts.some((x) => x.type === "hand" || x.type === "pile")) || p.vars.some((v) => v.type === "cards");
// <script> の中に安全に入れる
const inScript = (s) => String(s).replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--").replace(new RegExp(String.fromCharCode(0x2028), "g"), "\\u2028").replace(new RegExp(String.fromCharCode(0x2029), "g"), "\\u2029");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const SCRIPT_RE = /^scripts\/[^\/\\:*?"<>|.\u0000-\u001f]{1,60}\.js$/; // scripts フォルダの直下の .js（日本語の名前でもよい）
// scripts フォルダのファイルを読む → [{ file, code }]
export function readScripts(dir) {
  const out = [];
  let names = []; try { names = fs.readdirSync(path.join(dir, "scripts")).sort(); } catch {}
  for (const n of names) { const file = "scripts/" + n; if (!SCRIPT_RE.test(file)) continue; try { const st = fs.statSync(path.join(dir, "scripts", n)); if (st.isFile() && st.size <= 512 * 1024) out.push({ file, code: fs.readFileSync(path.join(dir, "scripts", n), "utf8") }); } catch {} }
  return out;
}
// スクリプトの「export default」を、エンジンに渡す形に直す（ファイルどうしの import は使えない）
const wrapScript = (file, code) => `<script>\nYeinEngine.script(${JSON.stringify(file)}, function (exports) {\n${inScript(String(code).replace(/^(\s*)export\s+default\b/m, "$1exports.default ="))}\n});\n//# sourceURL=${file.replace(/[^\x20-\x7e]/g, "_")}\n</script>`;

export function buildIndex(project, game, scripts = []) {
  const data = { name: String(game?.name || ""), vars: project.vars, screens: project.screens, start: project.start, rules: project.rules, theme: project.theme };
  const code = project.script || "";
  const has = new Set(scripts.map((x) => x.file));
  const links = { game: has.has("scripts/game.js") ? "scripts/game.js" : null, parts: {}, screens: {} };
  for (const s of project.screens) { if (s.script && has.has(s.script)) links.screens[s.id] = s.script; for (const p of s.parts) if (p.script && has.has(p.script)) links.parts[p.id] = p.script; }
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(game?.name || "")}</title>
<!-- このファイルは yein Hub のエンジンが作りました。直接書きかえても、Hub で保存すると上書きされます。もとは project.yein.json と scripts フォルダです。 -->
<link rel="stylesheet" href="engine.css">
</head>
<body>
<div id="yein-engine"></div>
<script src="/yein-sdk.js"></script>
<script src="engine.js"></script>
${scripts.map((x) => wrapScript(x.file, x.code)).join("\n")}
<script>
YeinEngine.start(${inScript(JSON.stringify(data))}, function (game) {
${inScript(code)}
}, ${inScript(JSON.stringify(links))});
</script>
</body>
</html>
`;
}

// プロジェクトのフォルダに書き出す（下書き・index.html・engine.js・engine.css。トランプを使うなら cards も）
export function writeEngineProject({ dir, project, game, writeAtomic, assetsDir }) {
  const put = (name, text) => { const f = path.join(dir, name); let same = false; try { same = fs.readFileSync(f, "utf8") === text; } catch {} if (!same) writeAtomic(f, text); }; // 同じ中身なら書かない（むだにプレビューをやり直さない）
  put("project.yein.json", JSON.stringify(project, null, 2) + "\n");
  put("index.html", buildIndex(project, game, readScripts(dir)));
  for (const f of ["engine.js", "engine.css"]) { const from = fs.readFileSync(path.join(ENGINE_DIR, f)); const to = path.join(dir, f); let same = false; try { same = fs.readFileSync(to).equals(from); } catch {} if (!same) fs.writeFileSync(to, from); }
  if (usesCards(project) && assetsDir && !fs.existsSync(path.join(dir, "cards", "sA.svg"))) { fs.mkdirSync(path.join(dir, "cards"), { recursive: true }); for (const f of fs.readdirSync(path.join(assetsDir, "cards"))) if (f.endsWith(".svg")) fs.copyFileSync(path.join(assetsDir, "cards", f), path.join(dir, "cards", f)); }
}
export function readEngineProject(dir) { try { const j = JSON.parse(fs.readFileSync(path.join(dir, "project.yein.json"), "utf8")); return j && j.engine ? cleanProject(j) : null; } catch { return null; } }

// ---- はじめの見本 ----
export const STARTERS = {
  // 白紙: ボタンを押すと数が増えるだけ
  "engine-blank": () => cleanProject({
    vars: [{ id: "v1", name: "回数", scope: "shared", type: "number", init: 0 }],
    screens: [{ id: "s1", name: "あそぶ", parts: [
      { id: "p1", type: "text", kind: "title", text: "{{ICON}} {{NAME}}" },
      { id: "p2", type: "text", kind: "small", text: "ボタンを押すと、みんなの数が 1 ふえます。" },
      { id: "p3", type: "text", kind: "big", text: "{回数}" },
      { id: "p4", type: "button", name: "押すボタン", label: "押す" },
      { id: "p5", type: "players" },
      { id: "p6", type: "spacer" },
      { id: "p7", type: "button", name: "終わるボタン", label: "ロビーに戻る", kind: "ghost", show: { who: "host" } },
    ] }],
    start: "s1",
    rules: [
      { id: "r1", name: "押したら数をふやす", on: { type: "press", part: "p4" }, do: [{ t: "add", name: "回数", value: "1" }] },
      { id: "r2", name: "終わる", on: { type: "press", part: "p7" }, do: [{ t: "end", title: "みんなで {回数} 回" }] },
    ],
  }),
  // クイズ: ルールだけで動く（コードなし）
  "engine-quiz": () => cleanProject({
    vars: [
      { id: "v1", name: "問題", scope: "shared", type: "text", init: "日本でいちばん高い山は？" },
      { id: "v2", name: "正解", scope: "shared", type: "text", init: "富士山" },
      { id: "v3", name: "点", scope: "player", type: "number", init: 0, open: true },
    ],
    screens: [
      { id: "s1", name: "問題", parts: [
        { id: "p1", type: "text", kind: "small", text: "{{ICON}} {{NAME}}" },
        { id: "p2", type: "timer" },
        { id: "p3", type: "text", kind: "title", text: "{問題}" },
        { id: "p4", type: "choices", name: "答え", options: "富士山\n北岳\n槍ヶ岳\n阿蘇山", once: true },
        { id: "p5", type: "text", kind: "small", text: "答えました。みんなを待っています", show: { who: "answered", part: "p4" } },
        { id: "p6", type: "players", mark: "answered", part: "p4" },
      ] },
      { id: "s2", name: "答え合わせ", parts: [
        { id: "p7", type: "text", kind: "small", text: "{問題}" },
        { id: "p8", type: "text", kind: "title", text: "正解は「{正解}」" },
        { id: "p9", type: "ranking", value: "点", unit: "点" },
        { id: "p10", type: "spacer" },
        { id: "p11", type: "button", name: "もう一回", label: "もう一回", kind: "ghost", show: { who: "host" } },
        { id: "p12", type: "button", name: "終わる", label: "ロビーに戻る", show: { who: "host" } },
      ] },
    ],
    start: "s1",
    rules: [
      { id: "r1", name: "始まったら時間をはかる", on: { type: "start" }, do: [{ t: "timer", value: "20" }] },
      { id: "r2", name: "正解なら 1点", on: { type: "choose", part: "p4" }, when: [{ name: "答え", op: "=", value: "{正解}" }], do: [{ t: "add", name: "点", value: "1" }] },
      { id: "r3", name: "全員が答えたら答え合わせ", on: { type: "allAnswered", part: "p4" }, do: [{ t: "stopTimer" }, { t: "show", screen: "答え合わせ" }] },
      { id: "r4", name: "時間切れでも答え合わせ", on: { type: "timeup" }, do: [{ t: "show", screen: "答え合わせ" }] },
      { id: "r5", name: "もう一回", on: { type: "press", part: "p11" }, do: [{ t: "clearAnswers" }, { t: "timer", value: "20" }, { t: "show", screen: "問題" }] },
      { id: "r6", name: "終わる", on: { type: "press", part: "p12" }, do: [{ t: "end", name: "点", order: "desc" }] },
    ],
  }),
};
