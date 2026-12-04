// 遊び方ページ（rule.html）をブロックで書く画面。左で書いて、右にスマホでの見え方が出る。
// 保存は自動。Hub が、ブロックの並びから標準の型の rule.html を作る（lib/rule.mjs）。
import { h, icon, api, toast } from "/kit.js";
import { armButton } from "/history-view.js";

const TYPES = [
  ["heading", "見出し", "ここから新しいまとまりが始まる"], ["text", "文", "ふつうの説明"], ["win", "勝ち負けのかこみ", "どうなったら勝ちか"],
  ["steps", "手順", "番号つきで順番に"], ["point", "ポイントのかこみ", "たとえば・注意 など"], ["tips", "コツ", "箇条書き"],
  ["faq", "よくある質問", "質問と答え"], ["image", "画像", "図や画面の写真"], ["table", "表", "役や点数の一覧"], ["cards", "カードの例", "トランプを並べて見せる"],
];
const NAME = Object.fromEntries(TYPES.map(([k, n]) => [k, n]));
const blank = (t) => ({ heading: { t, text: "" }, text: { t, text: "" }, win: { t, text: "" }, steps: { t, items: [{ title: "", text: "" }] }, point: { t, label: "たとえば", text: "" }, tips: { t, items: [""] }, faq: { t, items: [{ q: "", a: "" }] }, image: { t, src: "", alt: "", caption: "" }, table: { t, head: ["", ""], rows: [["", ""]] }, cards: { t, cards: [], caption: "" } }[t]);

// 今ある rule.html（標準の型）を、ブロックに読みかえる
function importHtml(html, fallback) {
  let doc; try { doc = new DOMParser().parseFromString(html || "", "text/html"); } catch { return fallback; }
  const main = doc.querySelector("main.rule");
  if (!main) return fallback;
  const md = (el) => { const c = el.cloneNode(true); c.querySelectorAll("b, strong").forEach((b) => b.replaceWith(`**${b.textContent}**`)); c.querySelectorAll("br").forEach((b) => b.replaceWith("\n")); return c.textContent.replace(/[ \t]+\n/g, "\n").trim(); };
  const out = { lead: main.querySelector(".hero .lead") ? md(main.querySelector(".hero .lead")) : "", blocks: [] };
  const src = (s) => (/^(?![a-z]+:|\/)[A-Za-z0-9._/-]+\.(png|jpe?g|webp|gif|svg)$/i.test(s || "") ? s : "");
  for (const sec of main.querySelectorAll(":scope > section")) {
    for (const el of sec.children) {
      if (el.matches("h2")) out.blocks.push({ t: "heading", text: el.textContent.trim() });
      else if (el.matches(".win")) out.blocks.push({ t: "win", text: md(el) });
      else if (el.matches("ol.steps, ol")) out.blocks.push({ t: "steps", items: [...el.children].map((li) => ({ title: (li.querySelector(":scope > b") || li).textContent.trim(), text: li.querySelector(":scope > p") ? md(li.querySelector(":scope > p")) : "" })) });
      else if (el.matches(".point")) { const first = el.firstElementChild && el.firstChild === el.firstElementChild && el.firstElementChild.matches("b") ? el.firstElementChild : null; const c = el.cloneNode(true); if (first) c.firstElementChild.remove(); out.blocks.push({ t: "point", label: first ? first.textContent.trim() : "", text: md(c) }); }
      else if (el.matches("ul")) out.blocks.push({ t: "tips", items: [...el.children].map(md) });
      else if (el.matches("dl")) { const items = []; for (const d of el.children) { if (d.matches("dt")) items.push({ q: d.textContent.trim(), a: "" }); else if (d.matches("dd") && items.length) items.at(-1).a = md(d); } out.blocks.push({ t: "faq", items }); }
      else if (el.matches("figure") && el.querySelector("img")) { const cards = [...el.querySelectorAll("img")].map((i) => /^cards\/([A-Za-z0-9-]+)\.svg$/.exec(i.getAttribute("src") || "")?.[1]).filter(Boolean); const cap = el.querySelector("figcaption")?.textContent.trim() || ""; if (cards.length) out.blocks.push({ t: "cards", cards, caption: cap }); else { const i = el.querySelector("img"); out.blocks.push({ t: "image", src: src(i.getAttribute("src")), alt: i.getAttribute("alt") || "", caption: cap }); } }
      else if (el.matches("table, .table-wrap")) { const t = el.matches("table") ? el : el.querySelector("table"); if (!t) continue; const rows = [...t.querySelectorAll("tr")].map((tr) => [...tr.children].map((c) => md(c))); const hasHead = !!t.querySelector("th"); const cols = Math.max(1, ...rows.map((r) => r.length)); const fix = (r) => Array.from({ length: cols }, (_, i) => r?.[i] || ""); out.blocks.push({ t: "table", head: fix(hasHead ? rows[0] : []), rows: rows.slice(hasHead ? 1 : 0).map(fix) }); }
      else if (el.textContent.trim()) out.blocks.push({ t: "text", text: el.matches("h3") ? `**${el.textContent.trim()}**` : md(el) });
    }
  }
  return out.blocks.length ? out : fallback;
}

// 画像を、のせやすい大きさに縮める（横 1280px まで・webp）。GIF はそのまま
async function shrink(file) {
  if (file.type === "image/gif") return file;
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / bmp.width);
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const blob = (type, q) => new Promise((res) => c.toBlob(res, type, q));
  let out = await blob("image/webp", 0.86);
  if (!out || out.type !== "image/webp") out = await blob("image/jpeg", 0.86);
  return out;
}

export function ruleEditor(root, { id, onSaved, importCards }) {
  let doc = null, first = false, hasCards = false, timer = null, saving = false, again = false, focusAt = -1, dead = false;
  const status = h("span", { class: "saved", role: "status" }, "保存しました");
  const editor = h("div", { class: "rule-edit" });
  const frame = h("iframe", { class: "rule-frame", title: "遊び方ページの見え方", sandbox: "" });
  root.append(h("div", { class: "rule-wrap" }, h("div", { class: "rule-col" }, editor), h("div", { class: "rule-side" }, h("div", { class: "rule-side-head" }, h("span", {}, "スマホでの見え方"), status, h("a", { class: "btn quiet", href: `/games/${id}/rule.html`, target: "_blank", rel: "noopener" }, icon("open"), "別の窓")), h("div", { class: "rule-phone" }, frame))));
  const reloadFrame = () => { frame.src = `/games/${id}/rule.html?t=${Date.now()}`; };

  async function load() {
    const r = await api("GET", `/projects/${id}/rule`);
    if (dead) return;
    if (!r.ok) { editor.textContent = ""; editor.append(h("p", { class: "doc-note" }, r.error || "読み込めませんでした")); return; }
    hasCards = r.hasCards; reloadFrame();
    if (r.doc) { doc = r.doc; snap = JSON.stringify(doc); past = []; future = []; return draw(); }
    // まだブロックの下書きが無い
    const imported = importHtml(r.html, r.fallback);
    editor.textContent = "";
    editor.append(h("div", { class: "doc" }, h("section", { class: "doc-sec" },
      h("h2", {}, "遊び方ページをブロックで書く"),
      h("p", { class: "doc-lead" }, r.html ? "いまの rule.html を読み取って、ブロックに直します。ここで書きかえると、Hub が rule.html を作り直します（標準の型になります）。" : "まだ rule.html がありません。ひな形から書き始めます。"),
      h("p", { class: "doc-note" }, "前の rule.html は、始めるときにバックアップに残します。自分で HTML を書いた所（色を変えた・特別な部品を置いた など）は、ブロックに直すと無くなります。"),
      h("div", { class: "row" }, h("button", { class: "btn primary big", type: "button", onclick: () => { doc = imported; first = true; snap = JSON.stringify(doc); draw(); queue(); } }, r.html ? "読み取って始める" : "ひな形から始める")))));
  }

  // ---- 保存（少し待ってまとめて）----
  let past = [], future = [], snap = "", snapTimer = null; // 元に戻す・やり直す用の写し
  const remember = () => { if (!doc) return; const now = JSON.stringify(doc); if (now === snap) return; if (snap) past.push(snap); if (past.length > 100) past.shift(); future = []; snap = now; };
  function queue() { clearTimeout(timer); timer = setTimeout(save, 600); clearTimeout(snapTimer); snapTimer = setTimeout(remember, 350); }
  function travel(from, to) { if (!doc) return false; clearTimeout(snapTimer); remember(); if (!from.length) return false; to.push(snap); snap = from.pop(); doc = JSON.parse(snap); draw(); clearTimeout(timer); timer = setTimeout(save, 300); return true; }
  async function save() {
    if (saving) { again = true; return; }
    saving = true;
    const r = await api("PUT", `/projects/${id}/rule`, { doc, first });
    saving = false;
    if (dead) return;
    if (!r.ok) { toast(r.error || "保存できませんでした", true); return; }
    first = false;
    status.classList.add("on"); setTimeout(() => status.classList.remove("on"), 1400);
    reloadFrame(); onSaved?.();
    if (again) { again = false; queue(); }
  }

  // ---- 画像を入れる ----
  async function upload(file) {
    if (!file || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { toast("画像（png・jpg・webp・gif）を選んでください", true); return null; }
    let blob; try { blob = await shrink(file); } catch { toast("画像を読めませんでした", true); return null; }
    if (!blob || blob.size > 3 * 1024 * 1024) { toast("画像が大きすぎます（3MB まで）", true); return null; }
    try {
      const res = await fetch(`/api/projects/${id}/images`, { method: "POST", headers: { "Content-Type": blob.type, "X-Yein-Hub": "1", "X-File-Name": encodeURIComponent(file.name || "image") }, body: blob });
      const j = await res.json();
      if (!j.ok) { toast(j.error || "画像を入れられませんでした", true); return null; }
      return j.src;
    } catch { toast("Hub につながりません", true); return null; }
  }
  async function addImages(files, at = null) {
    for (const f of files) { const src = await upload(f); if (!src) continue; const b = { t: "image", src, alt: "", caption: "" }; if (at != null && doc.blocks[at]?.t === "image" && !doc.blocks[at].src) doc.blocks[at] = b; else doc.blocks.splice(at == null ? doc.blocks.length : at + 1, 0, b); }
    draw(); queue();
  }

  // ---- 描く ----
  const field = (labelText, el) => h("label", { class: "field" }, h("span", { class: "label" }, labelText), el);
  const input = (value, set, attrs = {}) => h("input", { class: "input", value, oninput: (e) => { set(e.target.value); queue(); }, ...attrs });
  const area = (value, set, attrs = {}) => { const t = h("textarea", { class: "input", rows: "2", oninput: (e) => { set(e.target.value); grow(t); queue(); }, ...attrs }, value); requestAnimationFrame(() => grow(t)); return t; };
  const grow = (t) => { t.style.height = "auto"; t.style.height = Math.max(58, t.scrollHeight + 2) + "px"; };
  const mini = (name, label, run, disabled = false) => h("button", { class: "seat-btn light", type: "button", title: label, "aria-label": label, disabled, onclick: run }, icon(name));
  function rows(list, make, render, addLabel) {
    const box = h("div", { class: "rows" });
    list.forEach((item, i) => box.append(h("div", { class: "rows-item" }, h("div", { class: "rows-fields" }, render(item, i)), mini("trash", "この行を消す", () => { list.splice(i, 1); if (!list.length) list.push(make()); draw(); queue(); }))));
    box.append(h("button", { class: "btn quiet", type: "button", onclick: () => { list.push(make()); draw(); queue(); } }, icon("plus"), addLabel));
    return box;
  }
  function body(b, i) {
    switch (b.t) {
      case "heading": return input(b.text, (v) => { b.text = v; }, { maxlength: "60", placeholder: "例: 遊び方", "aria-label": "見出し", style: "font-weight:700;font-size:15px" });
      case "text": return area(b.text, (v) => { b.text = v; }, { maxlength: "2000", placeholder: "説明を書きます。1行あけると段落が分かれます", "aria-label": "文" });
      case "win": return area(b.text, (v) => { b.text = v; }, { maxlength: "2000", placeholder: "例: **先に手札がなくなった人の勝ち**です。", "aria-label": "勝ち負け" });
      case "point": return [field("ラベル", input(b.label, (v) => { b.label = v; }, { maxlength: "20", placeholder: "たとえば" })), field("中身", area(b.text, (v) => { b.text = v; }, { maxlength: "1000" }))];
      case "steps": return rows(b.items, () => ({ title: "", text: "" }), (x, k) => [input(x.title, (v) => { x.title = v; }, { maxlength: "80", placeholder: `${k + 1}. すること`, "aria-label": `手順${k + 1}の見出し`, style: "font-weight:700" }), area(x.text, (v) => { x.text = v; }, { maxlength: "600", placeholder: "くわしい説明", "aria-label": `手順${k + 1}の説明` })], "手順を足す");
      case "tips": return rows(b.items, () => "", (x, k) => area(x, (v) => { b.items[k] = v; }, { maxlength: "400", placeholder: "コツをひとつ", "aria-label": `コツ${k + 1}` }), "コツを足す");
      case "faq": return rows(b.items, () => ({ q: "", a: "" }), (x, k) => [input(x.q, (v) => { x.q = v; }, { maxlength: "200", placeholder: "質問", "aria-label": `質問${k + 1}`, style: "font-weight:700" }), area(x.a, (v) => { x.a = v; }, { maxlength: "800", placeholder: "答え", "aria-label": `答え${k + 1}` })], "質問を足す");
      case "image": {
        const pick = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif", hidden: true, onchange: (e) => { if (e.target.files[0]) addImages([e.target.files[0]], i); } });
        const drop = h("button", { class: "drop" + (b.src ? " has" : ""), type: "button", onclick: () => pick.click() }, b.src ? h("img", { src: `/games/${id}/${b.src}`, alt: "" }) : h("span", {}, "ここを押して画像を選ぶ", h("br"), h("small", {}, "ドラッグして入れる・貼り付け（Ctrl+V）もできます")));
        return [drop, pick, b.src ? h("p", { class: "doc-note" }, h("code", {}, b.src), "　", h("button", { class: "btn quiet", type: "button", style: "height:22px", onclick: () => pick.click() }, "差しかえる")) : null,
          field("画像の説明（目の見えない人向け。なくてもよい）", input(b.alt, (v) => { b.alt = v; }, { maxlength: "120" })), field("下に出す一言（なくてもよい）", input(b.caption, (v) => { b.caption = v; }, { maxlength: "200" }))];
      }
      case "table": {
        const cols = b.head.length;
        const cell = (get, set, ph, bold) => h("input", { class: "input", value: get(), placeholder: ph, style: bold ? "font-weight:700" : "", oninput: (e) => { set(e.target.value); queue(); } });
        const grid = h("div", { class: "tbl", style: `grid-template-columns: repeat(${cols}, minmax(0, 1fr)) 26px` });
        b.head.forEach((_, c) => grid.append(cell(() => b.head[c], (v) => { b.head[c] = v; }, "見出し", true)));
        grid.append(h("span", {}));
        b.rows.forEach((r, ri) => { r.forEach((_, c) => grid.append(cell(() => r[c], (v) => { r[c] = v; }, "", false))); grid.append(mini("trash", "この行を消す", () => { b.rows.splice(ri, 1); draw(); queue(); })); });
        return [grid, h("div", { class: "row" }, h("button", { class: "btn quiet", type: "button", onclick: () => { b.rows.push(Array(cols).fill("")); draw(); queue(); } }, icon("plus"), "行を足す"), h("button", { class: "btn quiet", type: "button", disabled: cols >= 6, onclick: () => { b.head.push(""); b.rows.forEach((r) => r.push("")); draw(); queue(); } }, icon("plus"), "列を足す"), h("button", { class: "btn quiet", type: "button", disabled: cols <= 1, onclick: () => { b.head.pop(); b.rows.forEach((r) => r.pop()); draw(); queue(); } }, icon("minus"), "列を減らす"))];
      }
      case "cards": {
        if (!hasCards) return h("div", { class: "callout" }, h("b", {}, "このプロジェクトには、まだトランプの素材が入っていません"), h("p", {}, "入れると、cards フォルダに 52枚 + ジョーカー + 裏面の絵ができます。"), h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: async () => { if (await importCards()) { hasCards = true; draw(); } } }, "トランプを入れる")));
        let suit = "s";
        const chosen = h("div", { class: "card-row" });
        const drawChosen = () => { chosen.textContent = ""; if (!b.cards.length) chosen.append(h("span", { class: "doc-note" }, "下からカードを選ぶと、ここに並びます")); b.cards.forEach((c, k) => chosen.append(h("button", { class: "card-pick", type: "button", title: "押すと外す", "aria-label": `${c} を外す`, onclick: () => { b.cards.splice(k, 1); drawChosen(); queue(); } }, h("img", { src: `/hub-assets/cards/${c}.svg`, alt: "" })))); };
        const picker = h("div", { class: "card-row small" });
        const drawPicker = () => { picker.textContent = ""; const list = suit === "x" ? ["joker-red", "joker-black", "back-pink", "back-navy", "back-green"] : ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].map((r) => suit + r); for (const c of list) picker.append(h("button", { class: "card-pick", type: "button", "aria-label": `${c} を足す`, disabled: b.cards.length >= 13, onclick: () => { b.cards.push(c); drawChosen(); drawPicker(); queue(); } }, h("img", { src: `/hub-assets/cards/${c}.svg`, alt: "" }))); };
        const seg = h("span", { class: "seg light", role: "group", "aria-label": "マーク" }, [["s", "スペード"], ["h", "ハート"], ["d", "ダイヤ"], ["c", "クラブ"], ["x", "そのほか"]].map(([k, n]) => h("button", { type: "button", "aria-pressed": String(k === suit), onclick: (e) => { suit = k; [...e.target.parentNode.children].forEach((x) => x.setAttribute("aria-pressed", String(x === e.target))); drawPicker(); } }, n)));
        drawChosen(); drawPicker();
        return [chosen, seg, picker, field("下に出す一言（なくてもよい）", input(b.caption, (v) => { b.caption = v; }, { maxlength: "200" }))];
      }
    }
    return null;
  }
  const move = (i, to) => { if (to < 0 || to >= doc.blocks.length) return; const [b] = doc.blocks.splice(i, 1); doc.blocks.splice(to, 0, b); focusAt = to; draw(); queue(); };
  function draw() {
    const top = root.querySelector(".rule-col")?.scrollTop || 0;
    editor.textContent = "";
    const list = h("div", { class: "blocks" });
    let dragFrom = -1;
    doc.blocks.forEach((b, i) => {
      const grip = h("span", { class: "grip", draggable: "true", title: "つかんで並べかえる", "aria-hidden": "true" }, h("i", {}), h("i", {}), h("i", {}));
      const card = h("div", { class: "block b-" + b.t, "data-i": i },
        h("div", { class: "block-head" }, grip, h("span", { class: "block-type" }, NAME[b.t]), h("span", { style: "flex:1" }),
          mini("chevron", "上へ", () => move(i, i - 1), i === 0), mini("chevron", "下へ", () => move(i, i + 1), i === doc.blocks.length - 1),
          armButton("消す", "もう一度で消す", () => { doc.blocks.splice(i, 1); draw(); queue(); }, "btn quiet tiny")),
        h("div", { class: "block-body" }, body(b, i)));
      card.querySelectorAll(".block-head .seat-btn svg")[0]?.style.setProperty("transform", "rotate(-90deg)");
      card.querySelectorAll(".block-head .seat-btn svg")[1]?.style.setProperty("transform", "rotate(90deg)");
      card.addEventListener("focusin", () => { focusAt = i; });
      grip.addEventListener("dragstart", (e) => { dragFrom = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); card.classList.add("dragging"); });
      grip.addEventListener("dragend", () => { dragFrom = -1; list.querySelectorAll(".dragging, .over").forEach((x) => x.classList.remove("dragging", "over")); });
      card.addEventListener("dragover", (e) => { if (dragFrom < 0 && ![...(e.dataTransfer?.types || [])].includes("Files")) return; e.preventDefault(); list.querySelectorAll(".over").forEach((x) => x.classList.remove("over")); card.classList.add("over"); });
      card.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); card.classList.remove("over"); if (dragFrom >= 0) { const from = dragFrom; dragFrom = -1; if (from !== i) move(from, i); } else if (e.dataTransfer.files.length) addImages([...e.dataTransfer.files].filter((f) => f.type.startsWith("image/")), i); });
      list.append(card);
    });
    const leadEl = area(doc.lead, (v) => { doc.lead = v; }, { maxlength: "400", placeholder: "名前の下に出す、短い紹介", id: "rule-lead" });
    editor.append(
      h("div", { class: "block b-hero" }, h("div", { class: "block-head" }, h("span", { class: "block-type" }, "いちばん上"), h("span", { class: "doc-note", style: "margin-left:8px" }, "名前・アイコン・人数・時間・タグは、右の「ゲームの設定」から自動で入ります")), h("div", { class: "block-body" }, h("label", { class: "field", for: "rule-lead" }, h("span", { class: "label" }, "紹介の文"), leadEl))),
      list,
      h("div", { class: "add-bar" }, h("span", { class: "label" }, "ブロックを足す"), h("div", { class: "add-btns" }, TYPES.map(([t, n, hint]) => h("button", { class: "btn", type: "button", title: hint, onclick: () => { const at = focusAt >= 0 && focusAt < doc.blocks.length ? focusAt + 1 : doc.blocks.length; doc.blocks.splice(at, 0, blank(t)); focusAt = at; draw(); queue(); requestAnimationFrame(() => list.children[at]?.querySelector("input, textarea, button.drop")?.focus()); } }, n)))),
      h("p", { class: "doc-note" }, "文の中で **こう書く** と太字になります。いちばん下の「このゲームで部屋を作る」ボタンと作者の表示は、自動で付きます。"));
    root.querySelector(".rule-col").scrollTop = top;
  }
  // どこに画像を落としても・貼っても、画像のブロックになる
  const onDrop = (e) => { if (!doc || !e.dataTransfer?.files.length) return; e.preventDefault(); addImages([...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"))); };
  const onOver = (e) => { if (doc && [...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault(); };
  const onPaste = (e) => { if (!doc || root.hidden) return; const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/")); if (!files.length) return; e.preventDefault(); addImages(files, focusAt >= 0 ? focusAt : null); };
  root.addEventListener("drop", onDrop); root.addEventListener("dragover", onOver); document.addEventListener("paste", onPaste);
  load();
  return { destroy() { dead = true; clearTimeout(timer); clearTimeout(snapTimer); document.removeEventListener("paste", onPaste); }, reload: load, setHasCards(v) { hasCards = v; if (doc) draw(); },
    undo: () => travel(past, future), redo: () => travel(future, past), canUndo: () => past.length > 0, canRedo: () => future.length > 0,
    saveNow: async () => { if (!doc) return; clearTimeout(timer); clearTimeout(snapTimer); remember(); await save(); } };
}
