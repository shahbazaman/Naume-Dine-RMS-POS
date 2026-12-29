#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/naume-pos}"
cd "$APP_DIR"

node kill-ports.js 3001 3002 3003 || true
termux-wake-unlock || true
echo "[OK] Naume RMS and POS stopped."
