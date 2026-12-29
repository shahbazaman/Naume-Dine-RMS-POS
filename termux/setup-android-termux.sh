#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

# Naume RMS and POS — One-Command Android Termux Installer
# Usage: bash termux/setup-android-termux.sh
# Runs 100% locally on Android (no PC required, INR 0/mo).

REPO_URL="${REPO_URL:-https://github.com/shahbazaman/Naume-Dine-RMS-POS.git}"
APP_DIR="${APP_DIR:-$HOME/naume-pos}"

echo "=================================================="
echo "  Naume RMS and POS — Android Termux Setup"
echo "=================================================="

echo "[1/7] Installing required Termux packages..."
pkg update -y
pkg upgrade -y
pkg install -y git nodejs-lts python make clang pkg-config binutils openssl-tool

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "[ERROR] Node.js 22+ is required (found $(node -v))."
  exit 1
fi
echo "[OK] Node.js $(node -v)"

echo "[2/7] Requesting Android storage access (for backups in Downloads)..."
termux-setup-storage || true

echo "[3/7] Acquiring wake lock so Android keeps the server alive..."
termux-wake-lock || true

echo "[4/7] Cloning / updating repository at $APP_DIR ..."
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" pull --ff-only
else
  git clone "$REPO_URL" "$APP_DIR"
fi
cd "$APP_DIR"

if [ ! -f ".env" ]; then
  echo "[5/7] Generating .env with secure random JWT_SECRET..."
  SEC="$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")"
  cat > .env <<EOF
JWT_SECRET=$SEC
PORT=3001
KDS_PORT=3002
SERVER_APP_PORT=3003
NODE_ENV=production
FLO_ENABLE_LAN_HTTPS=0
EOF
  chmod 600 .env
else
  echo "[5/7] Existing .env found — keeping it untouched."
  if ! grep -q '^FLO_ENABLE_LAN_HTTPS=' .env; then
    echo "FLO_ENABLE_LAN_HTTPS=0" >> .env
  fi
fi

echo "[6/7] Installing npm packages (skipping Electron desktop postinstall)..."
npm ci --ignore-scripts --no-audit --no-fund

echo "[6b/7] Building native SQLite addon (better-sqlite3) for Android ARM64..."
(cd node_modules/better-sqlite3 && GYP_DEFINES="android_ndk_path=''" npx --yes node-gyp rebuild)
node -e "const D = require('better-sqlite3'); const db = new D(':memory:'); db.prepare('SELECT 1 AS ok').get(); db.close(); console.log('[OK] better-sqlite3 works on Android!');"

echo "[7/7] Building backend & frontend (skip frontend build if frontend/out already copied)..."
npm run build
if [ ! -f "frontend/out/index.html" ] || [ "${FORCE_FRONTEND_BUILD:-0}" = "1" ]; then
  if [ -f "frontend/package.json" ] && [ ! -d "frontend/node_modules" ]; then
    npm --prefix frontend ci --ignore-scripts --no-audit --no-fund
  fi
  NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=2048}" npm run build:frontend
fi

chmod +x "$APP_DIR/termux/start-pos.sh" "$APP_DIR/termux/stop-pos.sh" "$APP_DIR/termux/backup-pos.sh"
cp "$APP_DIR/termux/start-pos.sh" "$HOME/start-pos.sh"
cp "$APP_DIR/termux/stop-pos.sh" "$HOME/stop-pos.sh"
cp "$APP_DIR/termux/backup-pos.sh" "$HOME/backup-pos.sh"
chmod +x "$HOME/start-pos.sh" "$HOME/stop-pos.sh" "$HOME/backup-pos.sh"

# Auto-start hook for Termux:Boot (optional app from F-Droid)
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/start-naume-pos.sh" <<EOF
#!/data/data/com.termux/files/usr/bin/bash
termux-wake-lock || true
sleep 5
nohup bash "$HOME/start-pos.sh" > "$HOME/naume-pos.log" 2>&1 &
EOF
chmod +x "$HOME/.termux/boot/start-naume-pos.sh"

echo ""
echo "=================================================="
echo "  SETUP COMPLETE!"
echo "=================================================="
echo "  Start server  : bash ~/start-pos.sh"
echo "  Stop server   : bash ~/stop-pos.sh"
echo "  Backup DB     : bash ~/backup-pos.sh"
echo "  Open in Chrome: http://localhost:3001"
echo ""
echo "  IMPORTANT Android Settings (do once):"
echo "  1. Settings -> Apps -> Termux -> Battery -> Unrestricted"
echo "  2. Open Chrome -> http://localhost:3001 -> menu -> Add to Home screen"
echo "  3. Optional auto-boot: install 'Termux:Boot' from F-Droid and open it once."
echo "=================================================="
