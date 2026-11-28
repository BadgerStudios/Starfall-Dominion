@echo off
rem Starfall: Dominion - one-time setup, then start, for the public alpha on this PC.
rem Right-click this file and choose "Run as administrator" the first time:
rem installing the Cloudflare tunnel service needs it.
rem
rem It checks Node.js, installs cloudflared if missing, builds the game if it
rem is not built, installs the tunnel service (asking for the token; the token
rem is never saved to a file), then starts the game server.
setlocal
cd /d "%~dp0.."

echo.
echo === 1 of 4: Node.js ===
where node >nul 2>nul
if errorlevel 1 goto :no_node
node -e "require('node:sqlite')" >nul 2>nul
if errorlevel 1 goto :old_node
node -v

echo.
echo === 2 of 4: game build ===
if exist dist\index.html if exist server\dist\server.mjs goto :built
echo Building the game. This takes a minute or two.
call npm install
if errorlevel 1 goto :build_failed
call npm run build
if errorlevel 1 goto :build_failed
call npm run server:build
if errorlevel 1 goto :build_failed
:built
echo Game build is in place.

echo.
echo === 3 of 4: Cloudflare tunnel ===
sc query cloudflared >nul 2>nul
if not errorlevel 1 goto :tunnel_done
where cloudflared >nul 2>nul
if not errorlevel 1 goto :have_cloudflared
echo cloudflared is not installed. Installing it with winget.
winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
if errorlevel 1 goto :no_cloudflared
echo.
echo cloudflared was installed. Close this window and run this file again
echo so Windows can find it.
pause
exit /b 0
:have_cloudflared
net session >nul 2>nul
if errorlevel 1 goto :need_admin
echo Paste the tunnel token from the Cloudflare dashboard. It is the long text
echo after "cloudflared.exe service install". It is not saved anywhere.
set /p TUNNEL_TOKEN=Token: 
if "%TUNNEL_TOKEN%"=="" goto :no_token
cloudflared service install %TUNNEL_TOKEN%
if errorlevel 1 goto :tunnel_failed
set TUNNEL_TOKEN=
:tunnel_done
echo Tunnel service is installed. It starts with Windows.

echo.
echo === 4 of 4: game server ===
echo In the Cloudflare dashboard, this tunnel needs a public hostname:
echo   starfall.badgerstudios.net  -^>  HTTP  localhost:8787
echo.
call "%~dp0start-public-alpha.bat"
exit /b 0

:no_node
echo Node.js was not found. Install Node.js 22.5 or newer from https://nodejs.org and run this again.
pause
exit /b 1
:old_node
echo This needs Node.js 22.5 or newer. Your version is:
node -v
pause
exit /b 1
:build_failed
echo The build failed. The lines above say why. Nothing else was changed.
pause
exit /b 1
:no_cloudflared
echo winget could not install cloudflared. Download it from
echo https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
echo then run this file again.
pause
exit /b 1
:need_admin
echo Installing the tunnel service needs administrator rights.
echo Close this window, right-click setup-alpha.bat and choose "Run as administrator".
pause
exit /b 1
:no_token
echo No token was entered. Nothing was installed.
pause
exit /b 1
:tunnel_failed
echo cloudflared could not install the service. The lines above say why.
pause
exit /b 1
