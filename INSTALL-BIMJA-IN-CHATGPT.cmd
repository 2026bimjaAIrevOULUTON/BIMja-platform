@echo off
rem BIMja in the ChatGPT desktop app (a local server, no tunnel): shows the values for the app's form for this folder,
rem writes them to CHATGPT-DESKTOP-VALUES.txt, and asks before it adds the entry by itself. See README-FIRST.txt (package) or docs\CHATGPT.md (repository).
rem In an unzipped package this needs nothing installed: Node.js is in tools\node.
setlocal
set "NODE=%~dp0tools\node\node.exe"
if not exist "%NODE%" (where node >nul 2>nul && set "NODE=node")
if not exist "%NODE%" if not "%NODE%"=="node" (echo Node.js 20 or later is needed: https://nodejs.org & pause & exit /b 1)
"%NODE%" "%~dp0plugin\chatgpt\install-local.mjs" %*
pause
