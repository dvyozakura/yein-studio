@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js が見つかりません。https://nodejs.org から入れてください。
  pause
  exit /b 1
)
echo yein の倉庫（dev.yein.jp）を起動します。止めるときは Ctrl+C。
echo 設定は .env に書きます（ADMIN_LOGIN / YEIN_GAMES_DIR / YEIN_URL / PORT_DEV / DATA_DIR）。
node depot\depot.mjs
pause
