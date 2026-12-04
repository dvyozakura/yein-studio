// コードの場面。プロジェクトの中の文字のファイル（js・html・css・json など）を、Hub の中で書く。
// 保存は自動（Ctrl+S でいますぐ）。VS Code などで同じファイルを直してもよい（Hub が気づいて読み直す）。
import { h, icon, api, toast } from "/kit.js";

export function codeEditor(root, { id, onSaved, reveal }) {
  let path = null, mtime = 0, timer = null, saving = false, dirty = false, readOnly = false, dead = false, lastSaved = "";
  const status = h("span", { class: "saved", role: "status" }, "保存しました");
  const title = h("b", { class: "code-path" }, "");
  const note = h("p", { class: "doc-note code-note", hidden: true });
  const ta = h("textarea", { class: "input code-area code-main", spellcheck: "false", "aria-label": "ファイルの中身", autocapitalize: "off", autocomplete: "off" });
  const empty = h("div", { class: "code-empty" }, h("b", {}, "ファイルを開いていません"), h("p", {}, "左の「ファイル」で、js・html・css などのファイルを押すと、ここで書けます。新しいファイルやフォルダは、左の上の ＋ から作れます。"), h("p", { class: "doc-note" }, "VS Code などの好きなエディタで、フォルダを開いて書いてもかまいません。保存すると、Hub が自動で読み直します。"), h("button", { class: "btn", type: "button", onclick: reveal }, icon("open"), "フォルダを開く"));
  const main = h("div", { class: "code-wrap", hidden: true }, h("div", { class: "code-head" }, icon("file"), title, h("span", { style: "flex:1" }), status), note, ta);
  root.append(empty, main);

  const queue = () => { dirty = true; clearTimeout(timer); timer = setTimeout(save, 500); };
  async function save() {
    if (!path || readOnly || !dirty) return;
    if (saving) return queue();
    saving = true; dirty = false;
    const text = ta.value, r = await api("PUT", `/projects/${id}/files`, { path, content: text });
    saving = false;
    if (dead) return;
    if (!r.ok) { dirty = true; toast(r.error || "保存できませんでした", true); return; }
    mtime = r.mtime; lastSaved = text;
    status.classList.add("on"); setTimeout(() => status.classList.remove("on"), 1400);
    onSaved?.(path);
  }
  ta.addEventListener("input", queue);
  ta.addEventListener("keydown", (e) => { // Tab で字下げ・Enter で前の行と同じ字下げ
    if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); const s = ta.selectionStart, t = ta.selectionEnd; if (s === t && !e.shiftKey) ta.setRangeText("  ", s, t, "end"); else { const from = ta.value.lastIndexOf("\n", s - 1) + 1, block = ta.value.slice(from, t), out = e.shiftKey ? block.replace(/^ {1,2}/gm, "") : block.replace(/^/gm, "  "); ta.setRangeText(out, from, t, "select"); } queue(); }
    else if (e.key === "Enter" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) { const s = ta.selectionStart, line = ta.value.slice(ta.value.lastIndexOf("\n", s - 1) + 1, s), pad = /^[ \t]*/.exec(line)[0] + (/[{[(]\s*$/.test(line) ? "  " : ""); if (pad) { e.preventDefault(); ta.setRangeText("\n" + pad, s, ta.selectionEnd, "end"); queue(); } }
  });

  async function open(p) {
    if (path && dirty) await save();
    const r = await api("GET", `/projects/${id}/files?path=${encodeURIComponent(p)}`);
    if (dead) return false;
    if (!r.ok) { toast(r.error || "開けませんでした", true); return false; }
    path = r.path; mtime = r.mtime; readOnly = !!r.generated || p === "game.json"; dirty = false; lastSaved = r.content;
    empty.hidden = true; main.hidden = false;
    title.textContent = path; ta.value = r.content; ta.readOnly = readOnly; ta.scrollTop = 0;
    note.hidden = !readOnly;
    note.textContent = p === "game.json" ? "game.json は、右の「ゲームの設定」から変えます（ここでは見るだけ）。" : "これは Hub のエンジンが作るファイルです（見るだけ）。中身を変えたいときは、エンジンの場面か、scripts フォルダのファイルを直します。";
    if (!readOnly) ta.focus();
    return true;
  }
  // ほかのエディタで変わったら読み直す（こちらで書いている途中なら、そのままにする）
  async function changed(files) {
    if (!path) return;
    if (!files.includes(path)) return;
    if (dirty || saving) return;
    const r = await api("GET", `/projects/${id}/files?path=${encodeURIComponent(path)}`);
    if (dead || dirty) return;
    if (!r.ok) { close(); return; }
    if (r.content !== ta.value && r.content !== lastSaved) { const s = ta.selectionStart, top = ta.scrollTop; ta.value = r.content; lastSaved = r.content; try { ta.setSelectionRange(s, s); } catch {} ta.scrollTop = top; }
    mtime = r.mtime;
  }
  function close() { path = null; dirty = false; clearTimeout(timer); main.hidden = true; empty.hidden = false; }
  return { open, changed, close, current: () => path, saveNow: async () => { clearTimeout(timer); await save(); }, renamed(from, to) { if (path === from) { path = to; title.textContent = to; } else if (path && path.startsWith(from + "/")) { path = to + path.slice(from.length); title.textContent = path; } }, removed(p) { if (path === p || (path && path.startsWith(p + "/"))) close(); }, destroy() { dead = true; clearTimeout(timer); } };
}
