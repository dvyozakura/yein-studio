// yein の共通の素材（トランプ・サイコロ・チップ）を描く部品。絵は全部この中で図形から描いたもの（ほかの作品の絵は使っていない）。
// ・ゲームからは <script src="/yein-assets.js"></script> で読む（/yein-sdk.js と同じ場所。本番にも Hub にもある）。
// ・画像のファイルは要らない。その場で SVG を作って <img> にする（同じ絵は1回だけ作って覚える）。
//
//   YeinAssets.cardHTML("sA")                    // スペードのA の <img>（文字列）。カードは "sA" "h10" "dK" "cJ"、ジョーカーは "joker-red" "joker-black"
//   YeinAssets.cardHTML("h10", { small: true })  // 小さく出す用（幅 60px より小さいとき。数とマークが大きい）
//   YeinAssets.cardHTML("sA", { label: "1" })    // 数の文字だけ変える（A を 1 と書くゲーム用。英数字2文字まで）
//   YeinAssets.cardHTML(null, { back: "navy" })  // 裏（pink / navy / green）
//   YeinAssets.cardBox("sA")                     // 入れた先の幅に合わせて、ふつうの絵と小さく出す用を自動で切りかえる（幅を決めた要素の中に入れる）
//   YeinAssets.dieHTML(3)                        // サイコロの目
//   YeinAssets.chipHTML(100)                     // チップ（1 5 10 50 100 500 1000 5000。ほかの数は灰色）
//   YeinAssets.cardSrc("sA") / dieSrc(3) / chipSrc(100)   // <img> の src だけ欲しいとき
//   YeinAssets.code(suit, rank)                  // suit: "s" "h" "d" "c" か ♠♥♦♣、rank: "A" "2"…"K" か 1〜13 → "sA"
// 大きさは CSS で決める（<img class="ya-card"> <img class="ya-die"> <img class="ya-chip">。縦横の比は トランプ 5:7、ほかは 1:1）。
(function (g) {
"use strict";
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
function card(s, rank, show) {
  const col = SUIT[s].color;
  let mid = "";
  if (rank === "A") mid = pip(s, C, M, 112);
  else if (LAYOUT[rank]) mid = LAYOUT[rank].map(([x, y]) => pip(s, x, y, 44, y > M + 1)).join("");
  else { // J・Q・K: わくの中に大きな文字。上下でひっくり返しても同じに見える
    const mark = { J: `<path d="M-22 0h44M-14 -9l14 9-14 9M14 -9L0 0l14 9" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`, Q: `<path d="M-26 8l6-22 10 12L0 -18l10 16 10-12 6 22z" fill="${col}"/>`, K: `<path d="M-28 10v-24l14 12L0 -20l14 18 14-12v24z" fill="${col}"/>` }[rank];
    const half = `<text x="${C}" y="${M - 14}" text-anchor="middle" font-size="84" ${FONT} fill="${col}">${rank}</text><g transform="translate(${C} ${M - 100})">${mark}</g>${pip(s, 82, 68, 18)}`;
    mid = `<rect x="62" y="40" width="${W - 124}" height="${H - 80}" rx="10" fill="${col === RED ? "#fdeef0" : "#f1ecee"}" stroke="${col}" stroke-width="3"/><path d="M62 ${M}h${W - 124}" stroke="${col}" stroke-width="3"/>${half}<g transform="rotate(180 ${C} ${M})">${half}</g>`;
  }
  return frame(corner(s, show || rank) + mid);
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="47" fill="${col}"/>${ticks}<circle cx="50" cy="50" r="30" fill="${PAPER}"/><circle cx="50" cy="50" r="30" fill="none" stroke="${col}" stroke-width="3"/><text x="50" y="${String(value).length > 3 ? 57.500 : String(value).length > 2 ? 59 : 61}" text-anchor="middle" font-size="${String(value).length > 3 ? 18 : String(value).length > 2 ? 23 : 30}" ${String(value).length > 3 ? 'letter-spacing="-.5"' : ""} ${FONT} fill="${col}">${value}</text></svg>\n`;
}

var RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
var SUIT_CHAR = { "♠": "s", "♥": "h", "♦": "d", "♣": "c", "♤": "s", "♡": "h", "♢": "d", "♧": "c" };
var BACKS = { pink: ["#d42a60", "#f08bab"], navy: ["#2a3f6f", "#7f93c4"], green: ["#1f7a63", "#7cc7b3"] };
var CHIPS = { 1: "#8a7a81", 5: "#d42a45", 10: "#2a6fc4", 50: "#1f7a63", 100: "#2b1720", 500: "#7a3fb8", 1000: "#c9861a", 5000: "#b3476b" };
var isJoker = function (c) { return c === "joker-red" || c === "joker-black"; };
var valid = function (c) { return isJoker(c) || (typeof c === "string" && SUIT[c[0]] && RANKS.indexOf(c.slice(1)) >= 0); };
// 小さく出す用のカード: 数とマークを大きく（手札を重ねて並べるゲーム用）
function smallCard(s, rank0, show) {
  const col = SUIT[s].color, rank = show || rank0;
  // 数とマークは左に寄せる（手札を重ねて並べても、左の6割が見えていれば読める）
  return frame(`<text x="82" y="136" text-anchor="middle" font-size="${rank === "10" ? 112 : 128}" ${rank === "10" ? 'letter-spacing="-14"' : ""} ${FONT} fill="${col}">${rank}</text>${pip(s, 82, 238, 104)}<g opacity=".13">${pip(s, 182, 262, 92)}</g>`);
}
function smallJoker(col) {
  const star = (cx, cy, r) => { let d = ""; for (let i = 0; i < 10; i++) { const a = (Math.PI / 5) * i - Math.PI / 2, rr = i % 2 ? r * 0.46 : r; d += `${i ? "L" : "M"}${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)}`; } return `<path d="${d}z" fill="${col}"/>`; };
  return frame(`<text x="${C}" y="92" text-anchor="middle" font-size="50" letter-spacing="-1" ${FONT} fill="${col}">JOKER</text>${star(C, 214, 88)}<circle cx="${C}" cy="214" r="19" fill="${PAPER}"/>${star(C, 214, 13)}`);
}
var svg = {
  card: function (code, o) { if (!valid(code)) return svg.back(o && o.back); var small = !!(o && o.small); if (isJoker(code)) { var col = code === "joker-red" ? RED : BLACK; return small ? smallJoker(col) : joker(col); } var show = o && /^[0-9A-Z]{1,2}$/.test(String(o.label || "")) ? String(o.label) : ""; return small ? smallCard(code[0], code.slice(1), show) : card(code[0], code.slice(1), show); },
  back: function (color) { var b = BACKS[color] || BACKS.pink; return back(b[0], b[1]); },
  die: function (n) { n = Math.max(1, Math.min(6, Math.floor(Number(n)) || 1)); return die(n); },
  chip: function (value) { var v = Math.floor(Number(value)) || 0; return chip(v >= 10000 ? Math.round(v / 1000) + "k" : v, CHIPS[v] || "#8a7a81"); },
};
var cache = {};
var uri = function (key, make) { return cache[key] || (cache[key] = "data:image/svg+xml," + encodeURIComponent(make().trim())); };
var esc = function (t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); };
var cardName = function (c) { return isJoker(c) ? "ジョーカー" : SUIT[c[0]].name + "の" + c.slice(1); };
// cardBox 用の見た目を、ページに1回だけ入れる
var cssDone = false;
function css() {
  if (cssDone || typeof document === "undefined") return; cssDone = true;
  var st = document.createElement("style");
  st.textContent = ".ya-box{display:block;width:100%;aspect-ratio:5/7;container-type:inline-size}.ya-box>img{display:block;width:100%;height:100%;-webkit-user-drag:none;user-select:none;pointer-events:none}.ya-box>.ya-full{display:none}@container (min-width:72px){.ya-box>.ya-full{display:block}.ya-box>.ya-small{display:none}}";
  (document.head || document.documentElement).appendChild(st);
}
var A = {
  version: 3, RANKS: RANKS, svg: svg, valid: valid, isJoker: isJoker, cardName: cardName,
  code: function (suit, rank) { var s = SUIT[suit] ? suit : SUIT_CHAR[suit]; var r = typeof rank === "number" ? RANKS[rank - 1] : String(rank); return s && RANKS.indexOf(r) >= 0 ? s + r : null; },
  cardSrc: function (code, o) { var down = !valid(code); var back = (o && o.back) || "pink"; return down ? uri("b:" + back, function () { return svg.back(back); }) : uri((o && o.small ? "s:" : "c:") + code + (o && o.label ? ":" + o.label : ""), function () { return svg.card(code, o); }); },
  dieSrc: function (n) { n = Math.max(1, Math.min(6, Math.floor(Number(n)) || 1)); return uri("d:" + n, function () { return svg.die(n); }); },
  chipSrc: function (v) { v = Math.floor(Number(v)) || 0; return uri("p:" + v, function () { return svg.chip(v); }); },
  cardHTML: function (code, o) { var down = !valid(code); return '<img class="ya-card' + (down ? " ya-down" : "") + (o && o.small ? " ya-small" : "") + '" src="' + A.cardSrc(code, o) + '" alt="' + esc((o && o.alt) || (down ? "裏のカード" : cardName(code))) + '" draggable="false">'; },
  // 大きさに合わせて、ふつうの絵と「小さく出す用」を自動で切りかえる箱。親の要素の幅いっぱいに出る（幅 72px から、ふつうの絵）
  cardBox: function (code, o) { css(); if (!valid(code)) return '<span class="ya-box">' + A.cardHTML(null, o) + "</span>"; return '<span class="ya-box">' + A.cardHTML(code, { small: true, alt: o && o.alt, label: o && o.label }) + A.cardHTML(code, { alt: "", label: o && o.label }).replace('class="ya-card', 'aria-hidden="true" class="ya-card ya-full') + "</span>"; },
  dieHTML: function (n, o) { return '<img class="ya-die" src="' + A.dieSrc(n) + '" alt="' + esc((o && o.alt) || String(n)) + '" draggable="false">'; },
  chipHTML: function (v, o) { return '<img class="ya-chip" src="' + A.chipSrc(v) + '" alt="' + esc((o && o.alt) || String(v)) + '" draggable="false">'; },
};
g.YeinAssets = A;
})(typeof window !== "undefined" ? window : globalThis);
