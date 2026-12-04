@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem yein Hub を配る zip を作り、倉庫の受け取り口（dev.yein.jp の /download）に置く
node hub\tools\make-dist.mjs --publish
pause
