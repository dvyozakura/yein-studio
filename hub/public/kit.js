// Hub の画面で使う小さな道具（要素を作る・アイコン・API・お知らせ）
// ---------- 小さな道具 ----------
export const $ = (s, el = document) => el.querySelector(s);
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}
// アイコン（16px の線画。太さと丸みをそろえて自分で描いたもの）
export const ICONS = {
  play: '<path d="M5 3.2v9.6L12.6 8z"/>',
  restart: '<path d="M2.8 8a5.2 5.2 0 1 0 1.7-3.9"/><path d="M2.6 2.4v2.9h2.9"/>',
  refresh: '<path d="M13.2 8a5.2 5.2 0 0 1-9.2 3.3M2.8 8a5.2 5.2 0 0 1 9.2-3.3"/><path d="M12.3 2.2v2.6H9.7M3.7 13.8v-2.6h2.6"/>',
  stop: '<rect x="3.6" y="3.6" width="8.8" height="8.8" rx="1.6"/>',
  plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>',
  minus: '<path d="M3.2 8h9.6"/>',
  chevron: '<path d="M6 3.5 10.5 8 6 12.5"/>',
  check: '<path d="M3 8.4l3.2 3.2L13 4.6"/>',
  folder: '<path d="M1.8 4.6c0-.8.6-1.4 1.4-1.4h2.9l1.5 1.6h5.2c.8 0 1.4.6 1.4 1.4v5.2c0 .8-.6 1.4-1.4 1.4H3.2c-.8 0-1.4-.6-1.4-1.4z"/>',
  file: '<path d="M4 1.8h5l3 3v8c0 .8-.6 1.4-1.4 1.4H4c-.8 0-1.4-.6-1.4-1.4V3.2C2.6 2.4 3.2 1.8 4 1.8z"/><path d="M9 1.8v3h3"/>',
  open: '<path d="M9.2 2.6h4.2v4.2M13.2 2.8 7.6 8.4"/><path d="M11.6 9.6v2.6c0 .7-.5 1.2-1.2 1.2H3.8c-.7 0-1.2-.5-1.2-1.2V5.6c0-.7.5-1.2 1.2-1.2h2.6"/>',
  warn: '<path d="M8 2.2 14.2 13H1.8z"/><path d="M8 6.4v3.2M8 11.3v.1"/>',
  error: '<circle cx="8" cy="8" r="5.8"/><path d="M5.9 5.9l4.2 4.2M10.1 5.9l-4.2 4.2"/>',
  link: '<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.7.7"/><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.7-.7"/>',
  unlink: '<path d="M9.8 4.2l.3-.3a2.6 2.6 0 0 1 3.7 3.7l-1.3 1.3M6.2 11.8l-.3.3a2.6 2.6 0 0 1-3.7-3.7l1.3-1.3"/><path d="M2.4 2.4l11.2 11.2"/>',
  users: '<circle cx="6" cy="5.4" r="2.3"/><path d="M1.8 13c.3-2.3 2-3.6 4.2-3.6s3.9 1.3 4.2 3.6"/><path d="M10.6 3.4a2.2 2.2 0 0 1 0 4.2M12 9.8c1.300.5 2.100 1.600 2.300 3.200"/>',
  clock: '<circle cx="8" cy="8" r="5.8"/><path d="M8 4.8V8l2.2 1.5"/>',
  trash: '<path d="M2.8 4.4h10.4M6.4 4.2V2.8h3.2v1.4M4.2 4.6l.6 7.800c.1.700.6 1.200 1.300 1.200h3.800c.7 0 1.200-.5 1.300-1.200l.6-7.800"/>',
  fileplus: '<path d="M8.600 1.800H4c-.8 0-1.400.6-1.400 1.400v9.600c0 .8.600 1.400 1.400 1.400h4"/><path d="M8.600 1.800l3 3v2.600M8.600 1.800v3h3M12 9.600v4.400M9.800 11.800h4.400"/>',
  folderplus: '<path d="M8.400 12.800H3.200c-.8 0-1.400-.6-1.400-1.400V4.600c0-.8.600-1.400 1.400-1.400h2.900l1.500 1.600h5.200c.8 0 1.400.6 1.400 1.400v1.600"/><path d="M12.200 9.800v4.400M10 12h4.400"/>',
  pencil: '<path d="M10.600 2.800l2.600 2.600-7.400 7.400-3.200.6.600-3.200z"/><path d="M9.200 4.200l2.600 2.600"/>',
  dot: '<circle cx="8" cy="8" r="2.4" fill="currentColor" stroke="none"/>',
  back: '<path d="M9.800 3.500 5.300 8l4.500 4.500"/>',
};
export const icon = (name) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 16 16"); s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true"); s.innerHTML = ICONS[name] || ""; return s; };
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const keyLabel = (k) => { k = k.replace("ArrowUp", "↑").replace("ArrowDown", "↓"); return isMac ? k.replace("Ctrl+", "⌘").replace("Alt+", "⌥").replace("Shift+", "⇧").replace("Enter", "↩").replace("Delete", "⌫") : k; };
export const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

export async function api(method, path, body) {
  try {
    const r = await fetch("/api" + path, { method, headers: method === "GET" ? {} : { "Content-Type": "application/json", "X-Yein-Hub": "1" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json();
    return j && typeof j === "object" ? j : { ok: false, error: "返事を読めませんでした" };
  } catch { return { ok: false, error: "Hub につながりません。Hub を起動した窓が閉じていないか見てください" }; }
}
export function toast(text, bad = false) {
  const t = h("div", { class: "toast" + (bad ? " bad" : "") }, text);
  $("#toasts").append(t);
  setTimeout(() => t.remove(), bad ? 5200 : 2600);
}
export const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export function fmtAgo(ms) {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "たった今";
  if (s < 3600) return `${Math.floor(s / 60)}分前`;
  if (s < 86400) return `${Math.floor(s / 3600)}時間前`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}日前`;
  const d = new Date(ms); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}
export const playersText = (g) => (g.minPlayers === g.maxPlayers ? `${g.minPlayers}人` : `${g.minPlayers}〜${g.maxPlayers}人`);

