@echo off
title Stop Restaurant POS Server
cd /d "%~dp0"
echo Stopping POS servers on ports 3001, 3002, 3003...
node kill-ports.js 3001 3002 3003
echo Done.
pause
