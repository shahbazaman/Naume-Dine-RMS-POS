@echo off
title Backup Restaurant POS Database
cd /d "%~dp0"

if not exist "flo.db" (
  echo [INFO] No flo.db file found yet in this folder.
  pause
  exit /b 0
)

if not exist "backups" mkdir backups

for /f "delims=" %%T in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"') do set STAMP=%%T
copy /Y "flo.db" "backups\flo-manual-%STAMP%.db" >nul
if errorlevel 1 (
  echo [ERROR] Backup failed. Close POS server first and try again.
) else (
  echo [OK] Backup saved to backups\flo-manual-%STAMP%.db
  echo Tip: Copy this file to Google Drive or a USB pendrive for safety.
)
pause
