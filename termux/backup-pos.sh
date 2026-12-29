#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/naume-pos}"
BACKUP_DIR="$HOME/storage/shared/Download/naume-pos-backups"
mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/flo-backup-$STAMP.db"

if [ ! -f "$APP_DIR/flo.db" ]; then
  echo "[ERROR] No database found at $APP_DIR/flo.db"
  exit 1
fi

# Safe live SQLite backup via better-sqlite3 backup API
node -e "
const D = require('$APP_DIR/node_modules/better-sqlite3');
(async () => {
  const db = new D('$APP_DIR/flo.db', { readonly: true });
  await db.backup('$OUT');
  db.close();
  console.log('[OK] Backup saved to: $OUT');
})();
"
