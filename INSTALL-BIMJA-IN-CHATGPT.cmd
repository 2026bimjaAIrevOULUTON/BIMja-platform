@echo off
rem BIMja in the ChatGPT desktop app: registers the local MCP server and installs packages on first run. See docs\CHATGPT.md.
where node >nul 2>nul || (echo Node.js 20 or later is needed: https://nodejs.org & pause & exit /b 1)
node "%~dp0plugin\chatgpt\install-local.mjs" %*
pause
