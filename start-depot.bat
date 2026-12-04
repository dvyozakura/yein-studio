@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js が見つかりません。https://nodejs.org から入れてください。
  pause
  exit /b 1
)
if not exist Logs mkdir Logs
rem yein開発ポータル（dev.yein.jp）を、窓を出さずに裏で動かす。止めるときは stop-depot.bat
rem 設定は .env に書く（ADMIN_LOGIN / YEIN_GAMES_DIR / YEIN_URL / PORT_DEV / DATA_DIR）
powershell -NoProfile -Command "$p = Start-Process -FilePath node -ArgumentList 'depot\depot.mjs' -WindowStyle Hidden -RedirectStandardOutput 'Logs\depot.log' -RedirectStandardError 'Logs\depot-error.log' -PassThru; Start-Sleep -Seconds 2; if ($p.HasExited) { exit 1 }; Set-Content -Path 'Logs\depot.pid' -Value $p.Id"
if errorlevel 1 (
  echo 起動できませんでした。もう動いているか、設定がまちがっているかもしれません。
  echo くわしくは Logs\depot-error.log を見てください。
  type Logs\depot-error.log
  pause
  exit /b 1
)
echo yein開発ポータルを、裏で動かしました。この窓は閉じてかまいません。
echo 止めるときは stop-depot.bat、様子は Logs\depot.log で見られます。
timeout /t 5 >nul
