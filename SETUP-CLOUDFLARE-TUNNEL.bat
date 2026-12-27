@echo off
setlocal enabledelayedexpansion
title Setup Cloudflare Tunnel (Free Remote HTTPS)
cd /d "%~dp0"

echo ==================================================
echo   Cloudflare Tunnel Setup - Naume RMS and POS
echo ==================================================
echo.

where cloudflared >nul 2>nul
if errorlevel 1 (
  echo [1/3] Installing cloudflared via winget...
  where winget >nul 2>nul
  if errorlevel 1 (
    echo [ERROR] winget not found. Download cloudflared manually from:
    echo   https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
    pause
    exit /b 1
  )
  winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
  if errorlevel 1 (
    echo [ERROR] Install failed. Try running this file as Administrator.
    pause
    exit /b 1
  )
  echo [OK] Installed. Close and re-open this window so PATH refreshes.
  pause
  exit /b 0
)

echo [OK] cloudflared is already installed:
cloudflared --version
echo.
echo Choose setup mode:
echo   1^) Quick Free Tunnel ^(instant test URL - changes every restart^)
echo   2^) Permanent Named Tunnel ^(needs your domain on free Cloudflare DNS^)
echo.
set /p MODE="Enter 1 or 2: "

if "%MODE%"=="1" (
  if exist "cloudflared-tunnel.txt" del /q "cloudflared-tunnel.txt"
  echo.
  echo [OK] Ready! Double-click START-BRANCH-WITH-TUNNEL.bat to start POS + Quick Tunnel.
  pause
  exit /b 0
)

if "%MODE%"=="2" (
  echo.
  set /p TNAME="Enter tunnel name ^(e.g. naume-branch1 or naume-branch2^): "
  set /p HOSTNAME="Enter permanent subdomain ^(e.g. branch1.yourclient.in^): "
  if "!TNAME!"=="" (
    echo [ERROR] Tunnel name cannot be empty.
    pause
    exit /b 1
  )
  if "!HOSTNAME!"=="" (
    echo [ERROR] Hostname cannot be empty.
    pause
    exit /b 1
  )
  echo.
  echo [STEP A] Opening browser to log into Cloudflare...
  cloudflared tunnel login
  if errorlevel 1 (
    echo [ERROR] Cloudflare login failed.
    pause
    exit /b 1
  )
  echo [STEP B] Creating tunnel !TNAME!...
  cloudflared tunnel create !TNAME!
  echo [STEP C] Routing DNS !HOSTNAME! -^> !TNAME!...
  cloudflared tunnel route dns !TNAME! !HOSTNAME!

  for /f "delims=" %%U in ('cloudflared tunnel list ^| findstr /i "!TNAME!"') do (
    for %%A in (%%U) do (
      if not defined TID set TID=%%A
    )
  )
  if not exist "%USERPROFILE%\.cloudflared" mkdir "%USERPROFILE%\.cloudflared"
  > "%USERPROFILE%\.cloudflared\config.yml" echo tunnel: !TID!
  >> "%USERPROFILE%\.cloudflared\config.yml" echo credentials-file: %USERPROFILE%\.cloudflared\!TID!.json
  >> "%USERPROFILE%\.cloudflared\config.yml" echo ingress:
  >> "%USERPROFILE%\.cloudflared\config.yml" echo   - hostname: !HOSTNAME!
  >> "%USERPROFILE%\.cloudflared\config.yml" echo     service: http://localhost:3001
  >> "%USERPROFILE%\.cloudflared\config.yml" echo   - service: http_status:404

  > "cloudflared-tunnel.txt" echo !TNAME!
  echo.
  echo [DONE] Permanent link ready: https://!HOSTNAME!
  echo Double-click START-BRANCH-WITH-TUNNEL.bat to run POS + permanent tunnel!
  pause
  exit /b 0
)

echo Cancelled.
pause
