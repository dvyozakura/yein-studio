// 提出前チェック（倉庫が、受け取った投稿を確かめるときに使う）。Hub（Go）の hub/go/checks.go と同じ規則。片方を変えたら、もう片方も合わせる。
// 返すのは [{ level: "error" | "warn", text, file? }]。error があるとリリースを作れない。
import fs from "node:fs";
import path from "node:path";

export const ALLOWED_EXT = ["html", "js", "css", "json", "png", "jpg", "jpeg", "webp", "gif", "svg", "mp3", "ogg", "wav", "woff2", "woff", "ttf", "txt", "md"];
export const LIMITS = { totalBytes: 100 * 1024 * 1024, files: 2000, scanBytes: 2 * 1024 * 1024 };
const TEXT_EXT = new Set(["html", "js", "css"]);
const str = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const mb = (n) => (n / 1024 / 1024).toFixed(1) + "MB";

// files: [{ path, size }]（フォルダは入れない）。read(path) → Buffer
export function checkProject({ files, read, limitBytes = LIMITS.totalBytes }) {
  const out = [];
  const add = (level, text, file) => out.push(file ? { level, text, file } : { level, text });
  const has = (p) => files.some((f) => f.path === p);
  // --- game.json ---
  let g = null;
  if (!has("game.json")) add("error", "game.json がありません");
  else { try { g = JSON.parse(read("game.json").toString("utf8")); if (!g || typeof g !== "object" || Array.isArray(g)) throw new Error("形が正しくありません"); } catch (e) { g = null; add("error", "game.json の書き方が正しくありません（" + String(e.message).slice(0, 80) + "）", "game.json"); } }
  let entry = "index.html";
  if (g) {
    if (!str(g.name, 60)) add("error", "ゲームの名前がありません", "game.json");
    if (!str(g.description, 200)) add("warn", "一言の説明がありません（ロビーの一覧に出ます）", "game.json");
    if (!str(g.icon, 8)) add("warn", "アイコンの絵文字がありません", "game.json");
    const lo = Number(g.minPlayers), hi = Number(g.maxPlayers);
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 1 || hi > 16 || lo > hi) add("error", "人数が正しくありません（1〜16人、少ないほう ≦ 多いほう）", "game.json");
    if (typeof g.entry === "string" && g.entry) entry = g.entry;
    const a = g.author;
    if (!(a && typeof a === "object" ? str(a.name, 40) || str(a.id, 40) : typeof a === "string" && a)) add("warn", "作者が入っていません", "game.json");
    if (typeof g.iconImage === "string" && g.iconImage && !has(g.iconImage)) add("warn", `アイコンの画像（${g.iconImage}）が見つかりません`, "game.json");
  }
  // --- ファイルの種類・大きさ ---
  let total = 0;
  for (const f of files) {
    total += f.size;
    const base = f.path.split("/").pop();
    const ext = base.includes(".") ? base.split(".").pop().toLowerCase() : "";
    if (base === "server.mjs") add("error", "server.mjs は投稿できません（サーバーで動くプログラムは受け付けていません）", f.path);
    else if (!ALLOWED_EXT.includes(ext)) add("error", `この種類のファイルは投稿できません（.${ext || "拡張子なし"}）`, f.path);
  }
  if (total > limitBytes) add("error", `大きさが上限を超えています（${mb(total)} / 上限 ${mb(limitBytes)}）`);
  else if (total > limitBytes * 0.8) add("warn", `大きさが上限に近づいています（${mb(total)} / 上限 ${mb(limitBytes)}）`);
  if (files.length > LIMITS.files) add("warn", `ファイルが多すぎます（${files.length}個）。使っていないものを消してください`);
  // --- 本体と遊び方ページ ---
  const text = (p) => { try { const b = read(p); return b.length > LIMITS.scanBytes ? null : b.toString("utf8"); } catch { return null; } };
  if (!has(entry)) add("error", `ゲーム本体（${entry}）がありません`);
  else { const t = text(entry); if (t != null && !/\/yein-sdk\.js/.test(t)) add("warn", `${entry} が /yein-sdk.js を読み込んでいません`, entry); }
  if (!has("rule.html")) add("warn", "遊び方ページ（rule.html）がありません");
  else {
    const t = text("rule.html");
    if (t != null) {
      const miss = [[/\/rule-base\.css/, "/rule-base.css の読み込み"], [/class="rh"/, "上の帯（header.rh）"], [/<main class="rule"/, "本文の枠（main.rule）"], [/class="hero"/, "見出しの部分（.hero）"], [/class="play"/, "「このゲームで部屋を作る」ボタン（a.play）"]].filter(([re]) => !re.test(t)).map(([, n]) => n);
      if (miss.length) add("warn", "rule.html が標準の型とちがいます。足りないもの: " + miss.join("、"), "rule.html");
    }
  }
  // --- 中身の見回り（html・js・css）---
  const seen = { url: new Set(), dialog: new Set(), api: new Set() };
  for (const f of files) {
    const ext = f.path.split(".").pop().toLowerCase();
    if (!TEXT_EXT.has(ext)) continue;
    const t = text(f.path);
    if (t == null) continue;
    const body = t.replace(/https?:\/\/(www\.w3\.org|yein\.jp)\b[^\s"'`)]*/g, "");
    if (/(?:src|href)\s*=\s*["']?\s*(?:https?:)?\/\/|url\(\s*["']?\s*(?:https?:)?\/\/|@import\s+["']?\s*(?:https?:)?\/\/|\b(?:fetch|WebSocket|EventSource|importScripts|import)\s*\(\s*["'`](?:https?|wss?):\/\/|\bfrom\s+["'](?:https?:)?\/\//.test(body)) seen.url.add(f.path);
    if (ext !== "css" && /(?:^|[^\w.$])(?:window\.)?(?:alert|confirm|prompt)\s*\(/.test(t.replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1"))) seen.dialog.add(f.path);
    if (ext !== "css" && /\byein\.api\s*\(/.test(t)) seen.api.add(f.path);
  }
  for (const p of seen.url) add("warn", "外のサイトを読み込む・通信する書き方があります（素材はフォルダの中に入れ、外へは通信しないでください）", p);
  for (const p of seen.dialog) add("warn", "alert / confirm / prompt を使っています（yein の中では出ない・ボタンが押せなくなる端末があります）", p);
  for (const p of seen.api) add("warn", "yein.api（専用API）を使っています。投稿するゲームでは server.mjs が使えないので、動きません", p);
  return out;
}

// フォルダから（Hub・MCP 用）
export function checkDir(dir, files, limitBytes) {
  return checkProject({ files: files.filter((f) => !f.dir).map((f) => ({ path: f.path, size: f.size })), read: (p) => fs.readFileSync(path.join(dir, ...p.split("/"))), limitBytes });
}
