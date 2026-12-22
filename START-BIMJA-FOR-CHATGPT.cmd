@echo off
rem Start BIMja for ChatGPT: the BIMja platform and the rendering app behind OpenAI's Secure MCP Tunnel. See docs\CHATGPT.md.
where node >nul 2>nul || (echo Node.js 20 or later is needed: https://nodejs.org & pause & exit /b 1)
node "%~dp0plugin\chatgpt\start.mjs" %*
pause
