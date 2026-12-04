// yein Hub の画面。3つの場面がある: プロジェクトの一覧 / 新しいプロジェクト（質問に答える） / 作業の画面（プレビュー）
// ビルドなし・外の部品なし。確認ダイアログ（confirm / alert / prompt）は使わない。

import { $, h, ICONS, icon, isMac, keyLabel, store, api, toast, fmtSize, fmtAgo, playersText } from "/kit.js";
import { ruleEditor } from "/rule-editor.js";
import { historyView } from "/history-view.js";
import { engineEditor } from "/engine-editor.js";
import { codeEditor } from "/code-editor.js";
import { depotView } from "/depot-view.js";

// ---------- 上のメニュー ----------
// menus: [{ label, items: [{ label, keys, run, disabled, checked, soon } | { sep: true } | { title }] }]
let menuDefs = [], openMenu = null;
const itemsOf = (m) => (typeof m.items === "function" ? m.items() : m.items);
const findShortcut = (combo) => { for (const m of menuDefs) for (const it of itemsOf(m)) if ((it.keys === combo || (it.alt && it.alt.includes(combo))) && it.run) return it; return null; };
const typing = () => { const a = document.activeElement; return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable); };
function setMenus(defs) {
  closeMenu();
  menuDefs = defs;
  const bar = $("#menubar");
  bar.textContent = "";
  defs.forEach((m, i) => {
    const b = h("button", { class: "menu-btn", type: "button", role: "menuitem", "aria-haspopup": "true", "aria-expanded": "false", tabindex: i === 0 ? "0" : "-1" }, m.label);
    b.addEventListener("click", () => (openMenu?.index === i ? closeMenu() : showMenu(i)));
    b.addEventListener("pointerenter", () => { if (openMenu && openMenu.index !== i) showMenu(i); });
    b.addEventListener("keydown", (e) => {
      const btns = [...bar.children];
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const n = (i + (e.key === "ArrowRight" ? 1 : btns.length - 1)) % btns.length; btns[n].focus(); if (openMenu) showMenu(n, true); }
      if (e.key === "ArrowDown") { e.preventDefault(); showMenu(i, true); }
    });
    bar.append(b);
  });
}
function showMenu(i, focusFirst = false) {
  closeMenu(false);
  const def = menuDefs[i], btn = $("#menubar").children[i];
  if (!def || !btn) return;
  const items = itemsOf(def);
  const menu = h("div", { class: "menu", role: "menu", "aria-label": def.label });
  for (const it of items) {
    if (it.sep) { menu.append(h("div", { class: "menu-sep", role: "separator" })); continue; }
    if (it.title) { menu.append(h("div", { class: "menu-label" }, it.title)); continue; }
    const checked = typeof it.checked === "function" ? it.checked() : it.checked;
    const disabled = it.soon || (typeof it.disabled === "function" ? it.disabled() : it.disabled);
    const el = h("button", { class: "menu-item", type: "button", role: checked == null ? "menuitem" : "menuitemcheckbox", "aria-checked": checked == null ? null : String(!!checked), disabled: !!disabled, tabindex: "-1" },
      h("span", {}, checked ? icon("check") : null), h("span", {}, it.label),
      it.soon ? h("span", { class: "soon" }, "これから") : it.keys ? h("span", { class: "keys" }, keyLabel(it.keys)) : h("span", {}));
    el.addEventListener("click", () => { closeMenu(); it.run?.(); });
    menu.append(el);
  }
  const r = btn.getBoundingClientRect();
  menu.style.left = Math.max(6, Math.min(r.left, innerWidth - 346)) + "px";
  menu.style.top = r.bottom + 4 + "px";
  menu.addEventListener("keydown", (e) => {
    const els = [...menu.querySelectorAll(".menu-item:not(:disabled)")];
    const at = els.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); els[(at + 1) % els.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); els[(at - 1 + els.length) % els.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); els[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); els.at(-1)?.focus(); }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const n = (i + (e.key === "ArrowRight" ? 1 : menuDefs.length - 1)) % menuDefs.length; showMenu(n, true); }
    else if (e.key === "Tab") closeMenu();
  });
  document.body.append(menu);
  btn.setAttribute("aria-expanded", "true");
  openMenu = { index: i, menu, btn };
  if (focusFirst) menu.querySelector(".menu-item:not(:disabled)")?.focus();
}
function closeMenu(refocus = true) {
  if (!openMenu) return;
  const { menu, btn } = openMenu;
  const had = menu.contains(document.activeElement);
  menu.remove(); btn.setAttribute("aria-expanded", "false"); openMenu = null;
  if (refocus && had) btn.focus();
}
document.addEventListener("pointerdown", (e) => { if (openMenu && !openMenu.menu.contains(e.target) && !$("#menubar").contains(e.target)) closeMenu(false); closePop(e); });
window.addEventListener("blur", () => closeMenu(false)); // プレビューの中を押したとき
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { if (openMenu) { e.preventDefault(); closeMenu(); } else closePop(); return; }
  if (openMenu) return; // メニューを開いているあいだは、矢印キーなどはメニューの中の移動に使う
  const combo = (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Shift+" : "") + (e.key === "Enter" ? "Enter" : e.code.startsWith("Digit") ? e.code.slice(5) : e.code.startsWith("Key") ? e.code.slice(3) : e.key);
  const it = findShortcut(combo);
  if (!it) return;
  if (it.notInText && typing()) return; // 文字を打っているあいだは、入力欄のふつうの動き（文字の元に戻す・消す）にまかせる
  const disabled = typeof it.disabled === "function" ? it.disabled() : it.disabled;
  if (disabled && !it.always) return;
  e.preventDefault();
  if (!disabled) it.run();
});
// 小さな吹き出し（アイコン選びなど）
let pop = null;
function openPop(anchor, content) {
  closePop();
  const el = h("div", { class: "pop", role: "dialog" }, content);
  document.body.append(el);
  const r = anchor.getBoundingClientRect();
  el.style.left = Math.max(8, Math.min(r.left, innerWidth - 308)) + "px";
  el.style.top = Math.min(r.bottom + 6, innerHeight - el.offsetHeight - 8) + "px";
  pop = { el, anchor };
  return el;
}
function closePop(e) { if (!pop) return; if (e && (pop.el.contains(e.target) || pop.anchor.contains(e.target))) return; pop.el.remove(); pop = null; }

// 見た目（明るい・暗い）
const themeNow = () => store.get("hub.theme", "auto");
function setTheme(t) { store.set("hub.theme", t); if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; }
const themeItems = () => [{ title: "見た目" }, ...[["auto", "パソコンの設定に合わせる"], ["light", "明るい"], ["dark", "暗い"]].map(([k, label]) => ({ label, checked: () => themeNow() === k, run: () => setTheme(k) }))];
const helpMenu = () => ({ label: "ヘルプ", items: [
  { label: "yein のゲームの作り方", soon: true },
  { label: "AI とつなぐ（MCP）", run: () => go("/mcp") },
  { sep: true },
  { label: "新しい版があるか確かめる", run: async () => { const r = await api("GET", "/update?force=1"); update = r; toast(!r.checked ? "確かめられませんでした（ネットにつながっていないかもしれません）" : r.newer ? `新しい yein Hub ${r.latest} があります` : `いまの yein Hub ${r.current} が、いちばん新しい版です`, !r.checked); if (location.pathname === "/") route(); } },
  { label: "起動したとき、自動で確かめる", checked: () => hub.settings.updateCheck !== false, run: async () => { const v = hub.settings.updateCheck === false; const r = await api("PUT", "/settings", { updateCheck: v }); if (r.ok) hub.settings = { ...hub.settings, updateCheck: v }; } },
  { label: `yein Hub ${hub.version}`, disabled: true },
] });
let update = null; // 新しい版の知らせ（/api/update の返事）

// ---------- 行き先 ----------
let hub = { version: "", home: "", templates: [], settings: {} };
let leave = null; // いまの場面を片づける関数
function go(path, replace = false) { if (location.pathname !== path) history[replace ? "replaceState" : "pushState"](null, "", path); route(); }
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[data-link]");
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault(); go(a.getAttribute("href"));
});
window.addEventListener("popstate", route);
async function route() {
  leave?.(); leave = null; closeMenu(false); closePop();
  $("#barTitle").textContent = ""; $("#barTools").textContent = "";
  const main = $("#main");
  main.textContent = "";
  const p = location.pathname;
  const m = /^\/p\/([a-z0-9-]+)$/.exec(p);
  if (m) return workView(main, m[1]);
  if (p === "/new") return newView(main);
  if (p === "/mcp") return mcpView(main);
  if (p === "/depot") {
    document.title = "投稿と審査 - yein Hub";
    setMenus([{ label: "ファイル", items: [{ label: "プロジェクトの一覧へ戻る", run: () => go("/") }] }, { label: "表示", items: themeItems }, helpMenu()]);
    const ui = depotView(main, { go }); leave = () => ui.destroy(); return;
  }
  return homeView(main);
}

// ---------- プロジェクトの一覧 ----------
async function homeView(main) {
  document.title = "プロジェクト - yein Hub";
  setMenus([
    { label: "ファイル", items: [
      { label: "新しいプロジェクト", keys: "Alt+N", run: () => go("/new") },
      { sep: true },
      { label: "プロジェクトの置き場を開く", run: revealHome },
      { sep: true },
      { label: "投稿の様子・審査", run: () => go("/depot") },
    ] },
    { label: "表示", items: themeItems },
    helpMenu(),
  ]);
  const page = h("div", { class: "page" });
  const box = h("div", { class: "home" }, h("p", { class: "loading" }, "プロジェクトを読み込んでいます"));
  page.append(box); main.append(page);
  const r = await api("GET", "/projects");
  if (location.pathname !== "/") return;
  box.textContent = "";
  if (!r.ok) { box.append(h("div", { class: "problem" }, h("h1", {}, "一覧を読み込めませんでした"), h("p", {}, r.error), h("button", { class: "btn", type: "button", onclick: route }, icon("refresh"), "もう一度"))); return; }
  if (update === null) api("GET", "/update").then((u) => { update = u || {}; if (u?.newer && location.pathname === "/") route(); }); // はじめに1回だけ確かめる（止めてあれば何もしない）
  if (update?.newer) box.append(h("div", { class: "callout update", role: "status" },
    h("b", {}, `新しい yein Hub ${update.latest} があります（いまは ${update.current}）`),
    update.notes ? h("p", {}, update.notes) : null,
    h("div", { class: "row" }, update.url ? h("a", { class: "btn", href: update.url, target: "_blank", rel: "noopener noreferrer" }, "受け取る場所を開く") : null, h("button", { class: "btn quiet", type: "button", onclick: () => { update = { ...update, newer: false }; route(); } }, "あとで"))));
  box.append(h("div", { class: "home-head" },
    h("div", {}, h("h1", {}, "プロジェクト"),
      h("div", { class: "where" }, icon("folder"), h("code", {}, r.home), h("button", { class: "btn quiet", type: "button", style: "height:24px;padding:0 8px", onclick: revealHome }, "開く"))),
    h("a", { class: "btn primary big", href: "/new", "data-link": true }, icon("plus"), "新しいプロジェクト")));
  if (!r.projects.length) {
    box.append(h("div", { class: "empty" },
      h("h2", {}, "最初のゲームを作りましょう"),
      h("p", {}, "いくつかの質問に答えると、すぐ動くひな形ができます。できたゲームは、3人ぶんの画面を並べてその場で試せます。"),
      h("dl", {}, h("dt", {}, "game.json"), h("dd", {}, "名前や人数などの設定。Hub の画面から変えられます"), h("dt", {}, "index.html"), h("dd", {}, "ゲーム本体"), h("dt", {}, "rule.html"), h("dd", {}, "遊び方のページ")),
      h("a", { class: "btn primary big", href: "/new", "data-link": true }, icon("plus"), "新しいプロジェクト"),
      h("p", { style: "font-size:12px" }, "もう作ってあるゲームは、フォルダごと「プロジェクトの置き場」に入れると、ここに出ます。")));
    return;
  }
  box.append(h("ul", { class: "plist" }, r.projects.map((g) => h("li", {},
    h("a", { class: "prow", href: "/p/" + g.id, "data-link": true },
      h("span", { class: "tile", "aria-hidden": "true" }, g.icon),
      h("span", { style: "min-width:0" }, h("span", { class: "pname" }, h("b", {}, g.name), h("code", {}, g.id)), h("span", { class: "pdesc", style: "display:block" }, g.description || "（説明はまだありません）")),
      h("span", { class: "meta num" }, icon("users"), playersText(g)),
      h("span", { class: "meta num" }, icon("clock"), fmtAgo(g.mtime)),
      h("span", { class: "go" }, icon("chevron")))))));
}
async function revealHome() { const r = await api("POST", "/home/reveal"); if (!r.ok) toast("フォルダを開けませんでした", true); }

// ---------- 新しいプロジェクト ----------
const EMOJI = ["🎲", "🃏", "🎴", "🀄", "🎯", "🧩", "🎮", "👑", "🕵️", "🐺", "🦊", "🐱", "🐧", "🐙", "👻", "🤖", "💣", "⚡", "🔥", "💎", "🪙", "🍙", "🍣", "🍰", "☕", "🎤", "🎨", "✏️", "🔢", "❓", "⏱️", "🏆"];
function emojiGrid(current, onPick) {
  return h("div", { class: "emoji-grid", role: "group", "aria-label": "アイコン" }, EMOJI.map((e) => h("button", { type: "button", "aria-pressed": String(e === current), "aria-label": e, onclick: () => onPick(e) }, e)));
}
function stepper(value, lo, hi, onChange, label) {
  const out = h("output", {}, String(value));
  const minus = h("button", { type: "button", "aria-label": `${label}を1減らす` }, icon("minus"));
  const plus = h("button", { type: "button", "aria-label": `${label}を1増やす` }, icon("plus"));
  const el = h("span", { class: "stepper", role: "group", "aria-label": label }, minus, out, plus);
  const set = (v, fire = true) => { value = Math.max(lo, Math.min(hi, v)); out.textContent = String(value); minus.disabled = value <= lo; plus.disabled = value >= hi; if (fire) onChange(value); };
  minus.onclick = () => set(value - 1); plus.onclick = () => set(value + 1);
  el.set = (v) => set(v, false); el.bounds = (a, b) => { lo = a; hi = b; set(value, false); };
  set(value, false);
  return el;
}
async function newView(main) {
  document.title = "新しいプロジェクト - yein Hub";
  setMenus([{ label: "ファイル", items: [{ label: "プロジェクトの一覧へ戻る", run: () => go("/") }] }, { label: "表示", items: themeItems }, helpMenu()]);
  const existing = new Set(((await api("GET", "/projects")).projects || []).map((p) => p.id));
  if (location.pathname !== "/new") return;
  const a = { name: "", id: "", idTouched: false, minPlayers: 2, maxPlayers: 8, minutes: 5, description: "", icon: "🎲", template: "simultaneous", authorName: hub.settings.author?.name || "", authorId: hub.settings.author?.id || "" };
  let at = 0, reached = 0, busy = false, serverErr = null;
  const slug = (s) => s.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const idError = () => (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(a.id) ? "英小文字・数字・ハイフンで、2〜40文字にしてください" : existing.has(a.id) ? "同じ ID のプロジェクトがもうあります" : null);
  const steps = [
    { key: "name", title: "名前", sum: () => a.name, valid: () => (a.name.trim() ? null : "名前を入れてください"),
      q: "ゲームの名前は？", lead: "部屋のゲーム選びに出る名前です。あとから変えられます。",
      body: () => h("div", { class: "field" }, h("label", { for: "w-name", class: "label" }, "名前"), h("input", { id: "w-name", class: "input xl", maxlength: "60", autocomplete: "off", value: a.name, placeholder: "例: かぶらない数字", oninput: (e) => { a.name = e.target.value; if (!a.idTouched) a.id = slug(a.name); sync(); } })) },
    { key: "id", title: "ID", sum: () => a.id, valid: idError,
      q: "ID を決めましょう", lead: "フォルダの名前と、yein でのアドレスに使います。あとから変えにくいので、短くわかりやすいものに。",
      body: () => h("div", { class: "field" }, h("label", { for: "w-id", class: "label" }, "ID"), h("input", { id: "w-id", class: "input xl mono", maxlength: "40", autocomplete: "off", spellcheck: "false", value: a.id, placeholder: "例: unique-number", oninput: (e) => { a.id = e.target.value.trim().toLowerCase(); a.idTouched = true; serverErr = null; sync(); } }), h("p", { class: "hint" }, "使える文字: 英小文字（a〜z）・数字・ハイフン（-）")) },
    { key: "players", title: "人数と時間", sum: () => `${playersText(a)}・約${a.minutes}分`, valid: () => null,
      q: "何人で、どのくらい遊びますか？", lead: "yein の部屋は 16人まで。人数が足りないと、ホストはゲームを始められません。",
      body: () => {
        const lo = stepper(a.minPlayers, 1, 16, (v) => { a.minPlayers = v; if (a.maxPlayers < v) { a.maxPlayers = v; hi.set(v); } sync(); }, "少ないほうの人数");
        const hi = stepper(a.maxPlayers, 1, 16, (v) => { a.maxPlayers = v; if (a.minPlayers > v) { a.minPlayers = v; lo.set(v); } sync(); }, "多いほうの人数");
        const min = stepper(a.minutes, 1, 60, (v) => { a.minutes = v; sync(); }, "遊ぶ時間（分）");
        return h("div", { class: "group" }, h("div", { class: "field" }, h("span", { class: "label" }, "人数"), h("div", { class: "row" }, lo, h("span", {}, "人から"), hi, h("span", {}, "人まで"))), h("div", { class: "field" }, h("span", { class: "label" }, "1回の時間"), h("div", { class: "row" }, h("span", {}, "約"), min, h("span", {}, "分"))));
      } },
    { key: "about", title: "説明とアイコン", sum: () => `${a.icon} ${a.description}`, valid: () => null,
      q: "どんなゲームですか？", lead: "ひとことで。ゲーム選びの一覧に、名前といっしょに出ます。",
      body: () => h("div", { class: "group" },
        h("div", { class: "field" }, h("label", { for: "w-desc", class: "label" }, "ひとこと"), h("textarea", { id: "w-desc", class: "input", maxlength: "200", rows: "2", placeholder: "例: 1〜10 から数字を選ぶ。かぶらなかった中で、いちばん大きい人の勝ち", oninput: (e) => { a.description = e.target.value; sync(); } }, a.description)),
        h("div", { class: "field" }, h("span", { class: "label" }, "アイコン"), (() => { const g = h("div", {}); const draw = () => { g.textContent = ""; g.append(emojiGrid(a.icon, (e) => { a.icon = e; draw(); sync(); })); }; draw(); return g; })(),
          h("div", { class: "row", style: "margin-top:6px" }, h("label", { for: "w-icon", class: "hint" }, "ほかの絵文字を使う"), h("input", { id: "w-icon", class: "input", style: "width:72px;text-align:center;font-size:18px", maxlength: "8", value: EMOJI.includes(a.icon) ? "" : a.icon, oninput: (e) => { const v = [...e.target.value.trim()].slice(0, 4).join(""); if (v) { a.icon = v; sync(); } } })))) },
    { key: "template", title: "ひな形", sum: () => hub.templates.find((t) => t.id === a.template)?.name || "", valid: () => null,
      q: "どの形から始めますか？", lead: "すぐ動く見本が入ります。中身は、あとで好きなように書きかえられます。",
      body: () => h("div", { class: "pick", role: "radiogroup", "aria-label": "ひな形" }, hub.templates.map((t) => h("label", {}, h("input", { type: "radio", name: "tpl", value: t.id, checked: a.template === t.id, onchange: () => { a.template = t.id; sync(); } }), h("span", {}, h("b", {}, t.name), h("span", {}, t.hint))))) },
    { key: "author", title: "作者", sum: () => (a.authorName || a.authorId ? `${a.authorName}${a.authorId ? `（@${a.authorId}）` : ""}` : "あとで"), valid: () => null,
      q: "作者の名前は？", lead: "遊び方ページのいちばん下に「作者：名前（@ID）」と出ます。空のままでも作れます。次からは、ここに入れたものが最初から入ります。",
      body: () => h("div", { class: "two" },
        h("div", { class: "field" }, h("label", { for: "w-an", class: "label" }, "名前"), h("input", { id: "w-an", class: "input", maxlength: "40", autocomplete: "off", value: a.authorName, oninput: (e) => { a.authorName = e.target.value; sync(); } })),
        h("div", { class: "field" }, h("label", { for: "w-ai", class: "label" }, "yein の ID"), h("input", { id: "w-ai", class: "input mono", maxlength: "40", autocomplete: "off", spellcheck: "false", value: a.authorId, oninput: (e) => { a.authorId = e.target.value.replace(/^@/, ""); sync(); } }))) },
  ];
  const rail = h("ol", {}), qbox = h("div", { class: "wiz-q" }), side = h("div", { class: "wiz-side" });
  main.append(h("div", { class: "wiz" }, h("nav", { class: "wiz-rail", "aria-label": "質問の一覧" }, h("h2", {}, "新しいプロジェクト"), rail), h("div", { class: "wiz-main" }, qbox), side));
  let errEl, nextBtn;
  function sync() { // 入力のたびに、左の答えと右の見え方だけ直す（入力欄は作り直さない）
    rail.textContent = "";
    steps.forEach((s, i) => rail.append(h("li", {}, h("button", { class: "wiz-step", type: "button", "aria-current": i === at ? "step" : null, disabled: i > reached, onclick: () => { if (i <= reached) { at = i; draw(); } } }, h("b", {}, s.title), h("span", {}, i <= reached ? s.sum() : "")))));
    side.textContent = "";
    side.append(h("h2", {}, "yein での見え方"),
      h("div", { class: "lobby-card" }, h("span", { class: "tile", "aria-hidden": "true" }, a.icon), h("div", {}, h("b", {}, a.name || "ゲームの名前"), h("p", {}, a.description || "ひとことの説明"), h("small", { class: "num" }, `👥 ${playersText(a)}　⏱ 約${a.minutes}分`))),
      h("p", { class: "side-note" }, "できるフォルダ", h("br"), h("code", {}, `${hub.home}${hub.platform === "win32" ? "\\" : "/"}${a.id || "…"}`)));
    const err = serverErr || (reached > at || errEl?.dataset.show ? steps[at].valid() : null);
    if (errEl) { errEl.textContent = err || ""; errEl.hidden = !err; }
    const input = qbox.querySelector(".input"); if (input) input.setAttribute("aria-invalid", String(!!err && (at === 0 || at === 1)));
  }
  function draw() {
    const s = steps[at];
    qbox.textContent = "";
    errEl = h("p", { class: "err", role: "alert", hidden: true, style: "color:var(--danger);font-weight:700;font-size:12.5px" });
    nextBtn = h("button", { class: "btn primary big", type: "submit" }, at === steps.length - 1 ? "プロジェクトを作る" : "次へ");
    const form = h("form", { novalidate: true, style: "display:grid;gap:18px" }, h("h1", {}, s.q), h("p", { class: "lead" }, s.lead), s.body(), errEl,
      h("div", { class: "wiz-actions" }, at > 0 ? h("button", { class: "btn big", type: "button", onclick: () => { at--; draw(); } }, icon("back"), "戻る") : h("a", { class: "btn big quiet", href: "/", "data-link": true }, "やめる"), h("span", { class: "grow" }), h("span", { class: "hint num", style: "color:var(--ink-3);font-size:12px" }, `${at + 1} / ${steps.length}`), nextBtn));
    form.addEventListener("submit", (e) => { e.preventDefault(); next(); });
    form.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "TEXTAREA" && !e.shiftKey) { e.preventDefault(); next(); } });
    qbox.append(form);
    sync();
    (qbox.querySelector("input:not([type=radio]), textarea") || qbox.querySelector("input:checked") || nextBtn).focus();
  }
  async function next() {
    if (busy) return;
    const err = steps[at].valid();
    if (err) { errEl.dataset.show = "1"; sync(); qbox.querySelector(".input")?.focus(); return; }
    if (at < steps.length - 1) { at++; reached = Math.max(reached, at); draw(); return; }
    for (let i = 0; i < steps.length; i++) if (steps[i].valid()) { at = i; draw(); errEl.dataset.show = "1"; sync(); return; }
    busy = true; nextBtn.disabled = true; nextBtn.textContent = "作っています";
    const r = await api("POST", "/projects", { id: a.id, name: a.name, description: a.description, icon: a.icon, minPlayers: a.minPlayers, maxPlayers: a.maxPlayers, minutes: a.minutes, template: a.template, author: { name: a.authorName, id: a.authorId } });
    busy = false;
    if (!r.ok) { serverErr = r.error || "作れませんでした"; if (r.field === "id") { at = 1; existing.add(a.id); } else if (r.field === "name") at = 0; draw(); return; }
    hub.settings.author = { name: a.authorName, id: a.authorId };
    go("/p/" + r.id);
  }
  draw();
}

// ---------- 作業の画面 ----------
const TAG_GROUPS = [
  ["遊び方", ["トーク", "人狼", "心理戦", "推理", "大喜利", "ことば", "クイズ", "早押し", "協力", "ペア", "ほっこり"]],
  ["操作", ["アクション", "反射", "スマホを動かす", "音", "記憶", "パズル", "お絵描き", "3D"]],
  ["種類", ["定番", "カード", "ボードゲーム", "サイコロ", "カジノ", "スポーツ", "シミュレーション", "スコアアタック"]],
];
const PHONE_W = 360, PHONE_H = 640;
async function workView(main, id) {
  const first = await api("GET", "/projects/" + id);
  if (location.pathname !== "/p/" + id) return;
  if (!first.ok) {
    document.title = "見つかりません - yein Hub";
    setMenus([{ label: "ファイル", items: [{ label: "プロジェクトの一覧へ戻る", run: () => go("/") }] }, helpMenu()]);
    main.append(h("div", { class: "problem" }, h("h1", {}, "このプロジェクトは見つかりませんでした"), h("p", {}, `「${id}」というフォルダが、プロジェクトの置き場にありません。名前を変えたか、消したのかもしれません。`), h("a", { class: "btn primary", href: "/", "data-link": true }, "プロジェクトの一覧へ")));
    return;
  }
  let project = first.project;
  const prefs = { seats: 3, auto: true, left: true, right: true, logs: true, ...store.get("hub.p." + id, {}) };
  const savePrefs = () => store.set("hub.p." + id, prefs);
  let run = null, seatEls = [], logs = [], logFilter = "all", errors = 0, gone = false;
  const lan = { on: false, urls: [], phones: 1, open: false, error: "" }; // スマホで試す（同じ Wi-Fi のスマホから入る）

  // --- 骨組み ---
  const treeEl = h("ul", { class: "tree" }), treeFoot = h("p", { class: "tree-foot" });
  const left = h("aside", { class: "side side-l", "aria-label": "ファイル" }, h("div", { class: "side-head" }, h("h2", {}, "ファイル"),
    h("span", { class: "side-tools" },
      h("button", { class: "btn quiet icon", type: "button", title: "新しいファイル", "aria-label": "新しいファイル", onclick: () => beginCreate(false) }, icon("fileplus")),
      h("button", { class: "btn quiet icon", type: "button", title: "新しいフォルダ", "aria-label": "新しいフォルダ", onclick: () => beginCreate(true) }, icon("folderplus")),
      h("button", { class: "btn quiet icon", type: "button", title: "フォルダを開く", "aria-label": "フォルダを開く", onclick: reveal }, icon("open")))), treeEl, treeFoot);
  const stage = h("div", { class: "stage" });
  const stageBar = h("div", { class: "stage-bar" });
  const logList = h("ul", { class: "log-list", "aria-label": "ログ" });
  const logCount = h("span", { class: "count" });
  const logsEl = h("section", { class: "logs", "aria-label": "ログ" });
  // まん中は3つの場面を切りかえる: プレビュー / 遊び方ページ / リリース
  const TABS = [...(project.engine ? [["engine", "エンジン"]] : []), ["preview", "プレビュー"], ["code", "コード"], ["rule", "遊び方ページ"], ["history", "リリース"]];
  const codePane = h("div", { class: "pane pane-code", role: "tabpanel", hidden: true });
  let codeUi = null;
  const ensureCode = () => (codeUi ||= codeEditor(codePane, { id, reveal, onSaved: () => {} }));
  async function openFile(p) { if (await ensureCode().open(p)) { selPath = p; setTab("code"); drawTree(); return true; } return false; }
  const enginePane = h("div", { class: "pane pane-eng", role: "tabpanel", hidden: true });
  let engineUi = null;
  const tabBar = h("div", { class: "tabs", role: "tablist", "aria-label": "作業の場面" });
  const previewPane = h("div", { class: "pane pane-preview", role: "tabpanel" }, stageBar, stage, logsEl);
  const rulePane = h("div", { class: "pane pane-doc", role: "tabpanel", hidden: true });
  const histPane = h("div", { class: "pane pane-doc", role: "tabpanel", hidden: true });
  const center = h("section", { class: "center", "aria-label": "作業" }, tabBar, enginePane, previewPane, codePane, rulePane, histPane);
  let tab = "preview", ruleUi = null, histUi = null, stale = null, flushSettings = null;
  const activeUi = () => (tab === "engine" ? engineUi : tab === "rule" ? ruleUi : null); // 元に戻す・やり直すの相手
  const engineOn = () => tab === "engine" && !!engineUi;
  // 保存は自動だが、Ctrl+S で「いますぐ全部」保存できる
  async function saveAll() { await Promise.all([engineUi?.saveNow(), ruleUi?.saveNow(), codeUi?.saveNow(), flushSettings?.()]); if (!gone) toast("保存しました"); }
  function setTab(k) {
    tab = k;
    tabBar.textContent = "";
    for (const [key, name] of TABS) tabBar.append(h("button", { class: "tab", type: "button", role: "tab", "aria-selected": String(key === tab), onclick: () => setTab(key) }, name));
    previewPane.hidden = tab !== "preview"; rulePane.hidden = tab !== "rule"; histPane.hidden = tab !== "history"; enginePane.hidden = tab !== "engine"; codePane.hidden = tab !== "code";
    if (tab === "code") ensureCode();
    if (tab === "engine" && !engineUi) engineUi = engineEditor(enginePane, { id, hub, onSaved: () => refreshChecks(["index.html"]), openFile, hasFile: (p) => project.files.some((f) => f.path === p), listScripts: () => project.files.filter((f) => !f.dir && /^scripts\/[^/]+\.js$/.test(f.path)).map((f) => f.path),
      createFile: async (p, content) => { if (!project.files.some((f) => f.path === "scripts")) await api("POST", `/projects/${id}/files`, { path: "scripts", dir: true }); const r = await api("POST", `/projects/${id}/files`, { path: p, content }); if (!r.ok) { toast(r.error || "作れませんでした", true); return null; } await refreshChecks([r.path]); return r.path; } });
    if (tab === "rule" && !ruleUi) ruleUi = ruleEditor(rulePane, { id, onSaved: () => refreshChecks(["rule.html"]), importCards: () => importPack("cards") });
    if (tab === "history") { if (!histUi) histUi = historyView(histPane, { id, go, getProject: () => project, onChanged: (restored) => { refreshChecks(); if (restored) { drawInspectorSoon(); ruleUi?.reload(); if (run) start("中身を戻したので、はじめから試します"); } } }); else histUi.refresh(); }
    if (tab === "preview") { if (stale && run) { const why = stale; stale = null; start(why); } else fit(); }
  }
  async function importPack(pack) {
    const r = await api("POST", `/projects/${id}/packs`, { pack });
    if (!r.ok) { toast(r.error || "入れられませんでした", true); return false; }
    toast(`${hub.packs?.[pack] || "素材"}を「${r.folder}」フォルダに入れました（${r.files}個）`);
    if (pack === "cards") ruleUi?.setHasCards(true);
    refreshChecks();
    return true;
  }
  const drawInspectorSoon = () => setTimeout(() => { if (!gone) drawInspector(); }, 400);
  const inspector = h("div", { class: "side-body" });
  const savedEl = h("span", { class: "saved", role: "status" }, "保存しました");
  const right = h("aside", { class: "side side-r", "aria-label": "ゲームの設定" }, h("div", { class: "side-head" }, h("h2", {}, "ゲームの設定"), savedEl), inspector);
  const work = h("div", { class: "work" }, left, center, right);
  main.append(work);
  // せまい窓では、設定のパネルは呼んだときだけ出す（プレビューの場所を空けるため）
  let narrowRight = false;
  const narrow = () => innerWidth <= 1080;
  const rightShown = () => (narrow() ? narrowRight : prefs.right);
  const applyPanels = () => { work.classList.toggle("no-left", !prefs.left); work.classList.toggle("no-right", !prefs.right); work.classList.toggle("show-right", narrow() && narrowRight); logsEl.classList.toggle("closed", !prefs.logs); fit(); };

  // --- 上の帯 ---
  function drawBar() {
    document.title = `${project.name} - yein Hub`;
    const t = $("#barTitle"); t.textContent = "";
    t.append(h("span", { class: "emoji", "aria-hidden": "true" }, project.icon), h("span", { class: "name" }, project.name), h("span", { class: "pid" }, project.id));
  }
  setMenus([
    { label: "ファイル", items: [
      { label: "新しいプロジェクト", keys: "Alt+N", run: () => go("/new") },
      { label: "プロジェクトの一覧へ戻る", run: () => go("/") },
      { sep: true },
      { label: "新しいファイル", keys: "Alt+F", run: () => beginCreate(false) },
      { label: "新しいフォルダ", keys: "Alt+Shift+F", run: () => beginCreate(true) },
      { label: "このプロジェクトのフォルダを開く", keys: "Alt+O", run: reveal },
      { sep: true },
      { label: "バックアップを作る・戻す", run: () => setTab("history") },
      { sep: true },
      { title: "素材を入れる" },
      { label: "トランプ（52枚・ジョーカー・裏面）", run: () => importPack("cards") },
      { label: "サイコロ", run: () => importPack("dice") },
      { label: "チップ", run: () => importPack("chips") },
    ] },
    { label: "編集", items: () => { const ui = activeUi(); return [
      { label: "元に戻す", keys: "Ctrl+Z", notInText: true, disabled: !ui?.canUndo(), run: () => { if (!ui.undo()) toast("これより前には戻せません"); } },
      { label: "やり直す", keys: "Ctrl+Shift+Z", alt: ["Ctrl+Y"], notInText: true, disabled: !ui?.canRedo(), run: () => ui.redo() },
      { sep: true },
      { label: "保存する", keys: "Ctrl+S", always: true, run: saveAll },
      { sep: true },
      { title: "選んでいる部品（エンジン）" },
      { label: "複製", keys: "Ctrl+D", notInText: true, disabled: !engineOn() || !engineUi.hasPart(), run: () => engineUi.duplicatePart() },
      { label: "消す", keys: "Delete", alt: ["Backspace"], notInText: true, disabled: !engineOn() || !engineUi.hasPart(), run: () => engineUi.removePart() },
      { label: "上へ動かす", keys: "Alt+ArrowUp", disabled: !engineOn() || !engineUi.hasPart(), run: () => engineUi.movePart(-1) },
      { label: "下へ動かす", keys: "Alt+ArrowDown", disabled: !engineOn() || !engineUi.hasPart(), run: () => engineUi.movePart(1) },
      { label: "前の部品を選ぶ", keys: "ArrowUp", notInText: true, disabled: !engineOn(), run: () => engineUi.selectNext(-1) },
      { label: "次の部品を選ぶ", keys: "ArrowDown", notInText: true, disabled: !engineOn(), run: () => engineUi.selectNext(1) },
    ]; } },
    { label: "表示", items: () => [
      { title: "場面" },
      ...TABS.map(([k, n]) => ({ label: n, keys: { engine: "Alt+E", preview: "Alt+P", code: "Alt+C", rule: "Alt+R", history: "Alt+L" }[k], checked: tab === k, run: () => setTab(k) })),
      { sep: true },
      { title: "パネル" },
      { label: "ファイル", keys: "Alt+1", checked: prefs.left, run: () => togglePanel("left") },
      { label: "ゲームの設定", keys: "Alt+2", checked: rightShown(), run: () => togglePanel("right") },
      { label: "ログ", keys: "Alt+3", checked: prefs.logs, run: () => togglePanel("logs") },
      { sep: true },
      ...themeItems(),
    ] },
    { label: "プロジェクト", items: [
      { label: "ゲームの設定", run: () => { if (!rightShown()) togglePanel("right"); $("#g-name")?.focus(); } },
      { label: "遊び方ページを別の窓で見る", run: () => window.open(`/games/${id}/rule.html`, "_blank", "noopener") },
      { sep: true },
      { label: "遊び方ページをブロックで書く", run: () => setTab("rule") },
      { label: "エンジン（画面・値・ルール）", disabled: !project.engine, run: () => setTab("engine") },
    ] },
    { label: "再生", items: () => [
      { label: "はじめから試す", keys: "Ctrl+Enter", run: () => start() },
      { label: "ゲームだけ読み込み直す", keys: "Ctrl+Shift+Enter", disabled: !run, run: reloadGames },
      { label: "止める", disabled: !run, run: stop },
      { sep: true },
      { label: "保存したら自動ではじめから", checked: prefs.auto, run: () => { prefs.auto = !prefs.auto; savePrefs(); drawStageBar(); } },
      { sep: true },
      { title: "人数" },
      ...[1, 2, 3, 4, 5, 6, 8].map((n) => ({ label: `${n}人`, checked: prefs.seats === n, run: () => setSeats(n) })),
      { sep: true },
      { label: "ゲームが端末に残したデータを消す", run: clearGameStorage },
      { label: "同じ Wi-Fi のスマホで試す（QR）", checked: lan.on, run: () => { setTab("preview"); lan.open = true; if (!run) start(); else drawStageBar(); } },
    ] },
    { label: "投稿", items: [
      { label: "提出前チェック", run: () => { if (!rightShown()) togglePanel("right"); $("#checks")?.scrollIntoView({ block: "nearest" }); } },
      { sep: true },
      { label: "リリースを作る", run: () => setTab("history") },
      { label: "投稿する", run: () => setTab("history") },
      { label: "投稿の様子・審査", run: () => go("/depot") },
    ] },
    helpMenu(),
  ]);
  function togglePanel(k) { if (k === "right" && narrow()) narrowRight = !narrowRight; else { prefs[k] = !prefs[k]; savePrefs(); } applyPanels(); }
  async function reveal() { const r = await api("POST", `/projects/${id}/reveal`); if (!r.ok) toast("フォルダを開けませんでした", true); }
  function clearGameStorage() {
    let n = 0;
    try { for (const st of [localStorage, sessionStorage]) for (let i = st.length - 1; i >= 0; i--) { const k = st.key(i); if (k && k.startsWith(`hubgs:${id}:`)) { st.removeItem(k); n++; } } } catch {}
    toast(n ? "ゲームが残したデータを消しました" : "消すデータはありませんでした");
    if (run) start();
  }

  // --- ファイルの一覧 ---
  const dirOpen = new Map(); // フォルダを開いているか（中身が多いフォルダは、はじめは閉じておく）
  const TEXT_FILE = /\.(html|js|css|json|txt|md|svg)$/i;
  let selPath = null, naming = null; // naming = { mode: "file" | "dir" | "rename", parent, from }
  const parentOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  left.addEventListener("click", (e) => { if ((e.target === left || e.target === treeEl || e.target === treeFoot) && selPath) { selPath = null; drawTree(); } }); // 何もない所を押すと、選ぶのをやめる（いちばん上の階に作りたいとき）
  function beginCreate(dir) { // 選んでいるフォルダ（ファイルを選んでいたら、その入っているフォルダ）の中に作る
    if (!prefs.left) togglePanel("left");
    const selEntry = project.files.find((f) => f.path === selPath);
    const parent = selEntry ? (selEntry.dir ? selEntry.path : parentOf(selEntry.path)) : "";
    if (parent) { let acc = ""; for (const seg of parent.split("/")) { acc = acc ? acc + "/" + seg : seg; dirOpen.set(acc, true); } }
    naming = { mode: dir ? "dir" : "file", parent }; drawTree();
  }
  async function finishNaming(value) {
    const n = naming; naming = null;
    const name = String(value || "").trim();
    if (!n || !name) return drawTree();
    if (n.mode === "rename") {
      const to = (parentOf(n.from) ? parentOf(n.from) + "/" : "") + name;
      if (to === n.from) return drawTree();
      const r = await api("POST", `/projects/${id}/files/rename`, { from: n.from, to });
      if (!r.ok) { toast(r.error || "名前を変えられませんでした", true); return drawTree(); }
      codeUi?.renamed(n.from, r.path); selPath = r.path;
    } else {
      const p = (n.parent ? n.parent + "/" : "") + name;
      const r = await api("POST", `/projects/${id}/files`, { path: p, dir: n.mode === "dir", content: "" });
      if (!r.ok) { toast(r.error || "作れませんでした", true); return drawTree(); }
      selPath = r.path; if (n.mode === "dir") dirOpen.set(r.path, true);
      await refreshChecks([r.path]);
      if (n.mode === "file" && TEXT_FILE.test(r.path)) openFile(r.path);
      return;
    }
    refreshChecks();
  }
  async function removeEntry(p) {
    const r = await api("DELETE", `/projects/${id}/files`, { path: p });
    if (!r.ok) return toast(r.error || "消せませんでした", true);
    codeUi?.removed(p); if (selPath === p) selPath = null;
    toast("消しました（消す前の状態は、バックアップに残っています）"); refreshChecks();
  }
  function nameInput(depth, initial, placeholder) {
    const n = naming, start = n.value ?? initial; // 一覧を描き直しても、打ちかけの名前は残す
    const input = h("input", { class: "input tree-input", value: start, placeholder, spellcheck: "false", "aria-label": "名前" });
    let done = false; const finish = (v) => { if (done || naming !== n) return; done = true; finishNaming(v); };
    input.addEventListener("input", () => { n.value = input.value; });
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" && !e.isComposing) finish(input.value); else if (e.key === "Escape") finish(""); });
    input.addEventListener("blur", () => setTimeout(() => { if (input.isConnected) finish(input.value); }, 0)); // 描き直しで消えただけなら、何もしない
    requestAnimationFrame(() => { if (!input.isConnected) return; input.focus(); if (n.value == null) { const dot = initial.lastIndexOf("."); input.setSelectionRange(0, dot > 0 ? dot : initial.length); } });
    return h("li", { class: "naming", style: `--d:${depth}` }, icon(n.mode === "dir" ? "folder" : "file"), input);
  }
  function drawTree(fresh = []) {
    treeEl.textContent = "";
    const countIn = (dir) => project.files.filter((f) => !f.dir && f.path.startsWith(dir + "/")).length;
    const isOpen = (dir) => { if (!dirOpen.has(dir)) dirOpen.set(dir, countIn(dir) <= 12); return dirOpen.get(dir); };
    const creating = naming && naming.mode !== "rename" ? naming : null;
    const tools = (f) => h("span", { class: "tree-tools" },
      h("button", { class: "seat-btn light", type: "button", title: "名前を変える", "aria-label": `${f.path} の名前を変える`, onclick: (e) => { e.stopPropagation(); naming = { mode: "rename", from: f.path }; drawTree(); } }, icon("pencil")),
      (() => { const b = h("button", { class: "seat-btn light", type: "button", title: "消す", "aria-label": `${f.path} を消す` }, icon("trash")); let armed = false; b.onclick = (e) => { e.stopPropagation(); if (!armed) { armed = true; b.classList.add("armed"); b.title = "もう一度押すと消します"; setTimeout(() => { armed = false; b.classList.remove("armed"); b.title = "消す"; }, 3000); return; } removeEntry(f.path); }; return b; })());
    if (creating && creating.parent === "") treeEl.append(nameInput(0, "", creating.mode === "dir" ? "フォルダの名前" : "例: main.js"));
    for (const f of project.files) {
      const parts = f.path.split("/"), depth = parts.length - 1, name = parts.at(-1);
      let hiddenBy = false; for (let i = 1; i < parts.length; i++) if (!isOpen(parts.slice(0, i).join("/"))) { hiddenBy = true; break; }
      if (hiddenBy) continue;
      if (naming && naming.mode === "rename" && naming.from === f.path) { treeEl.append(nameInput(depth, name, "新しい名前")); continue; }
      const on = selPath === f.path ? " on" : "";
      if (f.dir) {
        const open = isOpen(f.path), n = countIn(f.path);
        const arrow = icon("chevron"); arrow.style.transform = open ? "rotate(90deg)" : "";
        treeEl.append(h("li", { class: "dir" + on, style: `--d:${depth}`, title: f.path }, h("button", { class: "tree-dir", type: "button", "aria-expanded": String(open), onclick: () => { dirOpen.set(f.path, selPath === f.path ? !open : true); selPath = f.path; drawTree(); } }, arrow, h("span", {}, name)), h("small", {}, `${n}個`), tools(f)));
        if (creating && creating.parent === f.path && open) treeEl.append(nameInput(depth + 1, "", creating.mode === "dir" ? "フォルダの名前" : "例: main.js"));
      } else {
        const canOpen = TEXT_FILE.test(f.path) && !/\.yein\.json$/.test(f.path);
        const fixed = f.path === "game.json" || /\.yein\.json$/.test(f.path) || (project.engine && ["index.html", "engine.js", "engine.css"].includes(f.path));
        treeEl.append(h("li", { class: (fresh.includes(f.path) ? "fresh" : "") + on, style: `--d:${depth}`, title: f.path }, icon("file"), h("button", { class: "tree-file", type: "button", onclick: () => { selPath = f.path; if (canOpen) openFile(f.path); else drawTree(); } }, name), h("small", {}, fmtSize(f.size)), fixed ? null : tools(f)));
      }
    }
    const n = project.files.filter((f) => !f.dir).length;
    treeFoot.textContent = `${n}個・合計 ${fmtSize(project.bytes)}（上限 ${Math.round((project.limitBytes || 104857600) / 1048576)}MB）`;
    requestAnimationFrame(() => treeEl.querySelectorAll(".fresh").forEach((el) => setTimeout(() => el.classList.remove("fresh"), 600)));
  }

  // --- ゲームの設定（game.json を手で書かなくてよいように）---
  let saveTimer = null, saving = false, dirty = false;
  function drawInspector() {
    const g = { ...project, authorName: project.author.name, authorId: project.author.id, tags: [...project.tags] };
    const queue = () => { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(save, 500); };
    flushSettings = async () => { if (dirty) { clearTimeout(saveTimer); await save(); } };
    async function save() {
      if (saving) return queue();
      saving = true; dirty = false;
      const r = await api("PUT", `/projects/${id}/game`, { name: g.name, description: g.description, icon: g.icon, minPlayers: g.minPlayers, maxPlayers: g.maxPlayers, minutes: g.minutes, tags: g.tags, author: { name: g.authorName, id: g.authorId } });
      saving = false;
      if (gone) return;
      if (!r.ok) { nameErr.textContent = r.error || "保存できませんでした"; nameErr.hidden = false; return; }
      nameErr.hidden = true;
      savedEl.classList.add("on"); setTimeout(() => savedEl.classList.remove("on"), 1400);
      Object.assign(project, { name: g.name.trim() || project.name, description: g.description, icon: g.icon, minPlayers: g.minPlayers, maxPlayers: g.maxPlayers, minutes: g.minutes, tags: g.tags, author: { name: g.authorName, id: g.authorId } });
      drawBar(); drawStageBar(); refreshChecks();
    }
    const nameErr = h("p", { class: "err", role: "alert", hidden: true });
    const iconBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "アイコンを選ぶ", "aria-haspopup": "dialog" }, g.icon);
    iconBtn.onclick = () => {
      if (pop) return closePop();
      const input = h("input", { class: "input", style: "width:72px;text-align:center;font-size:18px", maxlength: "8", "aria-label": "ほかの絵文字", placeholder: "🙂" });
      input.oninput = () => { const v = [...input.value.trim()].slice(0, 4).join(""); if (v) { g.icon = v; iconBtn.textContent = v; queue(); } };
      openPop(iconBtn, [emojiGrid(g.icon, (e) => { g.icon = e; iconBtn.textContent = e; queue(); closePop(); iconBtn.focus(); }), h("div", { class: "row" }, h("span", { class: "hint", style: "font-size:12px;color:var(--ink-2)" }, "ほかの絵文字"), input)]);
    };
    const lo = stepper(g.minPlayers, 1, 16, (v) => { g.minPlayers = v; if (g.maxPlayers < v) { g.maxPlayers = v; hi.set(v); } queue(); }, "少ないほうの人数");
    const hi = stepper(g.maxPlayers, 1, 16, (v) => { g.maxPlayers = v; if (g.minPlayers > v) { g.minPlayers = v; lo.set(v); } queue(); }, "多いほうの人数");
    const mins = stepper(g.minutes, 1, 180, (v) => { g.minutes = v; queue(); }, "遊ぶ時間（分）");
    const tagBox = h("div", { class: "group", style: "gap:8px" });
    const drawTags = () => {
      tagBox.textContent = "";
      for (const [title, list] of TAG_GROUPS) tagBox.append(h("div", { class: "field" }, h("span", { class: "hint" }, title), h("div", { class: "tags" }, list.map((t) => { const on = g.tags.includes(t); return h("button", { class: "tag", type: "button", "aria-pressed": String(on), disabled: !on && g.tags.length >= 3, onclick: () => { g.tags = on ? g.tags.filter((x) => x !== t) : [...g.tags, t]; drawTags(); queue(); } }, t); }))));
      const extra = g.tags.filter((t) => !TAG_GROUPS.some(([, l]) => l.includes(t)));
      if (extra.length) tagBox.append(h("div", { class: "field" }, h("span", { class: "hint" }, "そのほか（game.json に書いてあるもの）"), h("div", { class: "tags" }, extra.map((t) => h("button", { class: "tag", type: "button", "aria-pressed": "true", onclick: () => { g.tags = g.tags.filter((x) => x !== t); drawTags(); queue(); } }, t)))));
    };
    drawTags();
    inspector.textContent = "";
    inspector.append(
      h("div", { class: "group" },
        h("div", { class: "icon-field" }, iconBtn, h("div", { class: "field" }, h("label", { for: "g-name" }, "名前"), h("input", { id: "g-name", class: "input", maxlength: "60", autocomplete: "off", value: g.name, oninput: (e) => { g.name = e.target.value; if (g.name.trim()) queue(); else { nameErr.textContent = "名前を入れてください"; nameErr.hidden = false; } } }))),
        nameErr,
        h("div", { class: "field" }, h("label", { for: "g-desc" }, "ひとこと"), h("textarea", { id: "g-desc", class: "input", rows: "3", maxlength: "200", oninput: (e) => { g.description = e.target.value; queue(); } }, g.description))),
      h("div", { class: "group" },
        h("div", { class: "field" }, h("span", { class: "label" }, "人数"), h("div", { class: "row", style: "gap:6px" }, lo, h("span", {}, "〜"), hi, h("span", {}, "人"))),
        h("div", { class: "field" }, h("span", { class: "label" }, "1回の時間"), h("div", { class: "row", style: "gap:6px" }, h("span", {}, "約"), mins, h("span", {}, "分")))),
      h("div", { class: "group" }, h("h3", {}, "タグ（3つまで）"), tagBox),
      h("div", { class: "group" }, h("h3", {}, "作者"),
        h("div", { class: "two" },
          h("div", { class: "field" }, h("label", { for: "g-an" }, "名前"), h("input", { id: "g-an", class: "input", maxlength: "40", autocomplete: "off", value: g.authorName, oninput: (e) => { g.authorName = e.target.value; queue(); } })),
          h("div", { class: "field" }, h("label", { for: "g-ai" }, "yein の ID"), h("input", { id: "g-ai", class: "input mono", maxlength: "40", autocomplete: "off", spellcheck: "false", value: g.authorId, oninput: (e) => { g.authorId = e.target.value.replace(/^@/, ""); queue(); } })))),
      h("div", { class: "group", id: "checks" }, h("h3", {}, "提出前チェック"), checksEl),
      h("div", { class: "group" }, h("h3", {}, "このプロジェクト"), h("div", { class: "kv" }, h("span", {}, "ID"), h("code", {}, project.id), h("span", {}, "場所"), h("code", {}, project.dir))));
  }
  const checksEl = h("ul", { class: "checks" });
  function drawChecks() {
    checksEl.textContent = "";
    if (!project.problems.length) { checksEl.append(h("li", { class: "fine" }, icon("check"), h("span", {}, "気になる所は見つかりませんでした"))); return; }
    for (const p of project.problems) checksEl.append(h("li", { class: p.level }, icon(p.level === "error" ? "error" : "warn"), h("span", {}, p.text)));
  }
  async function refreshChecks(fresh = []) {
    const r = await api("GET", "/projects/" + id);
    if (gone || !r.ok) return;
    const keep = dirty || saving;
    project = keep ? { ...r.project, name: project.name, description: project.description, icon: project.icon, minPlayers: project.minPlayers, maxPlayers: project.maxPlayers, minutes: project.minutes, tags: project.tags, author: project.author } : r.project;
    drawTree(fresh); drawChecks(); drawBar(); drawStageBar();
    if (tab === "history") histUi?.refresh();
    if (!keep && fresh.includes("game.json") && !inspector.contains(document.activeElement)) drawInspector(); // 外のエディタで game.json を直したとき
  }

  // --- プレビュー ---
  const token = () => { const a = new Uint8Array(9); crypto.getRandomValues(a); return [...a].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 14); };
  function drawStageBar() {
    stageBar.textContent = "";
    const seats = stepper(prefs.seats, 1, 8, setSeats, "試す人数");
    const sw = h("label", { class: "switch" }, h("input", { type: "checkbox", checked: prefs.auto, onchange: (e) => { prefs.auto = e.target.checked; savePrefs(); } }), h("i", {}), h("span", { class: "label" }, "保存したら自動で"));
    const out = prefs.seats < project.minPlayers || prefs.seats > project.maxPlayers;
    stageBar.append(...[
      h("button", { class: "btn on-stage primary", type: "button", onclick: () => start() }, icon(run ? "restart" : "play"), run ? "はじめから" : "試す"),
      run ? h("button", { class: "btn on-stage icon", type: "button", title: "止める", "aria-label": "止める", onclick: stop }, icon("stop")) : null,
      h("span", { class: "label" }, "人数"), seats,
      out ? h("span", { class: "note" }, icon("warn"), `このゲームは ${playersText(project)}。本番では ${prefs.seats}人だと始められません`) : null,
      h("span", { class: "sp" }),
      h("button", { class: "btn on-stage" + (lan.on ? " primary" : ""), type: "button", "aria-expanded": String(lan.open), onclick: () => { lan.open = !lan.open; drawStageBar(); } }, icon("users"), lan.on ? `スマホ ${lan.phones}台` : "スマホで試す"),
      sw].filter(Boolean));
    if (lan.open) stageBar.append(lanPanel());
  }
  // --- スマホで試す ---
  function lanPanel() {
    const box = h("div", { class: "lan-box" });
    if (!lan.on) {
      box.append(h("div", { class: "lan-text" }, h("b", {}, "同じ Wi-Fi のスマホで試す"),
        h("p", {}, "スマホのカメラで QR を読むと、スマホがプレビューの席に入ります。開いているあいだだけ、家のネットワークの中から、このプロジェクトのゲームに入れるようになります。"),
        lan.error ? h("p", { class: "lan-err" }, lan.error) : null,
        h("div", { class: "row" }, h("button", { class: "btn on-stage primary", type: "button", onclick: lanStart }, "入口を開く"))));
      return box;
    }
    const qr = h("div", { class: "lan-qr", role: "img", "aria-label": "スマホで読む QR" });
    drawQr(qr, lan.urls[0]);
    box.append(qr, h("div", { class: "lan-text" }, h("b", {}, "スマホのカメラで読み取ってください"),
      h("p", {}, `パソコンの ${prefs.seats}席に、スマホ ${lan.phones}台が加わります。スマホが全員入ると、ゲームが始まります。`),
      h("code", { class: "lan-url" }, lan.urls[0]),
      lan.urls.length > 1 ? h("p", { class: "lan-sub" }, "つながらないときは: " + lan.urls.slice(1).join(" ／ ")) : null,
      h("p", { class: "lan-sub" }, "つながらないときは、Windows の「ファイアウォール」の画面で Node.js を「許可」にしてください。"),
      h("div", { class: "row" }, h("span", { class: "label" }, "スマホの数"), stepper(lan.phones, 1, Math.max(1, Math.min(4, 8 - prefs.seats)), (n) => { lan.phones = n; start(); }, "スマホの数"),
        h("button", { class: "btn on-stage", type: "button", onclick: lanStop }, "入口を閉じる"))));
    return box;
  }
  async function lanStart() {
    const r = await api("POST", "/lan/start");
    if (!r.ok || !r.on) { lan.error = r.error || "入口を開けませんでした"; drawStageBar(); return; }
    lan.on = true; lan.urls = r.urls; lan.error = "";
    if (prefs.seats + lan.phones > 8) { prefs.seats = 8 - lan.phones; savePrefs(); }
    start(`パソコン ${prefs.seats}席 + スマホ ${lan.phones}台で、はじめから試します`);
  }
  async function lanStop() { await api("POST", "/lan/stop"); lan.on = false; lan.urls = []; lan.open = false; if (run) start(); else drawStageBar(); }
  let qrLib = null;
  function drawQr(el, text) {
    qrLib ??= new Promise((resolve) => { const sc = document.createElement("script"); sc.src = "/qrcode.min.js"; sc.onload = () => resolve(true); sc.onerror = () => resolve(false); document.head.append(sc); });
    qrLib.then((ok) => { if (!ok || !window.QRCode) { el.textContent = "QR を作れませんでした。下のアドレスを、スマホのブラウザに入れてください。"; return; } el.textContent = ""; new window.QRCode(el, { text, width: 168, height: 168, correctLevel: window.QRCode.CorrectLevel.M }); });
  }
  function setSeats(n) { if (lan.on && n + lan.phones > 8) lan.phones = Math.max(1, 8 - n); if (lan.on && n > 7) n = 7; prefs.seats = n; savePrefs(); if (run) start(); else drawStageBar(); }
  function start(reason = null) {
    run = token(); seatEls = [];
    stage.textContent = "";
    const total = prefs.seats + (lan.on ? lan.phones : 0);
    addLog({ level: "sys", src: "Hub", text: reason || (lan.on ? `パソコン ${prefs.seats}席 + スマホ ${lan.phones}台で、はじめから試します` : `${prefs.seats}人で、はじめから試します`) });
    if (lan.on) api("POST", "/lan/run", { project: id, run, pc: prefs.seats, phones: lan.phones }); // スマホに、新しい部屋を知らせる
    api("POST", `/projects/${id}/backups`, { auto: true }); // 変わっていれば、写しを残す（Hub が間をあけて取る）
    for (let i = 0; i < prefs.seats; i++) {
      const frame = h("iframe", { title: `席${i + 1}`, width: PHONE_W, height: PHONE_H, src: `/play.html?p=${encodeURIComponent(id)}&seat=${i}&seats=${total}&run=${run}` });
      const inner = h("div", { class: "phone-in" }, frame);
      const dot = h("span", { class: "dot off" }), who = h("span", {}, "…"), host = h("span", { class: "chip host", hidden: true }, "ホスト"), yoin = h("span", { class: "yoin" });
      const cut = h("button", { class: "seat-btn", type: "button", "aria-pressed": "false", title: "接続を切る（切れた人が戻れるか試す）", "aria-label": `席${i + 1}の接続を切る` }, icon("unlink"));
      const rel = h("button", { class: "seat-btn", type: "button", title: "この席だけ読み込み直す", "aria-label": `席${i + 1}を読み込み直す` }, icon("refresh"));
      const seat = { i, frame, inner, dot, who, host, yoin, cut, off: false };
      cut.onclick = () => { seat.off = !seat.off; cut.setAttribute("aria-pressed", String(seat.off)); cut.title = seat.off ? "つなぐ（同じ人として戻る）" : "接続を切る（切れた人が戻れるか試す）"; cut.replaceChildren(icon(seat.off ? "link" : "unlink")); frame.contentWindow?.postMessage({ yeinHubCmd: true, cmd: seat.off ? "disconnect" : "connect" }, location.origin); };
      rel.onclick = () => frame.contentWindow?.postMessage({ yeinHubCmd: true, cmd: "reloadGame" }, location.origin);
      seat.el = h("div", { class: "seat" }, h("div", { class: "seat-head" }, h("span", { class: "who" }, dot, who, host), yoin, cut, rel), h("div", { class: "phone" }, inner));
      seatEls.push(seat); stage.append(seat.el);
    }
    drawStageBar(); fit();
  }
  function stop() {
    run = null; seatEls = [];
    stage.textContent = "";
    stage.append(h("div", { class: "stage-empty" }, h("b", {}, "プレビューは止まっています"), h("p", {}, "「試す」を押すと、人数ぶんの画面が並びます。1番目がホストです。ファイルを保存すると、自動ではじめからやり直します。"), h("button", { class: "btn on-stage primary", type: "button", onclick: () => start() }, icon("play"), "試す")));
    drawStageBar();
  }
  function reloadGames() { for (const s of seatEls) s.frame.contentWindow?.postMessage({ yeinHubCmd: true, cmd: "reloadGame" }, location.origin); addLog({ level: "sys", src: "Hub", text: "ゲームだけ読み込み直しました（部屋と state はそのまま）" }); }
  // 人数ぶんのスマホが台に収まる大きさを決める
  function fit() {
    if (!seatEls.length) return;
    const W = stage.clientWidth - 40, H = stage.clientHeight - 40, n = seatEls.length, gap = 18, chrome = 14, head = 33;
    let best = 0.2;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const s = Math.min((W - gap * (cols - 1)) / cols - chrome, ((H - gap * (rows - 1)) / rows - chrome - head) * (PHONE_W / PHONE_H)) / PHONE_W;
      if (s > best) best = s;
    }
    const s = Math.max(0.3, Math.min(1, best));
    for (const seat of seatEls) {
      seat.frame.style.transform = `scale(${s})`;
      seat.inner.style.width = Math.round(PHONE_W * s) + "px"; seat.inner.style.height = Math.round(PHONE_H * s) + "px";
      seat.el.style.width = Math.round(PHONE_W * s) + chrome + "px";
      seat.yoin.hidden = PHONE_W * s < 200;
    }
  }
  const ro = new ResizeObserver(fit); ro.observe(stage);

  // --- ログ ---
  function drawLogsHead() {
    logsEl.textContent = "";
    const seg = h("span", { class: "seg", role: "group", "aria-label": "ログのしぼりこみ" }, [["all", "すべて"], ["bad", "エラーと注意"]].map(([k, label]) => h("button", { type: "button", "aria-pressed": String(logFilter === k), onclick: () => { logFilter = k; drawLogsHead(); drawLogs(); } }, label)));
    logsEl.append(h("div", { class: "logs-head" }, h("h2", {}, "ログ"), logCount, h("span", { class: "sp" }), seg,
      h("button", { class: "seat-btn", type: "button", title: "ログを消す", "aria-label": "ログを消す", onclick: () => { logs = []; errors = 0; drawLogs(); } }, icon("trash")),
      h("button", { class: "seat-btn", type: "button", title: prefs.logs ? "ログをたたむ" : "ログをひらく", "aria-label": prefs.logs ? "ログをたたむ" : "ログをひらく", "aria-expanded": String(prefs.logs), onclick: () => { togglePanel("logs"); drawLogsHead(); } }, (() => { const c = icon("chevron"); c.style.transform = prefs.logs ? "rotate(90deg)" : "rotate(-90deg)"; return c; })())), logList);
  }
  const logRow = (l) => h("li", { class: l.level }, h("time", {}, l.time), h("span", { class: "src" }, l.src), h("span", { class: "txt" }, l.text));
  function drawLogs() {
    logList.textContent = "";
    const shown = logs.filter((l) => logFilter === "all" || l.level === "error" || l.level === "warn");
    if (!shown.length) logList.append(h("li", { class: "log-none", style: "display:block" }, logFilter === "all" ? "ここに、ゲームの console と、エラー・通信の知らせが出ます" : "エラーと注意はありません"));
    else logList.append(...shown.map(logRow));
    logList.scrollTop = logList.scrollHeight;
    logCount.textContent = errors ? `エラー ${errors}件` : ""; logCount.classList.toggle("bad", errors > 0);
  }
  function addLog({ level = "log", src = "", text = "" }) {
    const d = new Date();
    const l = { level, src, text: String(text).slice(0, 2000), time: [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":") };
    logs.push(l); if (logs.length > 500) logs.shift();
    if (level === "error") errors++;
    const stick = logList.scrollTop + logList.clientHeight >= logList.scrollHeight - 30;
    if (logs.length === 1 || logList.querySelector(".log-none")) drawLogs();
    else if (logFilter === "all" || level === "error" || level === "warn") { logList.append(logRow(l)); if (logList.children.length > 500) logList.firstChild.remove(); if (stick) logList.scrollTop = logList.scrollHeight; }
    logCount.textContent = errors ? `エラー ${errors}件` : ""; logCount.classList.toggle("bad", errors > 0);
  }
  // 席（スマホの中のページ）からの知らせ
  function onSeatMessage(e) {
    if (e.origin !== location.origin || !e.data || !e.data.yeinHubSeat || e.data.run !== run) return;
    const seat = seatEls[e.data.seat];
    if (!seat || e.source !== seat.frame.contentWindow) return;
    const m = e.data;
    if (m.type === "status") {
      seat.dot.classList.toggle("off", !m.online); seat.who.textContent = `${m.avatar} ${m.name}`; seat.host.hidden = !m.isHost;
      seat.yoin.textContent = m.yoin == null ? "" : `${Number(m.yoin).toLocaleString("ja-JP")} yoin`;
    } else if (m.type === "log") addLog({ level: m.level, src: seat.who.textContent.replace(/^\S+\s/, "") || `席${m.seat + 1}`, text: m.text });
  }
  window.addEventListener("message", onSeatMessage);

  // --- 保存を見張る ---
  const es = new EventSource(`/api/projects/${id}/events`);
  es.addEventListener("change", (e) => {
    let files = []; try { files = JSON.parse(e.data).files || []; } catch {}
    refreshChecks(files); codeUi?.changed(files);
    const real = files.filter((f) => f !== "game.json" && f !== "rule.html" && !/\.yein\.json$/.test(f) && !f.startsWith("rule-img/") && f !== "rule-img"); // 設定と遊び方ページだけの変更では、やり直さない
    if (prefs.auto && run && real.length) {
      const why = `${real.slice(0, 3).join("、")}${real.length > 3 ? ` ほか${real.length - 3}個` : ""} が保存されたので、はじめから試します`;
      if (tab === "preview") start(why); else stale = why; // ほかの場面を見ているあいだは、プレビューに戻ったときにやり直す
    }
  });
  es.addEventListener("log", (e) => { try { const m = JSON.parse(e.data); if (m.run === run) addLog({ level: m.kind === "error" ? "error" : "sys", src: m.seat == null ? "部屋" : seatEls[m.seat]?.who.textContent.replace(/^\S+\s/, "") || "部屋", text: m.text }); } catch {} });
  const onResize = () => applyPanels();
  window.addEventListener("resize", onResize);

  leave = () => { gone = true; if (lan.on) api("POST", "/lan/stop"); ruleUi?.destroy(); engineUi?.destroy(); codeUi?.destroy(); es.close(); ro.disconnect(); clearTimeout(saveTimer); window.removeEventListener("message", onSeatMessage); window.removeEventListener("resize", onResize); };
  drawBar(); drawTree(); drawChecks(); drawInspector(); drawLogsHead(); drawLogs(); applyPanels(); setTab(project.engine ? "engine" : "preview");
  start();
}

// ---------- AI とつなぐ（MCP）----------
async function mcpView(main) {
  document.title = "AI とつなぐ - yein Hub";
  setMenus([{ label: "ファイル", items: [{ label: "プロジェクトの一覧へ戻る", run: () => go("/") }] }, { label: "表示", items: themeItems }, helpMenu()]);
  const cfg = JSON.stringify({ mcpServers: { "yein-hub": { command: hub.node || "node", args: [hub.mcp || "hub/mcp.mjs", "--home", hub.home] } } }, null, 2);
  const q = (x) => (/[\s"]/.test(x) ? `"${x}"` : x);
  const cli = `claude mcp add yein-hub -- ${q(hub.node || "node")} ${q(hub.mcp || "hub/mcp.mjs")} --home ${q(hub.home)}`;
  const copy = (text) => h("button", { class: "btn", type: "button", onclick: async () => { try { await navigator.clipboard.writeText(text); toast("コピーしました"); } catch { toast("コピーできませんでした。手で選んでコピーしてください", true); } } }, "コピー");
  main.append(h("div", { class: "page" }, h("div", { class: "doc", style: "max-width:760px;margin:0 auto;padding:36px 28px 64px" },
    h("section", { class: "doc-sec" }, h("h1", { style: "font-size:22px" }, "AI とつなぐ（MCP）"),
      h("p", { class: "doc-lead" }, "Claude などの AI に、Hub を道具として使わせることができます。AI はプロジェクトを作る・ファイルを書く・設定を変える・チェックする・リリースを作る、ができます。投稿は AI にはできません（人が押します）。"),
      h("p", { class: "doc-note" }, "AI が書きかえる前に、Hub が自動でバックアップを残します。おかしくなったら「リリース」の場面から戻せます。")),
    h("section", { class: "doc-sec" }, h("h2", {}, "Claude のデスクトップアプリ"),
      h("p", { class: "doc-lead" }, "設定 → 開発者 → 「設定を編集」で開くファイル（claude_desktop_config.json）に、下を書き足して、アプリを開き直します。"),
      h("pre", { class: "code" }, cfg), h("div", { class: "row" }, copy(cfg))),
    h("section", { class: "doc-sec" }, h("h2", {}, "Claude Code"),
      h("p", { class: "doc-lead" }, "黒い窓（ターミナル）で、下を1回だけ動かします。"),
      h("pre", { class: "code" }, cli), h("div", { class: "row" }, copy(cli))),
    h("section", { class: "doc-sec" }, h("h2", {}, "たのみ方の例"),
      h("ul", { class: "plain" }, h("li", {}, "「yein Hub で、ババ抜きのゲームを作って」"), h("li", {}, "「my-quiz の問題を10問に増やして」"), h("li", {}, "「card-battle のチェックで出ている注意を直して」")),
      h("p", { class: "doc-note" }, "作ったものは、Hub の一覧にすぐ出ます。プレビューを開いたままにしておくと、AI が保存するたびに自動でやり直します。")))));
}

// ---------- 起動 ----------
(async () => {
  const r = await api("GET", "/hub");
  if (r.ok) hub = r;
  route();
})();
