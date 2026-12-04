// 配る素材（トランプ・サイコロ・チップ）を SVG で作る。絵は全部この中で図形から描いたもの（ほかの作品の絵は使っていない）。
//   Hub が起動のときに自動で作る（hub/assets/）。手で作り直すときは: node hub/tools/make-assets.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
export const ASSETS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets");
export const ASSETS_VERSION = "2"; // 絵を変えたら数字を上げる（Hub が起動のときに作り直す）
let OUT = ASSETS_DIR;
const W = 240, H = 336, RED = "#d42a45", BLACK = "#2b1720", PAPER = "#fffdf9", EDGE = "#d9cfd3";
// 裏面のまん中の「y.」は、yein のアイコン（public/icon.svg）と同じ形
// マークは 100×100 の箱の中に描く
const SUIT = {
  s: { color: BLACK, name: "スペード", d: "M50 4C70 30 96 44 96 64c0 14-10 22-22 22-8 0-15-4-19-10 1 10 5 16 13 20H32c8-4 12-10 13-20-4 6-11 10-19 10C14 86 4 78 4 64 4 44 30 30 50 4z" },
  h: { color: RED, name: "ハート", d: "M50 90C20 64 4 48 4 30 4 14 16 6 28 6c10 0 18 6 22 14 4-8 12-14 22-14 12 0 24 8 24 24 0 18-16 34-46 60z" },
  d: { color: RED, name: "ダイヤ", d: "M50 2C62 20 76 36 92 50 76 64 62 80 50 98 38 80 24 64 8 50 24 36 38 20 50 2z" },
  c: { color: BLACK, name: "クラブ", d: "M50 6a20 20 0 0 1 17 30.500A20 20 0 1 1 57 68c1 12 5 22 13 28H30c8-6 12-16 13-28a20 20 0 1 1-10-31.500A20 20 0 0 1 50 6z" },
};
const pip = (s, cx, cy, size, flip = false) => `<path d="${SUIT[s].d}" fill="${SUIT[s].color}" transform="translate(${cx} ${cy})${flip ? " rotate(180)" : ""} scale(${size / 100}) translate(-50 -50)"/>`;
const L = 80, C = 120, R = 160, T = 72, B = H - 72, M = H / 2;
const lerp = (a, b, t) => a + (b - a) * t;
const LAYOUT = {
  2: [[C, T], [C, B]], 3: [[C, T], [C, M], [C, B]], 4: [[L, T], [R, T], [L, B], [R, B]], 5: [[L, T], [R, T], [C, M], [L, B], [R, B]],
  6: [[L, T], [R, T], [L, M], [R, M], [L, B], [R, B]], 7: [[L, T], [R, T], [C, lerp(T, M, .5)], [L, M], [R, M], [L, B], [R, B]],
  8: [[L, T], [R, T], [C, lerp(T, M, .5)], [L, M], [R, M], [C, lerp(M, B, .5)], [L, B], [R, B]],
  9: [[L, T], [R, T], [L, lerp(T, B, 1 / 3)], [R, lerp(T, B, 1 / 3)], [C, M], [L, lerp(T, B, 2 / 3)], [R, lerp(T, B, 2 / 3)], [L, B], [R, B]],
  10: [[L, T], [R, T], [C, lerp(T, B, 1 / 6)], [L, lerp(T, B, 1 / 3)], [R, lerp(T, B, 1 / 3)], [L, lerp(T, B, 2 / 3)], [R, lerp(T, B, 2 / 3)], [C, lerp(T, B, 5 / 6)], [L, B], [R, B]],
};
const FONT = `font-family="'Arial Black','Hiragino Sans','Yu Gothic UI',Arial,sans-serif" font-weight="900"`;
const corner = (s, rank) => { const one = `<text x="29" y="52" text-anchor="middle" font-size="${rank === "10" ? 38 : 46}" ${rank === "10" ? 'letter-spacing="-4"' : ""} ${FONT} fill="${SUIT[s].color}">${rank}</text>${pip(s, 29, 78, 28)}`; return `${one}<g transform="rotate(180 ${W / 2} ${H / 2})">${one}</g>`; };
const frame = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"><rect x="1.500" y="1.500" width="${W - 3}" height="${H - 3}" rx="16" fill="${PAPER}" stroke="${EDGE}" stroke-width="3"/>${inner}</svg>\n`;
function card(s, rank) {
  const col = SUIT[s].color;
  let mid = "";
  if (rank === "A") mid = pip(s, C, M, 112);
  else if (LAYOUT[rank]) mid = LAYOUT[rank].map(([x, y]) => pip(s, x, y, 44, y > M + 1)).join("");
  else { // J・Q・K: わくの中に大きな文字。上下でひっくり返しても同じに見える
    const mark = { J: `<path d="M-22 0h44M-14 -9l14 9-14 9M14 -9L0 0l14 9" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`, Q: `<path d="M-26 8l6-22 10 12L0 -18l10 16 10-12 6 22z" fill="${col}"/>`, K: `<path d="M-28 10v-24l14 12L0 -20l14 18 14-12v24z" fill="${col}"/>` }[rank];
    const half = `<text x="${C}" y="${M - 14}" text-anchor="middle" font-size="84" ${FONT} fill="${col}">${rank}</text><g transform="translate(${C} ${M - 100})">${mark}</g>${pip(s, 82, 68, 18)}`;
    mid = `<rect x="62" y="40" width="${W - 124}" height="${H - 80}" rx="10" fill="${col === RED ? "#fdeef0" : "#f1ecee"}" stroke="${col}" stroke-width="3"/><path d="M62 ${M}h${W - 124}" stroke="${col}" stroke-width="3"/>${half}<g transform="rotate(180 ${C} ${M})">${half}</g>`;
  }
  return frame(corner(s, rank) + mid);
}
function joker(col) {
  const star = (cx, cy, r) => { let d = ""; for (let i = 0; i < 10; i++) { const a = (Math.PI / 5) * i - Math.PI / 2, rr = i % 2 ? r * 0.46 : r; d += `${i ? "L" : "M"}${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)}`; } return `<path d="${d}z" fill="${col}"/>`; };
  const side = `<text transform="translate(30 30)" font-size="19" ${FONT} fill="${col}">${"JOKER".split("").map((ch, i) => `<tspan x="0" y="${i * 21 + 16}" text-anchor="middle">${ch}</tspan>`).join("")}</text>`;
  return frame(`${side}<g transform="rotate(180 ${W / 2} ${H / 2})">${side}</g>${star(C, M, 74)}<circle cx="${C}" cy="${M}" r="16" fill="${PAPER}"/>${star(C, M, 11)}`);
}
function back(col, light) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"><defs><pattern id="p" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M12 2l10 10-10 10L2 12z" fill="${light}"/><circle cx="12" cy="12" r="2.400" fill="${col}"/></pattern></defs><rect x="1.500" y="1.500" width="${W - 3}" height="${H - 3}" rx="16" fill="${PAPER}" stroke="${EDGE}" stroke-width="3"/><rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="9" fill="${col}"/><rect x="24" y="24" width="${W - 48}" height="${H - 48}" rx="5" fill="url(#p)" stroke="${light}" stroke-width="2"/><circle cx="${C}" cy="${M}" r="36" fill="${col}" stroke="${light}" stroke-width="3"/><g transform="translate(${C} ${M}) scale(.105) translate(-266 -272)"><path d="M168 150 L256 300 M344 150 L230 372 Q212 404 176 404" fill="none" stroke="${PAPER}" stroke-width="64" stroke-linecap="round" stroke-linejoin="round"/><circle cx="372" cy="356" r="30" fill="${PAPER}"/></g></svg>\n`;
}
function die(n) {
  const P = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]] }[n];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="3" y="3" width="94" height="94" rx="18" fill="${PAPER}" stroke="${EDGE}" stroke-width="4"/>${P.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${n === 1 ? 13 : 9}" fill="${n === 1 ? RED : BLACK}"/>`).join("")}</svg>\n`;
}
function chip(value, col) {
  let ticks = ""; for (let i = 0; i < 8; i++) ticks += `<rect x="46" y="3" width="8" height="15" rx="2" fill="${PAPER}" transform="rotate(${i * 45} 50 50)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="47" fill="${col}"/>${ticks}<circle cx="50" cy="50" r="30" fill="${PAPER}"/><circle cx="50" cy="50" r="30" fill="none" stroke="${col}" stroke-width="3"/><text x="50" y="${String(value).length > 2 ? 59 : 61}" text-anchor="middle" font-size="${String(value).length > 2 ? 23 : 30}" ${FONT} fill="${col}">${value}</text></svg>\n`;
}
export function buildAssets(outDir = ASSETS_DIR) {
OUT = outDir;
const write = (rel, text) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
fs.rmSync(OUT, { recursive: true, force: true });
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
let n = 0;
for (const s of "shdc") for (const r of RANKS) { write(`cards/${s}${r}.svg`, card(s, r)); n++; }
write("cards/joker-red.svg", joker(RED)); write("cards/joker-black.svg", joker(BLACK));
write("cards/back-pink.svg", back("#d42a60", "#f08bab")); write("cards/back-navy.svg", back("#2a3f6f", "#7f93c4")); write("cards/back-green.svg", back("#1f7a63", "#7cc7b3"));
for (let i = 1; i <= 6; i++) write(`dice/d${i}.svg`, die(i));
for (const [v, c] of [[1, "#8a7a81"], [5, "#d42a45"], [10, "#2a6fc4"], [50, "#1f7a63"], [100, "#2b1720"], [500, "#7a3fb8"]]) write(`chips/chip-${v}.svg`, chip(v, c));
// トランプを使うときの小さな道具（ゲームのフォルダに一緒に入る。<script src="cards/cards.js"> で読む）
write("cards/cards.js", `// トランプの道具（yein Hub の素材）。カードは "sA"（スペードのA）"h10"（ハートの10）"dK"（ダイヤのK）"cJ"（クラブのJ）、
// ジョーカーは "joker-red" "joker-black" という文字で表す。
//   const deck = Cards.shuffle(Cards.deck({ jokers: 1 }));   // 山札を作って切る（ホストの画面でやる）
//   box.append(Cards.el("h10"));                              // 表を出す
//   box.append(Cards.el(null, { back: "navy" }));             // 裏を出す
(function (g) {
  var SUITS = ["s", "h", "d", "c"], RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  var SUIT_NAME = { s: "スペード", h: "ハート", d: "ダイヤ", c: "クラブ" };
  var base = (function () { try { var s = document.currentScript && document.currentScript.src; return s ? s.slice(0, s.lastIndexOf("/") + 1) : "cards/"; } catch (e) { return "cards/"; } })();
  var isJoker = function (c) { return typeof c === "string" && c.indexOf("joker") === 0; };
  var Cards = {
    SUITS: SUITS, RANKS: RANKS,
    // 52枚（jokers: 1 か 2 でジョーカーを足す）
    deck: function (o) { var out = []; SUITS.forEach(function (s) { RANKS.forEach(function (r) { out.push(s + r); }); }); var j = (o && o.jokers) || 0; if (j >= 1) out.push("joker-red"); if (j >= 2) out.push("joker-black"); return out; },
    // 切る。rng に yein.rng を渡すと、部屋のシードで同じ並びになる
    shuffle: function (list, rng) { var a = list.slice(), r = rng || Math.random; for (var i = a.length - 1; i > 0; i--) { var k = Math.floor(r() * (i + 1)); var t = a[i]; a[i] = a[k]; a[k] = t; } return a; },
    isJoker: isJoker,
    suit: function (c) { return isJoker(c) ? null : c[0]; },
    rank: function (c) { return isJoker(c) ? null : c.slice(1); },
    // 数として比べるとき。A は 1（aceHigh: true なら 14）、J=11 Q=12 K=13、ジョーカーは 0
    value: function (c, o) { if (isJoker(c)) return 0; var i = RANKS.indexOf(c.slice(1)) + 1; return i === 1 && o && o.aceHigh ? 14 : i; },
    isRed: function (c) { return c === "joker-red" || c[0] === "h" || c[0] === "d"; },
    name: function (c) { return isJoker(c) ? "ジョーカー" : SUIT_NAME[c[0]] + "の" + c.slice(1); },
    valid: function (c) { return isJoker(c) ? c === "joker-red" || c === "joker-black" : typeof c === "string" && SUITS.indexOf(c[0]) >= 0 && RANKS.indexOf(c.slice(1)) >= 0; },
    src: function (c) { return base + (Cards.valid(c) ? c : "back-pink") + ".svg"; },
    back: function (color) { return base + "back-" + (["pink", "navy", "green"].indexOf(color) >= 0 ? color : "pink") + ".svg"; },
    // <img class="pcard"> を作る。code が無ければ裏（pcard という名前なのは、game-base.css の「card」（白いわく）とぶつからないため）
    el: function (code, o) { var img = document.createElement("img"); var down = !code || (o && o.faceDown); img.className = "pcard" + (down ? " down" : ""); img.src = down ? Cards.back(o && o.back) : Cards.src(code); img.alt = down ? "裏のカード" : Cards.name(code); img.draggable = false; if (!down) img.dataset.card = code; return img; },
  };
  g.Cards = Cards;
})(window);
`);
write("cards/cards.css", `/* トランプの見た目（yein Hub の素材）。<link rel="stylesheet" href="cards/cards.css"> で読む */
.pcard { width: var(--card-w, 72px); aspect-ratio: 240 / 336; height: auto; display: block; border-radius: 6.700% / 4.800%; box-shadow: 0 1px 2px rgba(40, 20, 30, .18), 0 6px 14px -8px rgba(40, 20, 30, .45); user-select: none; -webkit-user-drag: none; }
button.card-btn { appearance: none; border: 0; padding: 0; background: none; cursor: pointer; border-radius: 6px; transition: transform .12s; -webkit-tap-highlight-color: transparent; }
button.card-btn:disabled { cursor: default; }
button.card-btn.on { transform: translateY(-14px); }
button.card-btn:focus-visible { outline: 3px solid #e0568a; outline-offset: 3px; }
/* 手札: 重ねて横に並べる。枚数が多くても画面に収まる */
.hand { display: flex; justify-content: center; padding: 16px 8px 4px; }
.hand > * { flex: 0 1 var(--card-w, 72px); min-width: 22px; }
.hand > * > .pcard, .hand > .pcard { width: var(--card-w, 72px); max-width: none; }
.hand > :last-child { flex-shrink: 0; }
/* 場: すき間をあけて並べる */
.table-cards { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
`);
write(".version", ASSETS_VERSION);
return { cards: n + 5, dice: 6, chips: 6 };
}
// Hub・MCP が起動のときに呼ぶ。素材がまだ無い・古いときだけ作る
export function ensureAssets() {
  try { if (fs.readFileSync(path.join(ASSETS_DIR, ".version"), "utf8") === ASSETS_VERSION && fs.existsSync(path.join(ASSETS_DIR, "cards", "sA.svg"))) return false; } catch {}
  buildAssets(); return true;
}
if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) console.log(buildAssets());
