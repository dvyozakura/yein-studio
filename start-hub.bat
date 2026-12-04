@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem yein Hub を起動する（yein-hub.exe をダブルクリックするのと同じ）。Hub の窓を閉じると、Hub も終わる
if not exist "%~dp0yein-hub.exe" (
  echo yein-hub.exe が見つかりません。
  pause
  exit /b 1
)
start "" "%~dp0yein-hub.exe"
