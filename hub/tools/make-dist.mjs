// yein Hub を「Node.js を入れなくても動く zip」にする。
//   node hub/tools/make-dist.mjs            → dist/yein-hub-win-x64.zip（Windows 用）と dist/yein-hub-mac.zip（Mac 用）を作る
//   node hub/tools/make-dist.mjs --publish  → 作って、倉庫の「受け取り口」（data/depot/downloads）にも置く
// zip の中身: node.exe（いま動いている Node.js の写し）+ hub フォルダ + 起動用の bat。
// ・Windows で動かすと、その PC の node.exe を入れる。ほかの OS では --node <node.exe の場所> で渡す。
// ・Mac 用には Node.js を入れない。起動用の start-hub.command が、Mac に Node.js 22 以上が無いときだけ、
//   公式サイト（nodejs.org）から受け取って、zip をひらいたフォルダの中（node フォルダ）に置く。受け取ったものは、公式の一覧（SHASUMS256.txt）と照らす。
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

// Mac 用の起動スクリプト。Node.js 22 以上があればそれを使い、無ければ公式サイトから受け取る
const COMMAND = `#!/bin/bash
cd "$(dirname "$0")" || exit 1
stop() { echo ""; echo "$1"; echo "Enter を押すと閉じます。"; read -r _; exit 1; }
NODE=""
if command -v node >/dev/null 2>&1 && [ "$(node -p 'Number(process.versions.node.split(".")[0]) >= 22 ? 1 : 0' 2>/dev/null)" = "1" ]; then NODE="node"
elif [ -x "./node/bin/node" ]; then NODE="./node/bin/node"
else
  echo "この Mac に Node.js 22 以上が無いので、公式サイト（nodejs.org）から受け取ります。少し待ってください…"
  case "$(uname -m)" in arm64) ARCH="arm64" ;; x86_64) ARCH="x64" ;; *) stop "この Mac の種類には対応していません。" ;; esac
  BASE="https://nodejs.org/dist/latest-v22.x"
  curl -fsSL -o node-sums.txt "$BASE/SHASUMS256.txt" || stop "nodejs.org につながりませんでした。ネットを確かめて、もう一度ためしてください。"
  LINE="$(grep -E "  node-v22\\.[0-9]+\\.[0-9]+-darwin-$ARCH\\.tar\\.gz$" node-sums.txt | head -n 1)"
  WANT="\${LINE%% *}"; FILE="\${LINE##* }"
  [ -n "$WANT" ] && [ -n "$FILE" ] || stop "Node.js の一覧を読めませんでした。"
  curl -fSL -o node.tar.gz "$BASE/$FILE" || stop "Node.js を受け取れませんでした。"
  GOT="$(shasum -a 256 node.tar.gz | cut -d ' ' -f 1)"
  if [ "$WANT" != "$GOT" ]; then stop "受け取った Node.js が、公式の一覧と合いませんでした。フォルダの中の node.tar.gz を消して、もう一度ためしてください。"; fi
  mkdir -p node && tar -xzf node.tar.gz -C node --strip-components=1 || stop "Node.js をひらけませんでした。"
  NODE="./node/bin/node"
fi
exec "$NODE" hub/hub.mjs
`;
const readmeMac = (version) => `yein Hub ${version}（Mac 用）

yein（https://yein.jp）のゲームを作るための道具です。

■ 使い方
1. この zip をひらきます（ダブルクリック）。
2. できた「yein-hub」フォルダの中の「start-hub.command」を、右クリック →「開く」で開きます。
   （はじめの1回は、ダブルクリックだと「開発元を確認できません」と出ます。右クリックから開いてください。）
3. ブラウザで Hub の画面が開きます。止めるときは、黒い窓を閉じます。

■ Node.js について
この Mac に Node.js 22 以上が入っていれば、それを使います。
入っていなければ、はじめの1回だけ、公式サイト（https://nodejs.org）から受け取って、このフォルダの中の「node」に置きます。
Mac のほかの場所は変えません。いらなくなったら、フォルダごと消せます。

■ 作ったゲームの置き場
「書類（Documents）」の中の「yein-projects」フォルダです。
`;
export function buildMacDist({ version }) {
  const entries = collectHubFiles().map((f) => ({ name: "yein-hub/hub/" + f, data: fs.readFileSync(path.join(HUB, f)) }));
  entries.push({ name: "yein-hub/start-hub.command", data: Buffer.from(COMMAND, "utf8"), mode: 0o755 });
  entries.push({ name: "yein-hub/README.txt", data: Buffer.from(readmeMac(version), "utf8") });
  return { zip: zipFiles(entries), files: entries.length };
}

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
  const mac = buildMacDist({ version: VERSION });
  fs.writeFileSync(path.join(outDir, "yein-hub-mac.zip"), mac.zip);
  const meta = JSON.parse(fs.readFileSync(path.join(outDir, "yein-hub.json"), "utf8")); meta.mac = { file: "yein-hub-mac.zip", bytes: mac.zip.length };
  fs.writeFileSync(path.join(outDir, "yein-hub.json"), JSON.stringify(meta, null, 2) + "\n");
  console.log(`できました: ${path.join(outDir, "yein-hub-mac.zip")}`);
  console.log(`  Mac 用・${mac.files}個・${(mac.zip.length / 1024).toFixed(0)}KB（Node.js は、無いときだけ Mac が公式サイトから受け取ります）`);
  console.log(`できました: ${out}`);
  console.log(`  ${r.files}個・${(r.zip.length / 1024 / 1024).toFixed(1)}MB・${r.withNode ? "Node.js 入り（入れなくても動きます）" : "Node.js なし（使う人が Node.js を入れる必要があります）"}`);
  if (process.argv.includes("--publish")) {
    if (!r.withNode) { console.error("Node.js 入りの zip だけ、受け取り口に置けます"); process.exit(1); }
    const dl = path.join(process.env.DATA_DIR ? path.join(process.env.DATA_DIR, "depot") : path.join(ROOT, "data", "depot"), "downloads");
    fs.mkdirSync(dl, { recursive: true });
    fs.copyFileSync(out, path.join(dl, name)); fs.copyFileSync(path.join(outDir, "yein-hub-mac.zip"), path.join(dl, "yein-hub-mac.zip")); fs.copyFileSync(path.join(outDir, "yein-hub.json"), path.join(dl, "yein-hub.json"));
    console.log(`倉庫の受け取り口にも置きました: ${dl}`);
  }
}
