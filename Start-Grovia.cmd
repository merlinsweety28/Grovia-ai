@echo off
setlocal
set "GROVIA_DIR=%~dp0"

curl.exe --silent --fail http://127.0.0.1:5000/ | findstr /C:"Grovia Backend is Running!" >nul
if errorlevel 1 start "Grovia backend" cmd /k "cd /d ""%GROVIA_DIR%"" && npm run server"

start "Grovia frontend" cmd /k "cd /d ""%GROVIA_DIR%"" && npm run dev -- --bypass-lock"
endlocal
