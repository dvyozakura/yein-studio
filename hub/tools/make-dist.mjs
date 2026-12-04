// yein Hub を「Node.js を入れなくても動く zip」にする。
//   node hub/tools/make-dist.mjs            → dist/yein-hub-win-x64.zip を作る
//   node hub/tools/make-dist.mjs --publish  → 作って、倉庫の「受け取り口」（data/depot/downloads）にも置く
// zip の中身: node.exe（いま動いている Node.js の写し）+ hub フォルダ + 起動用の bat。
// ・Windows で動かすと、その PC の node.exe を入れる。ほかの OS では --node <node.exe の場所> で渡す。
// ・入れないもの: テスト・できあがった素材（assets。起動のたびに作る）・プロジェクト・設定。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipFiles } from "../lib/zip.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HUB = path.join(HERE, "..");
const ROOT = path.join(HUB, "..");
const SKIP_DIRS = new Set(["tests", "assets", "vendor", "node_modules"]);

export function collectHubFiles() {
  const out = [];
  const walk = (dir, rel) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (d.name.startsWith(".") || d.name.endsWith("~")) continue;
      const r = rel ? rel + "/" + d.name : d.name;
      if (d.isDirectory()) { if (!rel && SKIP_DIRS.has(d.name)) continue; walk(path.join(dir, d.name), r); }
      else if (d.isFile() && d.name !== "make-dist.mjs") out.push(r);
    }
  };
  walk(HUB, "");
  return out;
}

const BAT = `@echo off\r
chcp 65001 >nul\r
cd /d "%~dp0"\r
if not exist "%~dp0node.exe" (\r
  echo node.exe が見つかりません。zip を全部ひらいてから、もう一度ためしてください。\r
  pause\r
  exit /b 1\r
)\r
"%~dp0node.exe" hub\\hub.mjs\r
pause\r
`;
const readme = (version, nodeVersion) => `yein Hub ${version}\r
\r
yein（https://yein.jp）のゲームを作るための道具です。\r
\r
■ 使い方\r
1. この zip を、好きなフォルダに全部ひらきます（zip の中から直接は動きません）。\r
2. 「start-hub.bat」をダブルクリックします。\r
3. ブラウザで Hub の画面が開きます。止めるときは、黒い窓を閉じます。\r
\r
はじめて動かすとき、Windows が「PC を保護しました」と出すことがあります。\r
「詳細情報」→「実行」で動きます。\r
\r
■ 作ったゲームの置き場\r
「ドキュメント」の中の「yein-projects」フォルダです。\r
\r
■ 入っているもの\r
・hub フォルダ … yein Hub 本体\r
・node.exe … Node.js ${nodeVersion}（https://nodejs.org）。Node.js の利用条件は https://github.com/nodejs/node/blob/main/LICENSE にあります。\r
`;

export function buildDist({ nodePath = null, version }) {
  const files = collectHubFiles();
  const entries = files.map((f) => ({ name: "yein-hub/hub/" + f, data: fs.readFileSync(path.join(HUB, f)) }));
  entries.push({ name: "yein-hub/start-hub.bat", data: Buffer.from(BAT, "utf8") });
  let nodeVersion = "（入っていません）";
  if (nodePath) {
    entries.push({ name: "yein-hub/node.exe", data: fs.readFileSync(nodePath) });
    nodeVersion = process.version;
    const lic = path.join(path.dirname(nodePath), "LICENSE");
    if (fs.existsSync(lic)) entries.push({ name: "yein-hub/NODE-LICENSE.txt", data: fs.readFileSync(lic) });
  }
  entries.push({ name: "yein-hub/README.txt", data: Buffer.from("﻿" + readme(version, nodeVersion), "utf8") });
  return { zip: zipFiles(entries), files: entries.length, withNode: !!nodePath };
}

const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const { VERSION } = await import("../hub.mjs");
  const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
  let nodePath = arg("--node") || (process.platform === "win32" ? process.execPath : null);
  if (nodePath && !/node\.exe$/i.test(nodePath)) { console.error("--node には、Windows 用の node.exe の場所を渡してください"); process.exit(1); }
  if (nodePath && !fs.existsSync(nodePath)) { console.error("node.exe が見つかりません: " + nodePath); process.exit(1); }
  const r = buildDist({ nodePath, version: VERSION });
  const outDir = path.join(ROOT, "dist"); fs.mkdirSync(outDir, { recursive: true });
  const name = r.withNode ? "yein-hub-win-x64.zip" : "yein-hub-no-node.zip";
  const out = path.join(outDir, name);
  fs.writeFileSync(out, r.zip);
  fs.writeFileSync(path.join(outDir, "yein-hub.json"), JSON.stringify({ version: VERSION, file: name, bytes: r.zip.length, node: r.withNode ? process.version : null, at: new Date().toISOString() }, null, 2) + "\n");
  console.log(`できました: ${out}`);
  console.log(`  ${r.files}個・${(r.zip.length / 1024 / 1024).toFixed(1)}MB・${r.withNode ? "Node.js 入り（入れなくても動きます）" : "Node.js なし（使う人が Node.js を入れる必要があります）"}`);
  if (process.argv.includes("--publish")) {
    if (!r.withNode) { console.error("Node.js 入りの zip だけ、受け取り口に置けます"); process.exit(1); }
    const dl = path.join(process.env.DATA_DIR ? path.join(process.env.DATA_DIR, "depot") : path.join(ROOT, "data", "depot"), "downloads");
    fs.mkdirSync(dl, { recursive: true });
    fs.copyFileSync(out, path.join(dl, name)); fs.copyFileSync(path.join(outDir, "yein-hub.json"), path.join(dl, "yein-hub.json"));
    console.log(`倉庫の受け取り口にも置きました: ${dl}`);
  }
}
