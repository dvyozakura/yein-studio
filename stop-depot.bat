@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem 裏で動いている yein開発ポータルを止める（start-depot.bat が覚えた番号のものだけ）
if not exist Logs\depot.pid (
  echo 動いている yein開発ポータルは、見つかりませんでした。
  timeout /t 4 >nul
  exit /b 0
)
set /p DEPOT_PID=<Logs\depot.pid
tasklist /FI "PID eq %DEPOT_PID%" /FI "IMAGENAME eq node.exe" 2>nul | find "node.exe" >nul
if errorlevel 1 (
  echo もう止まっています。
) else (
  taskkill /PID %DEPOT_PID% /F >nul
  echo yein開発ポータルを止めました。
)
del Logs\depot.pid
timeout /t 4 >nul
