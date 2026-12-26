@echo off
cd /d "%~dp0"
title Muchuan local server
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install the LTS version from https://nodejs.org then run this file again.
  pause
  exit /b 1
)
node -e "process.exit(+process.versions.node.split(String.fromCharCode(46))[0]>=22?0:1)"
if errorlevel 1 (
  echo Node.js 22 or newer is required. Update it from https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules\wrangler (
  echo First run: installing, please wait...
  call npm install
  if errorlevel 1 (
    echo Install failed. Check the network and try again.
    pause
    exit /b 1
  )
)
echo.
echo Open http://localhost:8787 when "Ready" appears.
echo Keep this window open. Press Ctrl+C to stop.
echo.
start "" /min cmd /c "ping -n 11 127.0.0.1 >nul & start http://localhost:8787/"
call npx wrangler dev -c wrangler.local.toml --port 8787
pause
