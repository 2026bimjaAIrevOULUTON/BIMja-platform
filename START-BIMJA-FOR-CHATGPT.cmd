@echo off
rem Connect ChatGPT: opens BIMja with the Connect ChatGPT panel (tunnel ID and key are typed there). See docs\CHATGPT.md.
rem The terminal route still works: node plugin\chatgpt\start.mjs
where node >nul 2>nul || (echo Node.js 20 or later is needed: https://nodejs.org & pause & exit /b 1)
if not exist "%~dp0node_modules\ws" (echo Installing packages, once... & pushd "%~dp0" & call npm ci & popd)
node "%~dp0plugin\chatgpt\connect.mjs" %*
pause
