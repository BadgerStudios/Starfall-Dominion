@echo off
rem Starfall: Dominion - BETA server. Double-click to start, close the window to stop.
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
set PORT=8788
set DATA_FILE=data\beta.db
set CLIENT_DIR=dist
set ADMIN_TOKEN=
rem Total accounts this server will take. 0 means no cap.
if not defined MAX_ACCOUNTS set MAX_ACCOUNTS=0
if exist data\admin-token.txt set /p ADMIN_TOKEN=<data\admin-token.txt
echo.
echo   Starfall BETA is starting.
echo   On this PC:        http://localhost:8788
echo   On your network:   http://YOUR-PC-ADDRESS:8788
echo   Player data file:  %DATA_FILE%
echo.
node --no-warnings server\dist\server.mjs
pause
