@echo off
title Restaurant POS Server (Keep Window Open)
cd /d "%~dp0"

echo ==================================================
echo   Starting Restaurant POS System (3 Servers)
echo ==================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ is not installed. Please install Node.js LTS from https://nodejs.org
  pause
  exit /b 1
)

if not exist ".env" (
  echo [SETUP] Creating .env with a secure random JWT_SECRET...
  for /f "delims=" %%S in ('node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"') do set GEN_SECRET=%%S
  > .env echo JWT_SECRET=%GEN_SECRET%
  >> .env echo PORT=3001
  >> .env echo KDS_PORT=3002
  >> .env echo SERVER_APP_PORT=3003
)

echo [CLEAN] Freeing ports 3001, 3002, 3003 if busy...
node kill-ports.js 3001 3002 3003 >nul 2>nul

echo.
echo   Main POS ^& Admin : http://localhost:3001
echo   Kitchen (KDS)    : http://localhost:3002/kds-standalone
echo   Waiter App       : http://localhost:3003/server-standalone
echo.
echo   Tip: Replace "localhost" with this PC's Wi-Fi IPv4 address for tablets/phones.
echo   Keep this window OPEN while the restaurant is running.
echo ==================================================
echo.

node dev-server.js
pause
