// yein Hub を配る zip を作る。中身は「yein-hub.exe ひとつ」（Go で作った Hub。Node.js は要らない）。
//   node hub/tools/make-dist.mjs            → dist/yein-hub-win-x64.zip（Windows 用）と dist/yein-hub-mac.zip（Mac 用）を作る
//   node hub/tools/make-dist.mjs --publish  → 作って、倉庫の「受け取り口」（data/depot/downloads）にも置く
// もとになるもの（bash hub/go/build.sh で作る）:
//   ・Windows 用: いちばん上のフォルダの yein-hub.exe
//   ・Mac 用:     dist/bin/yein-hub-mac-arm64 と dist/bin/yein-hub-mac-x64（無ければ、Mac 用の zip は作らない）
// 画面・エンジン・ひな形・素材は、exe の中に入っている。zip には、プロジェクトや設定は入らない。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipFiles } from "../../depot/lib/zip.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HUB = path.join(HERE, "..");
const ROOT = path.join(HUB, "..");
export const WIN_EXE = path.join(ROOT, "yein-hub.exe");
export const MAC_BINS = { arm64: path.join(ROOT, "dist", "bin", "yein-hub-mac-arm64"), x64: path.join(ROOT, "dist", "bin", "yein-hub-mac-x64") };

const readme = (version) => `yein Hub ${version}\r
\r
yein（https://yein.jp）のゲームを作るための道具です。\r
\r
■ 使い方\r
1. この zip を、好きなフォルダに全部ひらきます（zip の中から直接は動きません）。\r
2. 「yein-hub.exe」をダブルクリックします。yein Hub の窓が開きます。\r
3. 終わるときは、その窓を閉じます。\r
\r
ほかに入れるものはありません（Node.js なども要りません）。\r
「make-shortcut.bat」を押すと、デスクトップに「yein Hub」のアイコンができます。\r
窓は、パソコンに入っている Edge（または Chrome）の「アプリの窓」で開きます。\r
\r
はじめて動かすとき、Windows が「PC を保護しました」と出すことがあります。\r
「詳細情報」→「実行」で動きます。\r
\r
■ 作ったゲームの置き場\r
「ドキュメント」の中の「yein-projects」フォルダです。\r
\r
■ AI（Claude など）から使う\r
yein Hub の「ヘルプ」→「AI とつなぐ」に、書き方が出ます。\r
\r
■ うまく動かないとき\r
記録は %LOCALAPPDATA%\\yein-hub\\hub.log にあります。\r
`;

// Mac 用の起動スクリプト。Mac の種類（Apple シリコン / Intel）に合うほうを動かす
const COMMAND = `#!/bin/bash
cd "$(dirname "$0")" || exit 1
stop() { echo ""; echo "$1"; echo "Enter を押すと閉じます。"; read -r _; exit 1; }
case "$(uname -m)" in arm64) BIN="bin/yein-hub-arm64" ;; x86_64) BIN="bin/yein-hub-x64" ;; *) stop "この Mac の種類には対応していません。" ;; esac
[ -f "$BIN" ] || stop "yein Hub の本体が見つかりません。zip を全部ひらいてから、もう一度ためしてください。"
chmod +x "$BIN" 2>/dev/null
# インターネットから受け取ったものに付く「しるし」を外す（このフォルダの中の、yein Hub の本体だけ）
xattr -d com.apple.quarantine "$BIN" 2>/dev/null
exec "./$BIN"
`;
const readmeMac = (version) => `yein Hub ${version}（Mac 用）

yein（https://yein.jp）のゲームを作るための道具です。

■ 使い方
1. この zip をひらきます（ダブルクリック）。
2. できた「yein-hub」フォルダの中の「start-hub.command」を、右クリック →「開く」で開きます。
   （はじめの1回は、ダブルクリックだと「開発元を確認できません」と出ます。右クリックから開いてください。）
3. yein Hub の窓が開きます（Chrome か Edge が入っているとき。無ければ、ふだんのブラウザで開きます）。
   終わるときは、その窓を閉じます。

ほかに入れるものはありません（Node.js なども要りません）。

■ 作ったゲームの置き場
「書類（Documents）」の中の「yein-projects」フォルダです。
`;
// Mac 用の zip。bins = { arm64: Buffer, x64: Buffer }（無ければ、置いてあるものを読む。それも無ければ null を返す）
export function buildMacDist({ version, bins = null }) {
  if (!bins) { if (!fs.existsSync(MAC_BINS.arm64) || !fs.existsSync(MAC_BINS.x64)) return null; bins = { arm64: fs.readFileSync(MAC_BINS.arm64), x64: fs.readFileSync(MAC_BINS.x64) }; }
  const entries = [
    { name: "yein-hub/start-hub.command", data: Buffer.from(COMMAND, "utf8"), mode: 0o755 },
    { name: "yein-hub/bin/yein-hub-arm64", data: bins.arm64, mode: 0o755 },
    { name: "yein-hub/bin/yein-hub-x64", data: bins.x64, mode: 0o755 },
    { name: "yein-hub/README.txt", data: Buffer.from(readmeMac(version), "utf8") },
  ];
  return { zip: zipFiles(entries), files: entries.length };
}
// Windows 用の zip。exe = Buffer（無ければ、いちばん上の yein-hub.exe を読む。それも無ければ null を返す）
export function buildDist({ version, exe = null }) {
  if (!exe) { if (!fs.existsSync(WIN_EXE)) return null; exe = fs.readFileSync(WIN_EXE); }
  const entries = [
    { name: "yein-hub/yein-hub.exe", data: exe },
    { name: "yein-hub/make-shortcut.bat", data: fs.readFileSync(path.join(ROOT, "make-shortcut.bat")) }, // デスクトップにアイコンを作る
    { name: "yein-hub/README.txt", data: Buffer.from("﻿" + readme(version), "utf8") },
  ];
  return { zip: zipFiles(entries), files: entries.length };
}

const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const VERSION = JSON.parse(fs.readFileSync(path.join(HUB, "version.json"), "utf8")).version;
  const r = buildDist({ version: VERSION });
  if (!r) { console.error("yein-hub.exe が見つかりません（いちばん上のフォルダに置いてください）"); process.exit(1); }
  const outDir = path.join(ROOT, "dist"); fs.mkdirSync(outDir, { recursive: true });
  const name = "yein-hub-win-x64.zip", out = path.join(outDir, name);
  fs.writeFileSync(out, r.zip);
  const meta = { version: VERSION, file: name, bytes: r.zip.length, at: new Date().toISOString() };
  console.log(`できました: ${out}`);
  console.log(`  Windows 用・${(r.zip.length / 1024 / 1024).toFixed(1)}MB（yein-hub.exe ひとつで動きます）`);
  const mac = buildMacDist({ version: VERSION });
  if (mac) {
    fs.writeFileSync(path.join(outDir, "yein-hub-mac.zip"), mac.zip); meta.mac = { file: "yein-hub-mac.zip", bytes: mac.zip.length };
    console.log(`できました: ${path.join(outDir, "yein-hub-mac.zip")}`);
    console.log(`  Mac 用・${(mac.zip.length / 1024 / 1024).toFixed(1)}MB`);
  } else console.log("Mac 用の本体（dist/bin/yein-hub-mac-arm64・x64）が無いので、Mac 用の zip は作りませんでした");
  fs.writeFileSync(path.join(outDir, "yein-hub.json"), JSON.stringify(meta, null, 2) + "\n");
  if (process.argv.includes("--publish")) {
    const dl = path.join(process.env.DATA_DIR ? path.join(process.env.DATA_DIR, "depot") : path.join(ROOT, "data", "depot"), "downloads");
    fs.mkdirSync(dl, { recursive: true });
    fs.copyFileSync(out, path.join(dl, name)); fs.copyFileSync(path.join(outDir, "yein-hub.json"), path.join(dl, "yein-hub.json"));
    if (mac) fs.copyFileSync(path.join(outDir, "yein-hub-mac.zip"), path.join(dl, "yein-hub-mac.zip"));
    console.log(`倉庫の受け取り口にも置きました: ${dl}`);
  }
}
