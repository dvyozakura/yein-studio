// エンジンの編集画面。画面に部品を置き、値を決め、ルールを選んで、コードを書かずに yein のゲームを作る。
// 場面: 画面（部品を置く）/ 値 / ルール（きっかけ → 条件 → すること）/ スクリプト / 見た目
// ロジックの基本は JavaScript。scripts フォルダの .js ファイルに書き、部品・画面に「付ける」（Unity のスクリプトと同じ考え方）。
//   部品のスクリプト: export default { onPress(game, e) {...} }   ゲーム全体: scripts/game.js
// 保存は自動。Hub が project.yein.json から index.html を作り直す（lib/engine.mjs）。
import { h, icon, api, toast } from "/kit.js";
import { armButton } from "/history-view.js";

const PARTS = [
  ["text", "文字", "見出し・説明・大きな数字"], ["button", "ボタン", "押すと、ルールが動く"], ["choices", "選択肢", "いくつかの中から1つ選ぶ"], ["input", "入力", "文字や数を入れて送る"],
  ["players", "人の一覧", "番の人・答えた人が分かる"], ["ranking", "順位表", "点などの大きい順に並べる"], ["timer", "タイマー", "残り時間のバー"], ["image", "画像", "絵や写真"],
  ["hand", "手札", "自分のカード（本人だけに見える）"], ["pile", "山札・場", "みんなに見えるカードの束"], ["spacer", "すきま", "下の部品を、いちばん下へ押す"],
];
const PART_NAME = Object.fromEntries(PARTS.map(([k, n]) => [k, n]));
const TRIGGERS = [["start", "ゲームが始まった", null], ["press", "ボタンが押された", ["button"]], ["choose", "選択肢が選ばれた", ["choices"]], ["input", "入力が送られた", ["input"]], ["allAnswered", "全員が答えた", ["choices", "input"]], ["card", "カードが出された", ["hand"]], ["timeup", "時間が切れた", null], ["turn", "番が回ってきた", null], ["screen", "画面が変わった", "screen"]];
const ACTIONS = [
  ["set", "値を変える"], ["add", "値に足す"], ["show", "画面を切り替える"], ["timer", "タイマーを始める"], ["stopTimer", "タイマーを止める"], ["clearAnswers", "答えを消す（もう一度答えられる）"],
  ["firstTurn", "番を決める"], ["nextTurn", "番を次の人へ"], ["say", "全員に知らせる"], ["tell", "その人だけに知らせる"],
  ["deck", "山札を作って切る"], ["deal", "カードを全員に配る"], ["draw", "カードを引く（その人が）"], ["play", "出されたカードを場に置く"], ["end", "ゲームを終える"], ["call", "スクリプトを呼ぶ"],
];
const WHO = [["all", "全員"], ["host", "ホストだけ"], ["notHost", "ホスト以外"], ["turn", "番の人だけ"], ["notTurn", "番ではない人"], ["notAnswered", "まだ答えていない人"], ["answered", "もう答えた人"]];
const OPS = ["=", "≠", "<", ">", "≤", "≥"];
const VAR_TYPES = [["number", "数"], ["text", "文字"], ["bool", "はい / いいえ"], ["cards", "カードの束"], ["list", "リスト"]];
const uid = (p) => p + Math.random().toString(36).slice(2, 8);
const blankPart = (t) => ({ id: uid("p"), type: t, name: "", ...({ text: { text: "ここに文字", kind: "body" }, button: { label: "ボタン", kind: "primary" }, choices: { options: "はい\nいいえ", once: true, columns: 1 }, input: { placeholder: "", kind: "text", label: "送る", once: true }, image: { src: "", width: 100 }, spacer: { grow: true }, timer: {}, players: { value: "" }, ranking: { value: "", order: "desc" }, hand: { value: "", pick: true }, pile: { value: "", face: "top", count: true } }[t]) });

export function engineEditor(root, { id, hub, onSaved, openFile, createFile, hasFile, listScripts }) {
  let project = null, tab = "screen", screenId = null, sel = null, viewAs = "host", timer = null, saving = false, again = false, dead = false, frameReady = false;
  const status = h("span", { class: "saved", role: "status" }, "保存しました");
  const tabBar = h("div", { class: "subtabs", role: "tablist", "aria-label": "エンジンの場面" });
  const body = h("div", { class: "eng-body" });
  root.append(h("div", { class: "eng" }, h("div", { class: "eng-top" }, tabBar, h("span", { style: "flex:1" }), status), body));
  const frame = h("iframe", { class: "eng-frame", title: "画面の見え方", sandbox: "allow-scripts", src: `/hub-engine/design.html?p=${encodeURIComponent(id)}` });
  const post = () => { if (frameReady && project) frame.contentWindow?.postMessage({ yeinDesign: true, project, screen: screenId, sel, as: viewAs }, "*"); };
  const onMsg = (e) => { if (e.source !== frame.contentWindow || !e.data || !e.data.yeinDesign) return; if (e.data.ready) { frameReady = true; post(); } else if (e.data.key) { const k = e.data.key; document.dispatchEvent(new KeyboardEvent("keydown", { key: String(k.key), code: String(k.code), ctrlKey: !!k.ctrlKey, metaKey: !!k.metaKey, altKey: !!k.altKey, shiftKey: !!k.shiftKey, bubbles: true, cancelable: true })); } else if ("select" in e.data) { sel = e.data.select; if (tab === "screen") drawScreenTab(); post(); } };
  window.addEventListener("message", onMsg);

  const leftBox = h("div", { class: "eng-left" }), rightBox = h("div", { class: "eng-right" }), midHead = h("div", { class: "eng-mid-head" }), phoneBox = h("div", { class: "eng-phone" }), midBox = h("div", { class: "eng-mid" }, midHead, phoneBox);
  const screen = () => project.screens.find((s) => s.id === screenId) || project.screens[0];
  const part = () => screen().parts.find((p) => p.id === sel) || null;
  const allParts = (types) => project.screens.flatMap((s) => s.parts.filter((p) => !types || types.includes(p.type)).map((p) => ({ p, s })));
  const partLabel = (p) => p.name || `${PART_NAME[p.type]}${p.label || p.text ? "「" + String(p.label || p.text).split("\n")[0].slice(0, 12) + "」" : ""}`;

  // ---- スクリプト（scripts フォルダの .js）----
  const EVENTS = { // 部品の種類ごとに、呼ばれる関数
    button: [["onPress", "ボタンが押されたとき。e.player = 押した人"]],
    choices: [["onChoose", "選ばれたとき。e.player = 選んだ人、e.value = 選んだ文字、e.index = 何番目（0 から）"], ["onAllAnswered", "全員が答えたとき"]],
    input: [["onInput", "送られたとき。e.player = 送った人、e.value = 入れたもの"], ["onAllAnswered", "全員が答えたとき"]],
    hand: [["onCard", "カードが出されたとき。e.player = 出した人、e.card = カード（\"h10\" など）"]],
  };
  const DRAW_HINT = "  // みんなの端末で動く所（なくてもよい）。この部品が描かれるたびに呼ばれる。el = この部品の要素\n  // onDraw(el, info) { el.animate([{ transform: \"scale(1.05)\" }, { transform: \"none\" }], 200); },\n";
  const partTemplate = (p) => `// 「${partLabel(p)}」のスクリプト\n// game … ゲームを動かす命令（ホストの画面で動きます）。命令の一覧は、エンジンの「スクリプト」の場面にあります\nexport default {\n${(EVENTS[p.type] || []).map(([m, c]) => `  // ${c}\n  ${m}(game, e) {\n    \n  },\n`).join("\n")}${EVENTS[p.type] ? "\n" : ""}${DRAW_HINT}};\n`;
  const screenTemplate = (sc) => `// 画面「${sc.name}」のスクリプト\nexport default {\n  // この画面に切りかわったとき\n  onShow(game, e) {\n    \n  },\n};\n`;
  const GAME_TEMPLATE = `// ゲーム全体のスクリプト（ホストの画面で動きます）\nexport default {\n  // ゲームが始まったとき\n  onStart(game) {\n    \n  },\n\n  // 時間が切れたとき\n  onTimeUp(game) {\n    \n  },\n\n  // 番が回ってきたとき。e.player = 番の人\n  onTurn(game, e) {\n    \n  },\n};\n`;
  const safeName = (name) => String(name || "").replace(/[\\/:*?"<>|.\u0000-\u001f]/g, "").trim().slice(0, 40);
  async function attach(target, base, template) { // target = 部品か画面。ファイルを作って付ける
    let name = safeName(base) || "script", file = `scripts/${name}.js`;
    for (let n = 2; hasFile(file); n++) file = `scripts/${name}-${n}.js`;
    const made = await createFile(file, template);
    if (!made) return;
    target.script = made; changed(true); await saveNow(); openFile(made);
  }
  function scriptBox(target, base, template, what) {
    if (target.script) return h("div", { class: "group" }, h("h3", {}, "スクリプト"), h("div", { class: "script-chip" }, icon("file"), h("code", {}, target.script.replace(/^scripts\//, "")), h("span", { style: "flex:1" }), h("button", { class: "btn tiny", type: "button", onclick: () => openFile(target.script) }, "開く"), h("button", { class: "btn quiet tiny", type: "button", title: "ファイルは残して、付けるのをやめる", onclick: () => { delete target.script; changed(true); } }, "外す")), hasFile(target.script) ? null : h("p", { class: "doc-note" }, "このファイルが見つかりません。外して、付け直してください。"));
    const others = listScripts().filter((f) => f !== "scripts/game.js");
    return h("div", { class: "group" }, h("h3", {}, "スクリプト"), h("p", { class: "doc-note" }, what), h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => attach(target, base, template) }, icon("plus"), "スクリプトを付ける"), others.length ? select("", [["", "今あるものを付ける…"], ...others.map((f) => [f, f.replace(/^scripts\//, "")])], (v) => { if (v) { target.script = v; changed(true); } }, { "aria-label": "今あるスクリプトを付ける", style: "width:auto;flex:1;min-width:120px" }) : null));
  }

  // ---- ルールを JavaScript に直す ----
  function ruleToJs(r, indent = "    ") {
    const partOf = (pid) => allParts().find(({ p }) => p.id === pid)?.p;
    const q = (v) => JSON.stringify(String(v ?? ""));
    const varOf = (name) => project.vars.find((v) => v.name === name);
    const expr = (text) => { const t = String(text ?? ""); const m = /^\s*\{([^{}]+)\}\s*$/.exec(t); if (m) return `game.read(${q(m[1].trim())}, e)`; if (/\{[^{}]+\}/.test(t)) return `game.text(${q(t)}, e)`; return t.trim() !== "" && isFinite(Number(t)) ? String(Number(t)) : q(t); };
    const OP = { "=": "==", "≠": "!=", "<": "<", ">": ">", "≤": "<=", "≥": ">=" };
    const act = (a) => {
      const v = varOf(a.name), per = v?.scope === "player";
      switch (a.t) {
        case "set": return per ? (a.all ? `for (const p of game.players()) game.of(p.id).set(${q(a.name)}, ${expr(a.value)});` : `game.of(e.player).set(${q(a.name)}, ${expr(a.value)});`) : `game.set(${q(a.name)}, ${expr(a.value)});`;
        case "add": return per ? `game.of(e.player).add(${q(a.name)}, ${expr(a.value)});` : `game.add(${q(a.name)}, ${expr(a.value)});`;
        case "show": return `game.show(${q(a.screen)});`;
        case "timer": return `game.timer(${expr(a.value)});`;
        case "stopTimer": return "game.stopTimer();";
        case "clearAnswers": { const p = partOf(a.part); return `game.clearAnswers(${a.part ? q(p?.name || a.part) : ""});`; }
        case "firstTurn": return a.who === "actor" ? "game.setTurn(e.player);" : a.who === "random" ? "game.setTurn(game.pick(game.players()).id);" : "game.setTurn(game.players()[0].id);";
        case "nextTurn": return "game.nextTurn();";
        case "say": return `game.say(${/\{[^{}]+\}/.test(a.text || "") ? `game.text(${q(a.text)}, e)` : q(a.text)});`;
        case "tell": return `game.tell(e.player, ${/\{[^{}]+\}/.test(a.text || "") ? `game.text(${q(a.text)}, e)` : q(a.text)});`;
        case "deck": return `game.set(${q(a.name)}, game.shuffle(game.newDeck(${Number(a.jokers) || 0})));`;
        case "deal": return `game.deal(${q(a.from)}, ${q(a.to)}, ${expr(a.value)});`;
        case "draw": return `game.draw(${q(a.from)}, e.player, ${q(a.to)}, ${a.value ? expr(a.value) : 1});`;
        case "play": return `game.moveCard(e.player, ${q(a.from)}, e.card, ${q(a.to)});`;
        case "end": return `game.end({ ${a.name ? `by: ${q(a.name)}, ` : ""}order: ${q(a.order || "desc")}${a.title ? `, title: game.text(${q(a.title)}, e)` : ""} });`;
        case "call": return `// ルールの「スクリプトを呼ぶ」: ${a.name || ""}（呼びたい関数を、ここに直接書きます）`;
      }
      return "";
    };
    const p = r.on.part ? partOf(r.on.part) : null;
    const target = p ? `, ${q(p.name || p.id)}` : "";
    const scr = r.on.type === "screen" && r.on.screen ? project.screens.find((x) => x.id === r.on.screen) : null;
    const conds = [...(scr ? [`game.screen() == ${q(scr.name)}`] : []), ...r.when.filter((c) => c.name).map((c) => `game.read(${q(c.name)}, e) ${OP[c.op] || "=="} ${expr(c.value)}`)];
    const body = r.do.map(act).filter(Boolean);
    const inner = conds.length ? [`if (${conds.join(" && ")}) {`, ...body.map((l) => "  " + l), "}"] : body;
    return [`${indent}${r.name ? `// ${r.name}\n${indent}` : ""}game.on(${q(r.on.type)}${target}, (e) => {`, ...inner.map((l) => `${indent}  ${l}`), `${indent}});`].join("\n");
  }
  async function rulesToFile() {
    if (!project.rules.length) return;
    let file = "scripts/rules.js"; for (let n = 2; hasFile(file); n++) file = `scripts/rules-${n}.js`;
    const code = `// ルールから作った JavaScript（ホストの画面で動きます）\n// setup は、ゲームの最初に1回だけ呼ばれます。ここで「きっかけ」ごとの動きを登録します\nexport default {\n  setup(game) {\n${project.rules.map((r) => ruleToJs(r)).join("\n\n")}\n  },\n};\n`;
    const made = await createFile(file, code);
    if (!made) return;
    project.rules = []; changed(true); await saveNow();
    toast(`ルールを ${made} にしました（元に戻すときは Ctrl+Z。ファイルは残ります）`);
    openFile(made);
  }

  // ---- 保存 ----
  // 元に戻す・やり直す: 変わるたびに（少しまとめて）中身の写しを積んでおく
  let past = [], future = [], snap = "", snapTimer = null;
  const remember = () => { const now = JSON.stringify(project); if (now === snap) return; past.push(snap); if (past.length > 100) past.shift(); future = []; snap = now; };
  function changed(redraw = false) { post(); clearTimeout(timer); timer = setTimeout(save, 500); clearTimeout(snapTimer); snapTimer = setTimeout(remember, 350); if (redraw) { clearTimeout(snapTimer); remember(); draw(); } }
  function travel(from, to) {
    clearTimeout(snapTimer); remember();
    if (!from.length) return false;
    to.push(snap); snap = from.pop(); project = JSON.parse(snap);
    if (!project.screens.some((s) => s.id === screenId)) screenId = project.start;
    post(); clearTimeout(timer); timer = setTimeout(save, 300); draw();
    return true;
  }
  async function saveNow() { clearTimeout(timer); clearTimeout(snapTimer); remember(); await save(); }
  async function save() {
    if (saving) { again = true; return; }
    if (!project) return;
    saving = true;
    const r = await api("PUT", `/projects/${id}/engine`, { project });
    saving = false;
    if (dead) return;
    if (!r.ok) { toast(r.error || "保存できませんでした", true); return; }
    status.classList.add("on"); setTimeout(() => status.classList.remove("on"), 1400);
    onSaved?.();
    if (again) { again = false; changed(); }
  }

  // ---- 入力の部品 ----
  // 画像を、プロジェクトの img フォルダに入れる → 場所（img/…）を返す
  async function uploadImage(file) {
    if (file.size > 3 * 1024 * 1024) { toast("画像は 3MB までにしてください", true); return null; }
    try {
      const res = await fetch(`/api/projects/${id}/images?dir=img`, { method: "POST", headers: { "Content-Type": file.type, "X-Yein-Hub": "1", "X-File-Name": encodeURIComponent(file.name || "image") }, body: file });
      const j = await res.json(); if (!j.ok) { toast(j.error || "画像を入れられませんでした", true); return null; }
      toast("画像を img フォルダに入れました"); return j.src;
    } catch { toast("画像を入れられませんでした", true); return null; }
  }
  const field = (label, control, hint) => h("label", { class: "field" }, h("span", { class: "label" }, label), control, hint ? h("span", { class: "hint" }, hint) : null);
  const text = (obj, key, attrs = {}) => h("input", { class: "input", value: obj[key] ?? "", oninput: (e) => { obj[key] = e.target.value; changed(); }, ...attrs });
  const area = (obj, key, attrs = {}) => h("textarea", { class: "input", rows: "3", oninput: (e) => { obj[key] = e.target.value; changed(); }, ...attrs }, obj[key] ?? "");
  const select = (value, options, onPick, attrs = {}) => { const s = h("select", { class: "input", onchange: (e) => onPick(e.target.value), ...attrs }, options.map(([v, n]) => h("option", { value: v, selected: String(v) === String(value) }, n))); return s; };
  const check = (label, value, onPick) => h("label", { class: "check" }, h("input", { type: "checkbox", checked: !!value, onchange: (e) => onPick(e.target.checked) }), h("span", {}, label));
  const varOptions = (filter, empty = "（選ぶ）") => [["", empty], ...project.vars.filter(filter || (() => true)).map((v) => [v.name, `${v.name}（${v.scope === "player" ? "ひとりずつ" : "みんな"}）`])];
  const screenOptions = () => project.screens.map((s) => [s.name, s.name]);
  const mini = (name, label, run, disabled = false) => h("button", { class: "seat-btn light", type: "button", title: label, "aria-label": label, disabled, onclick: run }, icon(name));
  const rot = (b, deg) => { b.querySelector("svg").style.transform = `rotate(${deg}deg)`; return b; };
  function dragList(listEl, getItems, onMove) { // つかんで並べかえる
    let from = -1;
    [...listEl.children].forEach((row, i) => {
      row.draggable = true;
      row.addEventListener("dragstart", (e) => { from = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); row.classList.add("dragging"); });
      row.addEventListener("dragend", () => { from = -1; listEl.querySelectorAll(".dragging, .over").forEach((x) => x.classList.remove("dragging", "over")); });
      row.addEventListener("dragover", (e) => { if (from < 0) return; e.preventDefault(); listEl.querySelectorAll(".over").forEach((x) => x.classList.remove("over")); row.classList.add("over"); });
      row.addEventListener("drop", (e) => { e.preventDefault(); if (from >= 0 && from !== i) { const items = getItems(); const [x] = items.splice(from, 1); items.splice(i, 0, x); onMove(); } from = -1; });
    });
  }

  // ---- 場面の切りかえ ----
  const TABS = [["screen", "画面"], ["vars", "値"], ["rules", "ルール"], ["script", "スクリプト"], ["theme", "見た目"]];
  function draw() {
    tabBar.textContent = "";
    for (const [k, n] of TABS) tabBar.append(h("button", { class: "subtab", type: "button", role: "tab", "aria-selected": String(k === tab), onclick: () => { tab = k; draw(); } }, n, k === "rules" && project.rules.length ? h("span", { class: "count num" }, String(project.rules.length)) : null));
    body.className = "eng-body eng-" + tab;
    if (tab !== "screen") body.dataset.t = tab;
    ({ screen: drawScreenTab, vars: drawVars, rules: drawRules, script: drawScript, theme: drawTheme })[tab]();
  }

  // ---- 画面: 部品を置く ----
  function drawScreenTab() {
    const scr = screen(); screenId = scr.id;
    if (sel && !part()) sel = null;
    // 左: 画面の一覧と、その画面の部品
    const screens = h("ul", { class: "eng-list" }, project.screens.map((s) => h("li", { class: s.id === scr.id ? "on" : "" }, h("button", { class: "eng-row", type: "button", onclick: () => { screenId = s.id; sel = null; drawScreenTab(); post(); } }, h("span", {}, s.name), s.id === project.start ? h("span", { class: "chip" }, "最初") : null))));
    const partsEl = h("ul", { class: "eng-list" }, scr.parts.map((p) => h("li", { class: p.id === sel ? "on" : "" }, h("button", { class: "eng-row", type: "button", onclick: () => { sel = p.id; drawScreenTab(); post(); } }, h("span", { class: "grip", "aria-hidden": "true" }, h("i", {}), h("i", {}), h("i", {})), h("span", {}, partLabel(p)), p.show ? h("span", { class: "chip" }, WHO.find((w) => w[0] === p.show.who)?.[1] || "条件") : null))));
    dragList(partsEl, () => scr.parts, () => changed(true));
    const addBtn = h("button", { class: "btn", type: "button", "aria-haspopup": "true", onclick: () => { palette.hidden = !palette.hidden; } }, icon("plus"), "部品を足す");
    const palette = h("div", { class: "palette", hidden: true }, PARTS.map(([t, n, hint]) => h("button", { type: "button", onclick: () => { const p = blankPart(t); const at = sel ? scr.parts.findIndex((x) => x.id === sel) + 1 : scr.parts.length; scr.parts.splice(at, 0, p); sel = p.id; changed(true); } }, h("b", {}, n), h("span", {}, hint))));
    const left = [
      h("div", { class: "eng-head" }, h("h3", {}, "画面"), mini("plus", "画面を足す", () => { const s = { id: uid("s"), name: `画面${project.screens.length + 1}`, parts: [] }; project.screens.push(s); screenId = s.id; sel = null; changed(true); })),
      screens,
      h("div", { class: "eng-head" }, h("h3", {}, `「${scr.name}」の部品`)), partsEl,
      scr.parts.length ? null : h("p", { class: "doc-note", style: "padding:0 12px" }, "まだ部品がありません"),
      h("div", { style: "padding:8px 10px;display:grid;gap:6px" }, addBtn, palette)];
    // まん中: スマホでの見え方（作り直すと読み込み直しになるので、置いたまま使う）
    const seg = h("span", { class: "seg light", role: "group", "aria-label": "だれの画面として見るか" }, [["host", "ホスト"], ["guest", "ほかの人"], ["turn", "番の人"]].map(([k, n]) => h("button", { type: "button", "aria-pressed": String(viewAs === k), onclick: () => { viewAs = k; drawScreenTab(); post(); } }, n)));
    if (body.dataset.t !== "screen") { body.textContent = ""; body.dataset.t = "screen"; phoneBox.append(frame); body.append(leftBox, midBox, rightBox); }
    midHead.replaceChildren(h("span", { class: "label" }, "見る人"), seg);
    leftBox.replaceChildren(...left.filter(Boolean));
    // 右: 選んだ部品（なければ画面）の設定
    rightBox.replaceChildren(...(part() ? partInspector(scr, part()) : screenInspector(scr)).filter(Boolean));
  }
  function screenInspector(scr) {
    return [h("div", { class: "eng-head" }, h("h3", {}, "この画面")),
      h("div", { class: "eng-form" },
        field("画面の名前", h("input", { class: "input", value: scr.name, maxlength: "30", oninput: (e) => { const old = scr.name; scr.name = e.target.value || "画面"; for (const r of project.rules) for (const a of r.do) if (a.t === "show" && a.screen === old) a.screen = scr.name; changed(); }, onchange: () => drawScreenTab() }), "ルールの「画面を切り替える」で、この名前を選びます"),
        scriptBox(scr, scr.name, screenTemplate(scr), "この画面に切りかわったときの動きを、JavaScript で書けます。"),
        check("ゲームが始まったとき、最初に出す画面", project.start === scr.id, (v) => { if (v) project.start = scr.id; changed(true); }),
        h("p", { class: "doc-note" }, "まん中の画面で部品を押すと、ここにその部品の設定が出ます。"),
        project.screens.length > 1 ? armButton("この画面を消す", "もう一度で消す", () => { project.screens = project.screens.filter((s) => s !== scr); if (project.start === scr.id) project.start = project.screens[0].id; screenId = project.screens[0].id; sel = null; changed(true); }, "btn quiet") : null)];
  }
  function partInspector(scr, p) {
    const i = scr.parts.indexOf(p);
    const rows = [];
    const playerVars = (types) => varOptions((v) => v.scope === "player" && (!types || types.includes(v.type)));
    const sharedVars = (types) => varOptions((v) => v.scope !== "player" && (!types || types.includes(v.type)));
    switch (p.type) {
      case "text": rows.push(field("文字", area(p, "text", { maxlength: "1000" }), "{値の名前} と書くと、その値が入ります。{自分の名前} {番の人} {人数} も使えます"), field("大きさ・形", select(p.kind, [["title", "見出し"], ["body", "ふつう"], ["small", "小さい説明"], ["big", "大きな数字"], ["center", "まん中の太字"], ["box", "わくで囲む"]], (v) => { p.kind = v; changed(); }))); break;
      case "button": rows.push(field("ボタンの文字", text(p, "label", { maxlength: "60" })), field("形", select(p.kind, [["primary", "目立つ"], ["ghost", "ひかえめ"]], (v) => { p.kind = v; changed(); }))); break;
      case "choices": rows.push(field("選択肢（1行に1つ）", area(p, "options", { rows: "5", maxlength: "2000" }), "{値の名前} も使えます"), field("並べ方", select(p.columns, [[1, "1列"], [2, "2列"]], (v) => { p.columns = Number(v); changed(); })), check("ひとり1回だけ答えられる", p.once !== false, (v) => { p.once = v; changed(); })); break;
      case "input": rows.push(field("入れるもの", select(p.kind, [["text", "文字"], ["number", "数"]], (v) => { p.kind = v; changed(); })), field("うすく出す例", text(p, "placeholder", { maxlength: "80" })), field("送るボタンの文字", text(p, "label", { maxlength: "20" })), check("ひとり1回だけ送れる", p.once !== false, (v) => { p.once = v; changed(); })); break;
      case "image": rows.push(field("画像の場所", text(p, "src", { placeholder: "例: img/title.png", spellcheck: "false" }), "下のボタンで画像を選ぶと、プロジェクトの「img」フォルダに入って、場所が自動で入ります"),
        h("label", { class: "btn", style: "align-self:flex-start;cursor:pointer" }, "画像を選ぶ", h("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif", hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (!f) return; const r = await uploadImage(f); if (r) { p.src = r; changed(true); } } })), field("横幅（%）", h("input", { class: "input", type: "number", min: "10", max: "100", value: p.width ?? 100, oninput: (e) => { p.width = Number(e.target.value) || 100; changed(); } }))); break;
      case "spacer": rows.push(check("のびて、下の部品をいちばん下へ押す", p.grow !== false, (v) => { p.grow = v; changed(true); }), p.grow === false ? field("高さ（px）", h("input", { class: "input", type: "number", min: "4", max: "200", value: p.size ?? 16, oninput: (e) => { p.size = Number(e.target.value) || 16; changed(); } })) : null); break;
      case "timer": rows.push(h("p", { class: "doc-note" }, "ルールの「タイマーを始める」で動きます。時間が切れると「時間が切れた」のきっかけが起きます。")); break;
      case "players": rows.push(field("横に出す値", select(p.value, playerVars(), (v) => { p.value = v; changed(); }), "「ひとりずつの値」で「みんなに見せる」にしたものが出せます"), field("答えた人に ✓ を出す", select(p.part || "", [["", "出さない"], ...allParts(["choices", "input"]).map(({ p: q }) => [q.id, partLabel(q)])], (v) => { p.part = v; p.mark = v ? "answered" : ""; changed(); })), field("値のうしろに付ける文字", text(p, "unit", { maxlength: "8", placeholder: "例: 点" }))); break;
      case "ranking": rows.push(field("くらべる値", select(p.value, playerVars(), (v) => { p.value = v; changed(); }), "「ひとりずつの値」で「みんなに見せる」にしたもの"), field("並べ方", select(p.order, [["desc", "大きい順"], ["asc", "小さい順"]], (v) => { p.order = v; changed(); })), field("値のうしろに付ける文字", text(p, "unit", { maxlength: "8", placeholder: "例: 点" }))); break;
      case "hand": rows.push(field("手札の値", select(p.value, playerVars(["cards"]), (v) => { p.value = v; changed(); }), "「ひとりずつの値」の「カードの束」。本人にだけ見えます"), check("カードを押して出せる", p.pick !== false, (v) => { p.pick = v; changed(); })); break;
      case "pile": rows.push(field("カードの値", select(p.value, sharedVars(["cards"]), (v) => { p.value = v; changed(); }), "「みんなの値」の「カードの束」"), field("見せ方", select(p.face, [["top", "いちばん上を表で"], ["back", "裏で（山札）"], ["all", "全部ならべる"]], (v) => { p.face = v; changed(true); })), p.face === "back" ? field("裏の色", select(p.back, [["pink", "ピンク"], ["navy", "紺"], ["green", "緑"]], (v) => { p.back = v; changed(); })) : null, check("枚数を出す", p.count !== false, (v) => { p.count = v; changed(); })); break;
    }
    const show = p.show || { who: "all" };
    const setShow = (patch) => { const s = { ...show, ...patch }; if (s.who !== "answered" && s.who !== "notAnswered") delete s.part; p.show = s.who === "all" && !s.if ? undefined : s; changed(true); };
    const cond = show.if || null;
    return [h("div", { class: "eng-head" }, h("h3", {}, PART_NAME[p.type]), h("span", { style: "flex:1" }), rot(mini("chevron", "上へ", () => { scr.parts.splice(i, 1); scr.parts.splice(i - 1, 0, p); changed(true); }, i === 0), -90), rot(mini("chevron", "下へ", () => { scr.parts.splice(i, 1); scr.parts.splice(i + 1, 0, p); changed(true); }, i === scr.parts.length - 1), 90)),
      h("div", { class: "eng-form" },
        field("名前（ルールで選ぶときの目印）", text(p, "name", { maxlength: "30", placeholder: PART_NAME[p.type], onchange: () => drawScreenTab() })),
        ...rows.filter(Boolean),
        p.type === "spacer" && p.grow !== false ? null : field("横幅", select(p.w || "", [["", "いっぱい"], ["half", "半分（2つ横に並ぶ）"], ["third", "3分の1（3つ横に並ぶ）"]], (v) => { if (v) p.w = v; else delete p.w; changed(true); }), "「半分」の部品を続けて置くと、横に並びます"),
        h("div", { class: "group" }, h("h3", {}, "見せる相手"),
          select(show.who, WHO, (v) => setShow({ who: v })),
          show.who === "answered" || show.who === "notAnswered" ? field("どの部品に答えたか", select(show.part || "", [["", "（選ぶ）"], ...allParts(["choices", "input"]).map(({ p: q }) => [q.id, partLabel(q)])], (v) => setShow({ part: v }))) : null,
          check("値によって出す・かくす", !!cond, (v) => setShow({ if: v ? { name: project.vars[0]?.name || "", op: "=", value: "" } : undefined })),
          cond ? h("div", { class: "cond" }, select(cond.name, varOptions(), (v) => setShow({ if: { ...cond, name: v } })), select(cond.op, OPS.map((o) => [o, o]), (v) => setShow({ if: { ...cond, op: v } })), h("input", { class: "input", value: cond.value, placeholder: "値", oninput: (e) => { cond.value = e.target.value; p.show = { ...show, if: cond }; changed(); } })) : null),
        scriptBox(p, p.name || `${PART_NAME[p.type]}-${i + 1}`, partTemplate(p), EVENTS[p.type] ? "この部品が押された・選ばれたときの動きを、JavaScript で書けます。" : "この部品の見た目の動き（onDraw）を、JavaScript で書けます。"),
        h("details", { class: "more" }, h("summary", {}, "自分で見た目を書く（CSS）"),
          field("CSS のクラス名", text(p, "css", { spellcheck: "false", placeholder: "例: my-title" }), "「見た目」の「自分の CSS」に書いたクラスを付けられます"),
          field("この部品だけの CSS", area(p, "style", { rows: "2", spellcheck: "false", placeholder: "例: color: #d42a60; font-size: 20px;" }))),
        h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => { const c = JSON.parse(JSON.stringify(p)); c.id = uid("p"); c.name = ""; scr.parts.splice(i + 1, 0, c); sel = c.id; changed(true); } }, "複製"), armButton("消す", "もう一度で消す", () => { scr.parts.splice(i, 1); sel = null; changed(true); }, "btn quiet")))];
  }

  // ---- 値 ----
  function drawVars() {
    const list = h("div", { class: "vars" });
    project.vars.forEach((v, i) => {
      const init = v.type === "cards" || v.type === "list" ? h("span", { class: "doc-note" }, "はじめは空") : v.type === "bool" ? select(String(!!v.init), [["false", "いいえ"], ["true", "はい"]], (x) => { v.init = x === "true"; changed(); }) : h("input", { class: "input", type: v.type === "number" ? "number" : "text", value: v.init ?? "", placeholder: "はじめの値", oninput: (e) => { v.init = v.type === "number" ? Number(e.target.value) || 0 : e.target.value; changed(); } });
      list.append(h("div", { class: "var" },
        h("input", { class: "input", value: v.name, maxlength: "30", "aria-label": "値の名前", style: "font-weight:700", onchange: (e) => { const name = e.target.value.trim().replace(/[{}]/g, ""); if (!name || project.vars.some((x) => x !== v && x.name === name)) { e.target.value = v.name; toast("同じ名前の値がもうあります", true); return; } rename(v.name, name); v.name = name; changed(true); } }),
        select(v.scope, [["shared", "みんなの値"], ["player", "ひとりずつの値"]], (x) => { v.scope = x; if (x !== "player") delete v.open; changed(true); }, { "aria-label": "だれの値か" }),
        select(v.type, VAR_TYPES, (x) => { v.type = x; v.init = x === "number" ? 0 : x === "bool" ? false : x === "cards" || x === "list" ? [] : ""; changed(true); }, { "aria-label": "種類" }),
        init,
        v.scope === "player" ? select(v.open === "count" ? "count" : v.open ? "yes" : "", [["", "本人だけに見える"], ["yes", "みんなに見せる"], ...(v.type === "cards" ? [["count", "枚数だけ見せる"]] : [])], (x) => { if (!x) delete v.open; else v.open = x === "count" ? "count" : true; changed(); }, { "aria-label": "だれに見えるか" }) : h("span", { class: "doc-note" }, "全員に見える"),
        armButton("消す", "もう一度で消す", () => { project.vars.splice(i, 1); changed(true); }, "btn quiet tiny")));
    });
    body.textContent = "";
    body.append(h("div", { class: "doc" }, h("section", { class: "doc-sec" },
      h("h2", {}, "値"),
      h("p", { class: "doc-lead" }, "ゲームのあいだ覚えておくものです。「みんなの値」は全員に見えます（今の問題・場のカード・残りの数）。「ひとりずつの値」は、その人だけが持ちます（点・手札・お題）。本人にだけ見える値は、ほかの人の端末には届きません。"),
      project.vars.length ? h("div", { class: "var var-head" }, h("span", {}, "名前"), h("span", {}, "だれの値"), h("span", {}, "種類"), h("span", {}, "はじめ"), h("span", {}, "見える人"), h("span", {})) : null,
      list,
      h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => { let n = 1; while (project.vars.some((v) => v.name === `値${n}`)) n++; project.vars.push({ id: uid("v"), name: `値${n}`, scope: "shared", type: "number", init: 0 }); changed(true); } }, icon("plus"), "値を足す")),
      h("p", { class: "doc-note" }, "文字の部品に {値の名前} と書くと、その値が出ます。ひとりずつの値は、見ている本人のものが出ます。"))));
  }
  function rename(old, name) { // 値の名前を変えたら、使っている所も直す
    const fix = (s) => (typeof s === "string" ? s.split(`{${old}}`).join(`{${name}}`) : s);
    for (const s of project.screens) for (const p of s.parts) { for (const k of ["text", "label", "options", "placeholder"]) if (p[k]) p[k] = fix(p[k]); if (p.value === old) p.value = name; if (p.show?.if?.name === old) p.show.if.name = name; if (p.show?.if) p.show.if.value = fix(p.show.if.value); }
    for (const r of project.rules) { for (const c of r.when) { if (c.name === old) c.name = name; c.value = fix(c.value); } for (const a of r.do) { for (const k of ["name", "from", "to"]) if (a[k] === old) a[k] = name; for (const k of ["value", "text", "title"]) if (a[k]) a[k] = fix(a[k]); } }
  }

  // ---- ルール: きっかけ → 条件 → すること ----
  function drawRules() {
    const box = h("div", { class: "rules" });
    const partOpts = (types) => [["", "（どれでも）"], ...allParts(types).map(({ p, s }) => [p.id, `${partLabel(p)} ― ${s.name}`])];
    const valHint = "数・文字、または {値の名前}。きっかけによって {答え} {カードの数} {押した人} も使えます";
    project.rules.forEach((r, i) => {
      const trig = TRIGGERS.find((t) => t[0] === r.on.type) || TRIGGERS[0];
      const onRow = h("div", { class: "rule-line" }, h("span", { class: "tag-when" }, "きっかけ"), select(r.on.type, TRIGGERS.map(([k, n]) => [k, n]), (v) => { r.on = { type: v }; changed(true); }, { "aria-label": "きっかけ" }),
        Array.isArray(trig[2]) ? select(r.on.part || "", partOpts(trig[2]), (v) => { if (v) r.on.part = v; else delete r.on.part; changed(); }, { "aria-label": "どの部品" }) : trig[2] === "screen" ? select(r.on.screen || "", [["", "（どの画面でも）"], ...project.screens.map((s) => [s.id, s.name])], (v) => { if (v) r.on.screen = v; else delete r.on.screen; changed(); }, { "aria-label": "どの画面" }) : null);
      const whenRows = r.when.map((c, k) => h("div", { class: "rule-line" }, h("span", { class: "tag-if" }, k === 0 ? "もし" : "かつ"), select(c.name, [...varOptions(), ["答え", "答え（選んだ・入れたもの）"], ["カードの数", "出されたカードの数"], ["人数", "人数"], ["答えた人数", "答えた人数"]], (v) => { c.name = v; changed(); }, { "aria-label": "くらべる値" }), select(c.op, OPS.map((o) => [o, o]), (v) => { c.op = v; changed(); }, { "aria-label": "くらべ方", style: "width:64px" }), h("input", { class: "input", value: c.value, placeholder: "くらべる相手", title: valHint, oninput: (e) => { c.value = e.target.value; changed(); } }), mini("trash", "この条件を消す", () => { r.when.splice(k, 1); changed(true); })));
      const doRows = r.do.map((a, k) => h("div", { class: "rule-line" }, h("span", { class: "tag-do" }, k === 0 ? "すること" : "つぎに"), select(a.t, ACTIONS, (v) => { r.do[k] = { t: v }; changed(true); }, { "aria-label": "すること" }), ...actionFields(a), h("span", { style: "flex:1" }), rot(mini("chevron", "上へ", () => { r.do.splice(k, 1); r.do.splice(k - 1, 0, a); changed(true); }, k === 0), -90), mini("trash", "これを消す", () => { r.do.splice(k, 1); changed(true); })));
      const jsView = h("pre", { class: "code", hidden: true });
      const jsBtn = h("button", { class: "btn quiet", type: "button", "aria-pressed": "false", onclick: () => { jsView.hidden = !jsView.hidden; jsBtn.setAttribute("aria-pressed", String(!jsView.hidden)); if (!jsView.hidden) jsView.textContent = ruleToJs(r, ""); } }, "JavaScript で見る");
      box.append(h("div", { class: "rule" },
        h("div", { class: "rule-head" }, h("input", { class: "input rule-name", value: r.name, maxlength: "40", placeholder: `ルール${i + 1}（名前はなくてもよい）`, "aria-label": "ルールの名前", oninput: (e) => { r.name = e.target.value; changed(); } }), rot(mini("chevron", "上へ", () => { project.rules.splice(i, 1); project.rules.splice(i - 1, 0, r); changed(true); }, i === 0), -90), rot(mini("chevron", "下へ", () => { project.rules.splice(i, 1); project.rules.splice(i + 1, 0, r); changed(true); }, i === project.rules.length - 1), 90), armButton("消す", "もう一度で消す", () => { project.rules.splice(i, 1); changed(true); }, "btn quiet tiny")),
        onRow, ...whenRows, ...doRows,
        h("div", { class: "row" }, h("button", { class: "btn quiet", type: "button", onclick: () => { r.when.push({ name: project.vars[0]?.name || "答え", op: "=", value: "" }); changed(true); } }, icon("plus"), "条件"), h("button", { class: "btn quiet", type: "button", onclick: () => { r.do.push({ t: "set" }); changed(true); } }, icon("plus"), "すること"), h("span", { style: "flex:1" }), jsBtn), jsView));
    });
    body.textContent = "";
    body.append(h("div", { class: "doc wide" }, h("section", { class: "doc-sec" },
      h("h2", {}, "ルール"),
      h("p", { class: "doc-lead" }, "「きっかけ」が起きたとき、「もし」に合えば、「すること」を上から順にやります。同じきっかけのルールがいくつもあれば、上から順に全部ためします。ルールはホストの画面だけで動くので、ほかの人がずるをすることはできません。"),
      box,
      h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: () => { project.rules.push({ id: uid("r"), name: "", on: { type: "press" }, when: [], do: [{ t: "set" }] }); changed(true); } }, icon("plus"), "ルールを足す"), h("span", { style: "flex:1" }), project.rules.length ? armButton("全部を JavaScript にする", "もう一度で、ルールをスクリプトに直す", rulesToFile) : null),
      h("p", { class: "doc-note" }, "ひとりずつの値を変える・足すときは、きっかけを起こした人（ボタンを押した人・答えた人）の値が変わります。ルールは、かんたんな所のための近道です。「JavaScript で見る」で同じ動きのコードが見られ、「全部を JavaScript にする」で scripts フォルダのファイルに直せます（そこから先は JavaScript で書きます）。"))));
  }
  function actionFields(a) {
    const val = (key, ph, w) => h("input", { class: "input", value: a[key] ?? "", placeholder: ph, style: w ? `width:${w}px;flex:none` : "", oninput: (e) => { a[key] = e.target.value; changed(); } });
    const pick = (key, opts, label) => select(a[key] ?? "", opts, (v) => { a[key] = v; changed(true); }, { "aria-label": label });
    const cardsShared = varOptions((v) => v.scope !== "player" && v.type === "cards"), cardsPlayer = varOptions((v) => v.scope === "player" && v.type === "cards");
    switch (a.t) {
      case "set": { const v = project.vars.find((x) => x.name === a.name); return [pick("name", varOptions(), "どの値"), h("span", {}, "を"), val("value", "この値に"), v?.scope === "player" ? check("全員ぶん", a.all, (x) => { a.all = x; changed(); }) : null]; }
      case "add": return [pick("name", varOptions((v) => v.type === "number"), "どの値"), h("span", {}, "に"), val("value", "足す数", 90)];
      case "show": return [pick("screen", [["", "（選ぶ）"], ...screenOptions()], "どの画面")];
      case "timer": return [val("value", "秒", 80), h("span", {}, "秒")];
      case "clearAnswers": return [pick("part", [["", "全部の部品"], ...allParts(["choices", "input"]).map(({ p }) => [p.id, partLabel(p)])], "どの部品")];
      case "firstTurn": return [pick("who", [["first", "最初の人"], ["actor", "きっかけの人"], ["random", "くじで決める"]], "だれに")];
      case "say": case "tell": return [val("text", "知らせる文。{値の名前} も使えます")];
      case "deck": return [pick("name", cardsShared, "どの値"), h("span", {}, "に"), pick("jokers", [[0, "ジョーカーなし"], [1, "ジョーカー1枚"], [2, "ジョーカー2枚"]], "ジョーカー")];
      case "deal": return [pick("from", cardsShared, "山札"), h("span", {}, "から"), pick("to", cardsPlayer, "手札"), h("span", {}, "へ"), val("value", "枚数", 70), h("span", {}, "枚ずつ")];
      case "draw": return [pick("from", cardsShared, "山札"), h("span", {}, "から"), pick("to", cardsPlayer, "手札"), h("span", {}, "へ"), val("value", "1", 60), h("span", {}, "枚")];
      case "play": return [pick("from", cardsPlayer, "手札"), h("span", {}, "から"), pick("to", cardsShared, "場"), h("span", {}, "へ")];
      case "end": return [h("span", {}, "順位は"), pick("name", varOptions(null, "（つけない）"), "順位を決める値"), pick("order", [["desc", "大きい順"], ["asc", "小さい順"]], "並べ方"), val("title", "結果の見出し（なくてもよい）")];
      case "call": return [val("name", "呼ぶ名前（スクリプトの game.on(\"call:名前\", ...) と同じ名前）")];
    }
    return [];
  }

  // ---- スクリプト ----
  function drawScript() {
    const files = listScripts();
    const usedBy = (f) => [...project.screens.filter((x) => x.script === f).map((x) => `画面「${x.name}」`), ...allParts().filter(({ p }) => p.script === f).map(({ p, s: sc }) => `${partLabel(p)}（${sc.name}）`)];
    const row = (f) => { const used = f === "scripts/game.js" ? ["ゲーム全体"] : usedBy(f); return h("li", {}, h("div", { class: "hist-main" }, h("code", { class: "ver" }, f.replace(/^scripts\//, "")), h("span", { class: "hist-meta" }, used.length ? used.join("、") : "どこにも付けていない（setup があれば動きます）")), h("div", { class: "hist-acts" }, h("button", { class: "btn", type: "button", onclick: () => openFile(f) }, "開く"))); };
    const ref = [
      ["ファイルの形", '// scripts/game.js（ゲーム全体）\nexport default {\n  onStart(game) {},\n  onTimeUp(game) {},\n  onTurn(game, e) {},\n  onScreen(game, e) {},\n};\n\n// 部品に付けたスクリプト\nexport default {\n  onPress(game, e) {},       // ボタン\n  onChoose(game, e) {},      // 選択肢  e.value e.index\n  onInput(game, e) {},       // 入力    e.value\n  onCard(game, e) {},        // 手札    e.card\n  onAllAnswered(game, e) {}, // 全員が答えた\n  onDraw(el, info) {},       // みんなの端末で、描くたび\n};\n// e.player = きっかけを起こした人'],
      ["値", 'game.get("名前")  game.set("名前", 値)  game.add("名前", 数)\ngame.of(e.player).get("名前")\ngame.of(e.player).set("名前", 値)\ngame.of(e.player).add("名前", 数)\ngame.players()   // [{ id, name }]\ngame.name(人)'],
      ["画面・番・時間", 'game.show("画面の名前")  game.screen()\ngame.turn()  game.setTurn(人)  game.nextTurn()\ngame.timer(秒)  game.stopTimer()\ngame.answers("部品の名前")  // { 人: 答え }\ngame.clearAnswers()'],
      ["カード", 'game.set("山札", game.shuffle(game.newDeck(0)))\ngame.deal("山札", "手札", 5)\ngame.draw("山札", e.player, "手札", 1)\ngame.moveCard(e.player, "手札", e.card, "場")\ngame.top("場")  game.cardValue(カード)  game.cardSuit(カード)'],
      ["yoin（賭ける）", '// async の関数の中で、await を付けて呼ぶ\nawait game.yoin.stake(e.player, 50)  // その人の yoin を場へ → { ok }\nawait game.yoin.pot()               // 場にある数\nawait game.yoin.payout({ [人のid]: 数 })  // 場から配る（場にある分まで）\nawait game.yoin.refund()            // 出した人に返す\ngame.yoin.balance(人)  // 残高（登録なしは null）\n// 画面の文では {自分のyoin} {場のyoin}'],
      ["ひみつの値", '// ホストの画面だけが持つ（山札・伏せたカード）\ngame.secret.set("山札", カードのリスト)\ngame.secret.get("山札")'],
      ["そのほか", 'game.say("全員へ")  game.tell(人, "その人へ")\ngame.random(6)  game.pick(リスト)\ngame.end({ by: "点", order: "desc" })\ngame.on("press", "部品の名前", (e) => {})  // setup の中で'],
      ["みんなの端末（onDraw の info）", 'info.value("値の名前")  info.me  info.isHost\ninfo.players  info.turn  info.screen\ninfo.say("自分にだけ出す知らせ")'],
    ];
    body.textContent = "";
    body.append(h("div", { class: "script" }, h("div", { class: "script-main", style: "grid-template-rows:auto;align-content:start;overflow:auto" }, h("div", { class: "doc", style: "padding:6px 4px;max-width:none" },
      h("section", { class: "doc-sec" }, h("h2", {}, "スクリプト"),
        h("p", { class: "doc-lead" }, "ゲームの動きは、JavaScript で書きます。ファイルは、プロジェクトの scripts フォルダに置きます。Hub の「コード」の場面でも、VS Code などでも書けます（保存すると、自動でゲームを作り直します）。"),
        h("ul", { class: "plain" }, h("li", {}, h("b", {}, "ゲーム全体"), " … scripts/game.js（始まったとき・時間切れ・番 など）"), h("li", {}, h("b", {}, "部品・画面に付ける"), " … 「画面」の場面で部品を選び、右の「スクリプトを付ける」を押す"), h("li", {}, h("b", {}, "だれの端末で動くか"), " … onPress などはホストの画面だけ（ずるができない）。onDraw だけは、みんなの端末で動く（動き・音・その人だけの見た目）")),
        files.includes("scripts/game.js") ? null : h("div", { class: "row" }, h("button", { class: "btn primary", type: "button", onclick: async () => { const f = await createFile("scripts/game.js", GAME_TEMPLATE); if (f) { await saveNow(); drawScript(); openFile(f); } } }, icon("plus"), "ゲーム全体のスクリプト（game.js）を作る")),
        files.length ? h("ul", { class: "hist" }, [...files].sort((a, b) => (b === "scripts/game.js") - (a === "scripts/game.js") || a.localeCompare(b)).map(row)) : h("p", { class: "doc-note" }, "まだスクリプトのファイルはありません。")),
      project.script ? h("section", { class: "doc-sec" }, h("h2", {}, "前の形のスクリプト"), h("p", { class: "doc-note" }, "前の Hub で書いたものです。今も動きますが、新しく書くときは scripts フォルダのファイルにしてください。"), h("textarea", { class: "input code-area", style: "min-height:160px", spellcheck: "false", "aria-label": "前の形のスクリプト", oninput: (e) => { project.script = e.target.value; changed(); } }, project.script)) : null)),
      h("aside", { class: "script-ref", "aria-label": "使える命令" }, h("h3", {}, "使える命令"), ref.map(([t, c]) => h("div", {}, h("b", {}, t), h("pre", { class: "code" }, c))))));
  }

  // ---- 見た目 ----
  function drawTheme() {
    const t = project.theme;
    const colorField = (label, key, def) => { const txt = h("input", { class: "input mono", value: t[key] || "", placeholder: def, maxlength: "9", spellcheck: "false", style: "width:110px", oninput: (e) => { const v = e.target.value.trim(); if (!v) delete t[key]; else if (/^#[0-9a-fA-F]{3,8}$/.test(v)) { t[key] = v; pickEl.value = v.length === 7 ? v : pickEl.value; } else return; changed(); } }); const pickEl = h("input", { type: "color", class: "swatch", value: /^#[0-9a-fA-F]{6}$/.test(t[key] || "") ? t[key] : def, "aria-label": label + "を選ぶ", oninput: (e) => { t[key] = e.target.value; txt.value = e.target.value; changed(); } }); return h("div", { class: "field" }, h("span", { class: "label" }, label), h("div", { class: "row", style: "gap:6px" }, pickEl, txt)); };
    const num = (label, key, min, max, def, unit) => field(label, h("div", { class: "row", style: "gap:6px" }, h("input", { class: "input", type: "number", min, max, value: t[key] ?? "", placeholder: String(def), style: "width:90px", oninput: (e) => { if (e.target.value === "") delete t[key]; else t[key] = Number(e.target.value); changed(); } }), h("span", {}, unit)));
    body.textContent = "";
    body.append(h("div", { class: "theme" }, h("div", { class: "doc" },
      h("section", { class: "doc-sec" }, h("h2", {}, "見た目"), h("p", { class: "doc-lead" }, "何も入れなければ、yein の色と丸みになります。変えたい所だけ入れます。"),
        h("div", { class: "theme-grid" }, colorField("目立つ色（ボタンなど）", "accent", "#ff5c8a"), colorField("背景", "bg", "#fffdf7"), colorField("文字", "ink", "#221a2b"), colorField("わくの中", "card", "#ffffff"), num("角の丸み", "radius", 0, 40, 16, "px"), num("文字の大きさ", "size", 12, 24, 16, "px")),
        field("背景の画像", h("input", { class: "input", value: t.bgImage || "", placeholder: "例: img/bg.png", spellcheck: "false", oninput: (e) => { if (e.target.value) t.bgImage = e.target.value; else delete t.bgImage; changed(); } }), "プロジェクトのフォルダの中の画像")),
      h("section", { class: "doc-sec" }, h("h2", {}, "自分の CSS"), h("p", { class: "doc-lead" }, "ここに書いた CSS は、ゲームの全部の画面に効きます。部品に付けたクラス名や、部品の種類（.yp-button .ybtn など）をねらって書けます。"),
        h("textarea", { class: "input code-area", style: "min-height:220px", spellcheck: "false", "aria-label": "自分の CSS", placeholder: ".my-title { color: #d42a60; letter-spacing: .1em; }\n.ybtn { border-radius: 12px; }", oninput: (e) => { t.css = e.target.value; changed(); } }, t.css || ""))),
      h("div", { class: "theme-side" }, h("div", { class: "eng-phone" }, frame))));
    post();
  }

  (async () => {
    const r = await api("GET", `/projects/${id}/engine`);
    if (dead) return;
    if (!r.ok) { body.append(h("p", { class: "doc-note", style: "padding:20px" }, r.error || "読み込めませんでした")); return; }
    project = r.project; snap = JSON.stringify(project); screenId = project.start; draw();
  })();
  // 選んでいる部品への操作（ショートカットとメニューから呼ぶ）
  const onPart = (fn) => { if (!project || tab !== "screen") return false; const scr = screen(), p = part(); if (!p) return false; fn(scr, p, scr.parts.indexOf(p)); changed(true); return true; };
  return {
    destroy() { dead = true; clearTimeout(timer); clearTimeout(snapTimer); window.removeEventListener("message", onMsg); },
    undo: () => !!project && travel(past, future), redo: () => !!project && travel(future, past),
    canUndo: () => past.length > 0 || (!!project && JSON.stringify(project) !== snap), canRedo: () => future.length > 0,
    saveNow, hasPart: () => !!project && tab === "screen" && !!part(),
    removePart: () => onPart((scr, p, i) => { scr.parts.splice(i, 1); sel = scr.parts[Math.min(i, scr.parts.length - 1)]?.id || null; }),
    duplicatePart: () => onPart((scr, p, i) => { const c = JSON.parse(JSON.stringify(p)); c.id = uid("p"); c.name = ""; scr.parts.splice(i + 1, 0, c); sel = c.id; }),
    movePart: (d) => onPart((scr, p, i) => { const to = Math.max(0, Math.min(scr.parts.length - 1, i + d)); scr.parts.splice(i, 1); scr.parts.splice(to, 0, p); }),
    selectNext: (d) => { if (!project || tab !== "screen") return false; const ps = screen().parts; if (!ps.length) return false; const i = ps.findIndex((x) => x.id === sel); sel = ps[Math.max(0, Math.min(ps.length - 1, i < 0 ? 0 : i + d))].id; drawScreenTab(); post(); return true; },
    goTab: (k) => { if (project && TABS.some((t) => t[0] === k)) { tab = k; draw(); } },
  };
}
