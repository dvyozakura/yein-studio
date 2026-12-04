#!/bin/bash
# Go 版の Hub を作る。
#   bash hub/go/build.sh          テスト用（Linux）と Windows 用・Mac 用の全部
#   bash hub/go/build.sh test     テスト用だけ（hub/go/bin/yein-hub）
# 1) 素材の絵を作る（Node.js）  2) 画面などを web/ に写す  3) コンパイル
# ひな形・見本・MCP の説明は hub/go/data/ にある（exe の中に入る）
set -e
cd "$(dirname "$0")"
HUB="$(cd .. && pwd)"
node "$HUB/tools/make-assets.mjs" >/dev/null
node -e '
const fs=require("fs"),path=require("path");const hub=process.argv[1];
fs.rmSync("web",{recursive:true,force:true});
for(const d of ["public","runtime","engine","templates","assets"])fs.cpSync(path.join(hub,d),path.join("web",d),{recursive:true});
' "$HUB"
gofmt -l . | grep . && { echo "gofmt が必要です"; exit 1; } || true
go vet ./...
mkdir -p bin
go build -trimpath -o bin/yein-hub .
[ "$1" = "test" ] && { echo "できました: hub/go/bin/yein-hub"; exit 0; }
# Windows（コンソールの窓を出さない。アイコンと版の情報を付ける）
if command -v llvm-rc >/dev/null && command -v llvm-cvtres >/dev/null; then
  V="$(node -e 'console.log(require(process.argv[1]).version)' "$HUB/version.json")"; C="${V//./,},0"
  cat > hub.rc <<RC
1 ICON "$HUB/public/icon.ico"
1 VERSIONINFO
FILEVERSION $C
PRODUCTVERSION $C
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "041104B0"
    BEGIN
      VALUE "FileDescription", "yein Hub"
      VALUE "ProductName", "yein Hub"
      VALUE "FileVersion", "$V"
      VALUE "ProductVersion", "$V"
      VALUE "OriginalFilename", "yein-hub.exe"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x411, 1200
  END
END
RC
  llvm-rc /C 65001 /FO hub.res hub.rc && llvm-cvtres /machine:x64 /out:rsrc_windows_amd64.syso hub.res
  rm -f hub.rc hub.res
fi
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w -H=windowsgui" -o bin/yein-hub.exe .
rm -f rsrc_windows_amd64.syso
GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags "-s -w" -o bin/yein-hub-mac-arm64 .
GOOS=darwin GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o bin/yein-hub-mac-x64 .
# できたものを、配る場所へ写す（Windows 用はいちばん上のフォルダ。Mac 用は dist/bin。make-dist.mjs がここから zip を作る）
ROOT="$(cd "$HUB/.." && pwd)"
mkdir -p "$ROOT/dist/bin"
cp bin/yein-hub.exe "$ROOT/yein-hub.exe"
cp bin/yein-hub-mac-arm64 bin/yein-hub-mac-x64 "$ROOT/dist/bin/"
echo "できました: yein-hub.exe（Windows）・dist/bin/yein-hub-mac-arm64・dist/bin/yein-hub-mac-x64"
