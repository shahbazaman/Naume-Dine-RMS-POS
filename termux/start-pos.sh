#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/naume-pos}"
cd "$APP_DIR"

termux-wake-lock || true
pkill -f "node dev-server.js" >/dev/null 2>&1 || true
node kill-ports.js 3001 3002 3003 >/dev/null 2>&1 || true
sleep 1

LAN_IP="$(node -e "const os=require('os');for(const list of Object.values(os.networkInterfaces())){for(const i of list||[]){if(i.family==='IPv4'&&!i.internal){console.log(i.address);process.exit(0);}}}console.log('localhost');" 2>/dev/null || echo "localhost")"

echo "=================================================="
echo "  Naume RMS and POS — Running on Android"
echo "=================================================="
echo "  This tablet : http://localhost:3001"
echo "  Wi-Fi POS   : http://$LAN_IP:3001"
echo "  Kitchen KDS : http://$LAN_IP:3002/kds-standalone/"
echo "  Waiter App  : http://$LAN_IP:3003/server-standalone/"
echo "  QR Menu     : http://$LAN_IP:3001/qr-menu/"
echo "  Token TV    : http://$LAN_IP:3001/token-display/"
echo "=================================================="
echo "Keep Termux open (or running in background)."

exec node dev-server.js
