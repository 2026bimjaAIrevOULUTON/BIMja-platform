@echo off
rem Starts BIMja with its ChatGPT connection: Settings, ChatGPT connection takes the tunnel ID and key. See README-FIRST.txt (package) or docs\CHATGPT.md (repository).
rem In an unzipped package (scripts\pack-office.mjs) this needs nothing installed: Node.js is in tools\node, the built app in dist.
rem The terminal route still works: node plugin\chatgpt\start.mjs
setlocal
set "NODE=%~dp0tools\node\node.exe"
if not exist "%NODE%" (where node >nul 2>nul && set "NODE=node")
if not exist "%NODE%" if not "%NODE%"=="node" (echo Node.js 20 or later is needed: https://nodejs.org & pause & exit /b 1)
if not exist "%~dp0node_modules\ws" (
  where npm >nul 2>nul || (echo The packages are missing and npm was not found. Use the packaged folder, or install Node.js 20 or later: https://nodejs.org & pause & exit /b 1)
  echo Installing packages, once... & pushd "%~dp0" & call npm ci & popd
)
"%NODE%" "%~dp0plugin\chatgpt\connect.mjs" %*
pause
