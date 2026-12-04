@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem デスクトップに「yein Hub」のアイコンを作る
powershell -NoProfile -Command "$here = (Get-Location).Path; $s = (New-Object -ComObject WScript.Shell).CreateShortcut([IO.Path]::Combine([Environment]::GetFolderPath('Desktop'), 'yein Hub.lnk')); $exe = Join-Path $here 'yein-hub.exe'; if (Test-Path $exe) { $s.TargetPath = $exe; $s.IconLocation = $exe } else { $s.TargetPath = Join-Path $here 'start-hub.bat'; $s.IconLocation = Join-Path $here 'hub\public\icon.ico'; $s.WindowStyle = 7 }; $s.WorkingDirectory = $here; $s.Description = 'yein Hub'; $s.Save()"
if errorlevel 1 (
  echo アイコンを作れませんでした。
  pause
  exit /b 1
)
echo デスクトップに「yein Hub」のアイコンを作りました。
timeout /t 4 >nul
