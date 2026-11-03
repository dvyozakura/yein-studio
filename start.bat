@echo off
rem Production start for dev.yein.jp (127.0.0.1:1001) and play-dev.yein.jp (127.0.0.1:1002).
rem server\main.mjs reads .env itself. Run this by hand (double-click) - never from automated jobs.
cd /d "%~dp0"
if not exist ".env" (
  echo [start.bat] .env not found. Copy .env.example to .env and fill it in. See Docs\SETUP.md
  pause
  exit /b 1
)
set YEIN_START_BAT=1
set PORT_DEV=1001
set PORT_PLAY=1002
if not exist Logs mkdir Logs
echo [start.bat] starting yein-dev on 127.0.0.1:1001 (dev) and 127.0.0.1:1002 (play). Ctrl+C to stop.
node server\main.mjs
echo [start.bat] server stopped (exit code %errorlevel%).
pause
