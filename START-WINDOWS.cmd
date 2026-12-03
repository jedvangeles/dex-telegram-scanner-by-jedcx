@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto missing
rem the packaged server opens the browser after it starts -jedcx
node local\server.mjs --open
if errorlevel 1 pause
exit /b
:missing
echo Install Node.js 24 or newer to run this app, then open this file again.
pause
exit /b 1


