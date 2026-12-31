@echo off
chcp 65001 >nul
title KUKARE.KO 13337
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node "%~dp0server.js" --open
if errorlevel 2 goto local
if errorlevel 1 pause
exit /b
:nonode
echo.
echo   Node.js not found. Network play needs it: https://nodejs.org
:local
echo   Opening the game without the server...
start "" "%~dp0index.html"
pause
