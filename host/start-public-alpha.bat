@echo off
rem Starfall: Dominion - PUBLIC ALPHA server, for use behind a tunnel or reverse proxy.
rem Same as start-alpha.bat, plus an account cap and proxy-aware sign-up limits.
rem Never run this without a tunnel or proxy in front: TRUST_PROXY believes forwarded-address headers.
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 22.5 or newer from https://nodejs.org and run this again.
  pause
  exit /b 1
)
node -e "require('node:sqlite')" >nul 2>nul
if errorlevel 1 (
  echo This needs Node.js 22.5 or newer. Your version is:
  node -v
  pause
  exit /b 1
)
if not exist data mkdir data
set PORT=8787
set DATA_FILE=data\alpha.db
set CLIENT_DIR=dist
set TRUST_PROXY=1
if not defined MAX_ACCOUNTS set MAX_ACCOUNTS=100
set ADMIN_TOKEN=
if exist data\admin-token.txt set /p ADMIN_TOKEN=<data\admin-token.txt
echo.
echo   Starfall PUBLIC ALPHA is starting on port 8787, capped at %MAX_ACCOUNTS% accounts.
echo   Point your tunnel or proxy for starfall.badgerstudios.net at http://localhost:8787
echo   Player data file:  %DATA_FILE%
echo.
node --no-warnings server\dist\server.mjs
pause
