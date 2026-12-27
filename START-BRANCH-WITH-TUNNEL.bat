@echo off
setlocal enabledelayedexpansion
title Naume RMS and POS - Local Branch + Cloudflare Tunnel
cd /d "%~dp0"

echo ==================================================
echo   Naume RMS and POS - Option 3 (Local + Tunnel)
echo ==================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 22+ is not installed. Install LTS from https://nodejs.org
  pause
  exit /b 1
)

if not exist "dist\main\db.js" (
  echo [ERROR] Backend build missing ^(dist\main\db.js^). Run "npm run build" first.
  pause
  exit /b 1
)

if not exist ".env" (
  echo [SETUP] Creating .env with a secure random JWT_SECRET...
  for /f "delims=" %%S in ('node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"') do set GEN_SECRET=%%S
  > .env echo JWT_SECRET=!GEN_SECRET!
  >> .env echo PORT=3001
  >> .env echo KDS_PORT=3002
  >> .env echo SERVER_APP_PORT=3003
)

echo [CLEAN] Freeing ports 3001, 3002, 3003 if busy...
node kill-ports.js 3001 3002 3003 >nul 2>nul

set LAN_IP=localhost
for /f "usebackq delims=" %%I in (`node -e "const os=require('os');const skip=['loopback','vethernet','wsl','hyper-v'];let ip='localhost';for(const e of Object.entries(os.networkInterfaces())){if(skip.some(s=>e[0].toLowerCase().includes(s)))continue;for(const a of (e[1]?e[1]:[])){if(a.family==='IPv4'){if(!a.internal){if(!a.address.startsWith('169.254.')){ip=a.address;break;}}}}if(ip!=='localhost')break;}console.log(ip);"`) do set LAN_IP=%%I

echo.
echo   THIS PC (Complete first-run setup HERE on localhost):
echo     POS ^& Admin  : http://localhost:3001
echo     Kitchen KDS  : http://localhost:3002/kds-standalone
echo     Waiter App   : http://localhost:3003/server-standalone
echo.
echo   ANDROID TABLETS ^(same shop Wi-Fi, works offline^):
echo     POS ^& Admin  : http://!LAN_IP!:3001
echo     Kitchen KDS  : http://!LAN_IP!:3002/kds-standalone
echo     Waiter App   : http://!LAN_IP!:3003/server-standalone
echo.

where cloudflared >nul 2>nul
if errorlevel 1 (
  echo   [INFO] cloudflared is not installed yet.
  echo   Run SETUP-CLOUDFLARE-TUNNEL.bat to enable remote HTTPS URLs.
  echo   Starting local POS servers only...
  echo ==================================================
  node dev-server.js
  pause
  exit /b 0
)

start "Naume POS Server (Keep Open)" cmd /k "cd /d ""%~dp0"" && node dev-server.js"
timeout /t 4 /nobreak >nul

if exist "cloudflared-tunnel.txt" (
  set /p TUNNEL_NAME=<cloudflared-tunnel.txt
  echo   [TUNNEL] Starting permanent Named Tunnel: !TUNNEL_NAME!
  echo   Keep BOTH windows open during business hours.
  echo ==================================================
  cloudflared tunnel run "!TUNNEL_NAME!"
) else (
  echo   [TUNNEL] Starting FREE Quick Tunnel ^(URL changes on restart^)...
  echo   Look below for the https://....trycloudflare.com link.
  echo   For a permanent link ^(branch1.client.in^), run SETUP-CLOUDFLARE-TUNNEL.bat
  echo ==================================================
  cloudflared tunnel --url http://localhost:3001
)

pause
