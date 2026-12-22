@echo off
rem Rig Forge viewer: opens http://localhost:8480/ and starts the server first if nothing is on that port.
cd /d "%~dp0"
curl -s -o nul http://localhost:8480/ && goto open
start "Rig Forge viewer" /min node server.js
for /l %%i in (1,1,30) do (
  curl -s -o nul http://localhost:8480/ && goto open
  timeout /t 1 /nobreak >nul
)
echo The Rig Forge viewer did not start on port 8480.
pause
exit /b 1
:open
start "" http://localhost:8480/
