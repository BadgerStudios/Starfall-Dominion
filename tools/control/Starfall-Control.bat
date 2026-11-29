@echo off
rem Opens Starfall Server Control: start, stop, restart, live console and admin tools.
cd /d "%~dp0..\.."
start "" /b npx --no-install electron tools\control\main.cjs
