// 配る素材（トランプ・サイコロ・チップ）を SVG で作る。絵は全部この中で図形から描いたもの（ほかの作品の絵は使っていない）。
//   Hub が起動のときに自動で作る（hub/assets/）。手で作り直すときは: node hub/tools/make-assets.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
export const ASSETS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets");
export const ASSETS_VERSION = "3"; // 絵を変えたら数字を上げる（Hub が起動のときに作り直す）
let OUT = ASSETS_DIR;
await import("../runtime/yein-assets.js"); // 絵を描く所は、ゲームが読む部品（/yein-assets.js）と同じもの
const { svg } = globalThis.YeinAssets;
export function buildAssets(outDir = ASSETS_DIR) {
OUT = outDir;
const write = (rel, text) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
fs.rmSync(OUT, { recursive: true, force: true });
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
let n = 0;
for (const s of "shdc") for (const r of RANKS) { write(`cards/${s}${r}.svg`, svg.card(s + r)); write(`cards/small-${s}${r}.svg`, svg.card(s + r, { small: true })); n++; }
for (const j of ["joker-red", "joker-black"]) { write(`cards/${j}.svg`, svg.card(j)); write(`cards/small-${j}.svg`, svg.card(j, { small: true })); }
for (const c of ["pink", "navy", "green"]) write(`cards/back-${c}.svg`, svg.back(c));
for (let i = 1; i <= 6; i++) write(`dice/d${i}.svg`, svg.die(i));
for (const v of [1, 5, 10, 50, 100, 500, 1000, 5000]) write(`chips/chip-${v}.svg`, svg.chip(v));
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
return { cards: n * 2 + 7, dice: 6, chips: 8 };
}
// Hub・MCP が起動のときに呼ぶ。素材がまだ無い・古いときだけ作る
export function ensureAssets() {
  try { if (fs.readFileSync(path.join(ASSETS_DIR, ".version"), "utf8") === ASSETS_VERSION && fs.existsSync(path.join(ASSETS_DIR, "cards", "sA.svg"))) return false; } catch {}
  buildAssets(); return true;
}
if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) console.log(buildAssets());
