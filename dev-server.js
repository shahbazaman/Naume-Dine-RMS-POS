/**
 * Standalone dev server — runs the Express + SQLite backend WITHOUT Electron.
 * Mocks only the Electron APIs used by db.ts and server.ts.
 * Usage: node dev-server.js
 */

// Load .env before anything else
const fs = require('fs');
const envPath = require('path').join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const match = line.match(/^\s*([^#=\s]+)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      try {
        value = JSON.parse(value);
      } catch {
        value = value.slice(1, -1);
      }
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    process.env[match[1]] = value;
  }
  console.log('[DevServer] Loaded .env');
}

const crypto = require('crypto');
const path = require('path');
const os = require('os');
const devUserDataPath = process.env.FLO_DEV_USER_DATA || __dirname;

// File-backed AES-256-GCM safeStorage shim for standalone Node (no Electron).
function getLocalStorageKey() {
  const dir = path.join(devUserDataPath, 'secure-network');
  const keyFile = path.join(dir, '.storage.key');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (fs.existsSync(keyFile)) {
    const raw = fs.readFileSync(keyFile);
    if (raw.length === 32) return raw;
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, key, { mode: 0o600 });
  return key;
}

const mockSafeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => {
    const key = getLocalStorageKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), enc]);
  },
  decryptString: (encrypted) => {
    const buf = Buffer.from(encrypted);
    const key = getLocalStorageKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
  },
};

// ── Mock Electron's `app` module ──────────────────────────────────────────────
const mockApp = {
  isPackaged: Boolean(process.env.FLO_DEV_USER_DATA),
  getPath: (name) => {
    if (name === 'userData') return devUserDataPath;
    if (name === 'documents') return os.homedir();
    return os.tmpdir();
  },
  getVersion: () => require('./package.json').version,
  getName: () => 'Flo (dev)',
};

require('module').Module._resolveFilename = (function (original) {
  return function (request, ...args) {
    if (request === 'electron') {
      return __filename; // will be intercepted below
    }
    return original.call(this, request, ...args);
  };
})(require('module').Module._resolveFilename);

// Standalone Node/Termux has no Electron BrowserWindow for offscreen receipt rasterization;
// disabling raster lets thermal printers fall back cleanly to ASCII currency (e.g. Rs 25.00).
process.env.FLO_NO_ELECTRON_RASTER = '1';

// Intercept `require('electron')` before any dist file loads it
const Module = require('module');
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: mockApp,
      safeStorage: mockSafeStorage,
      // Stub anything else that might be imported at module level
      BrowserWindow: class {},
      ipcMain: { handle: () => {}, on: () => {} },
      dialog: {},
      shell: {},
      Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
      Tray: class {},
      nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

// ── Now load and start the compiled backend ───────────────────────────────────
const compiledDbPath = path.join(__dirname, 'dist', 'main', 'db.js');
if (!fs.existsSync(compiledDbPath)) {
  console.error(
    '[DevServer] Compiled backend not found at dist/main/db.js. Run "npm run build" first.',
  );
  process.exit(1);
}

const {
  initDatabase,
  closeDatabase,
  beginDatabaseShutdown,
  waitForDatabaseRequests,
} = require('./dist/main/db');
const {
  createExitCodeAwareShutdown,
  waitForHttpShutdownWork,
  isShutdownTimeout,
} = require('./dist/main/shutdown');
const { startServer, stopServer, getServerPort } = require('./dist/main/server');
const { startKdsServer, stopKdsServer, getKdsPort } = require('./dist/main/kds-server');
const { startServerApp, stopServerApp, getServerAppPort } = require('./dist/main/server-app');
const {
  shutdown: shutdownWhatsApp,
  requestShutdown: requestWhatsAppShutdown,
} = require('./dist/main/services/whatsapp');
const { startStandaloneServers } = require('./dist/main/standalone-startup');
const {
  startSecureNetwork,
  stopSecureNetwork,
} = require('./dist/main/services/secure-network-wiring');
const {
  getAllLocalIPs,
  getHttpsPort,
  getKdsHttpsPort,
  getServerAppHttpsPort,
} = require('./dist/main/server-state');
const { connectConnector } = require('./dist/main/services/connect/connector');

let exitRequested = false;
let shutdownRequested = false;
const requestShutdown = createExitCodeAwareShutdown(
  async () => {
    let cleanupFailed = false;
    let databaseBlocked = false;
    try {
      connectConnector.stop();
    } catch (err) {
      console.error('[DevServer] Connect shutdown failed:', err);
      cleanupFailed = true;
    }
    try {
      await stopSecureNetwork();
    } catch (err) {
      console.error('[DevServer] Secure Network shutdown failed:', err);
      cleanupFailed = true;
    }
    try {
      await stopServerApp();
    } catch (err) {
      console.error('[DevServer] Server App shutdown failed:', err);
      cleanupFailed = true;
      databaseBlocked = true;
      if (isShutdownTimeout(err)) throw err;
    }
    try {
      await stopServer();
    } catch (err) {
      console.error('[DevServer] Main server shutdown failed:', err);
      cleanupFailed = true;
      databaseBlocked = true;
      if (isShutdownTimeout(err)) throw err;
    }
    try {
      await stopKdsServer();
    } catch (err) {
      console.error('[DevServer] KDS server shutdown failed:', err);
      cleanupFailed = true;
      databaseBlocked = true;
      if (isShutdownTimeout(err)) throw err;
    }
    try {
      await shutdownWhatsApp();
    } catch (err) {
      console.error('[DevServer] WhatsApp shutdown failed:', err);
      cleanupFailed = true;
      databaseBlocked = true;
      if (isShutdownTimeout(err)) throw err;
    }
    try {
      await waitForHttpShutdownWork();
    } catch (err) {
      console.error('[DevServer] HTTP handler cleanup failed:', err);
      cleanupFailed = true;
      databaseBlocked = true;
      if (isShutdownTimeout(err)) throw err;
    }
    try {
      beginDatabaseShutdown();
      await waitForDatabaseRequests();
    } catch (err) {
      console.error('[DevServer] Database request drain failed:', err);
      cleanupFailed = true;
      databaseBlocked = true;
      if (isShutdownTimeout(err)) throw err;
    }
    if (!databaseBlocked) {
      try {
        closeDatabase();
      } catch (err) {
        console.error('[DevServer] Database shutdown failed:', err);
        cleanupFailed = true;
      }
    }
    Module._load = originalLoad;
    return cleanupFailed ? 1 : 0;
  },
  {
    onShutdownRequested: requestWhatsAppShutdown,
    onFatalTimeout: () => process.exit(1),
  },
);

async function shutdown(exitCode = 0) {
  shutdownRequested = true;
  const finalExitCode = await requestShutdown(exitCode);
  if (!exitRequested) {
    exitRequested = true;
    process.exit(finalExitCode);
  }
}

process.once('SIGINT', () => void shutdown(0));
process.once('SIGTERM', () => void shutdown(0));
if (process.platform === 'win32') {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    if (chunk.includes('SIGTERM') || chunk.includes('SIGINT') || chunk.includes('SHUTDOWN')) {
      void shutdown(0);
    }
  });
}
process.on('uncaughtException', (err) => {
  console.error('[DevServer] Uncaught exception:', err);
  void shutdown(1);
});
process.on('unhandledRejection', (err) => {
  console.error('[DevServer] Unhandled rejection:', err);
  void shutdown(1);
});

(async () => {
  try {
    console.log('[DevServer] Initializing database...');
    console.log('[DevServer] Starting Express, KDS, and Server App servers...');
    await startStandaloneServers({
      initializeDatabase: initDatabase,
      startServer,
      startKdsServer,
      startServerApp,
      isShutdownRequested: () => shutdownRequested,
    });

    console.log(`[DevServer] ✅ Main API running on http://localhost:${getServerPort()}`);
    console.log(`[DevServer] ✅ KDS Server running on http://localhost:${getKdsPort()}`);
    console.log(`[DevServer] ✅ Server App running on http://localhost:${getServerAppPort()}`);
    console.log('[DevServer]    Frontend dev server: http://localhost:3000');
    console.log(`[DevServer]    API health: http://localhost:${getServerPort()}/api/health`);

    if (process.env.FLO_E2E_SKIP_OPTIONAL_NETWORK !== '1') {
      connectConnector.start();
    }

    if (process.env.FLO_ENABLE_LAN_HTTPS !== '0') {
      await startSecureNetwork();
      const lanIp = getAllLocalIPs()[0] || 'localhost';
      const mainHttps = getHttpsPort();
      const kdsHttps = getKdsHttpsPort();
      const serverHttps = getServerAppHttpsPort();
      if (mainHttps) {
        const mainSuffix = mainHttps === 443 ? '' : `:${mainHttps}`;
        console.log(`[DevServer] 🔒 HTTPS POS        : https://${lanIp}${mainSuffix}`);
        if (kdsHttps) {
          console.log(
            `[DevServer] 🔒 HTTPS KDS        : https://${lanIp}:${kdsHttps}/kds-standalone/`,
          );
        }
        if (serverHttps) {
          console.log(
            `[DevServer] 🔒 HTTPS Waiter App : https://${lanIp}:${serverHttps}/server-standalone/`,
          );
        }
        console.log(
          `[DevServer] 📄 One-time CA cert : http://${lanIp}:${getServerPort()}/api/secure-network/ca.cer`,
        );
      }
    }
  } catch (err) {
    console.error('[DevServer] Failed to start:', err);
    const code =
      err &&
      (err.code === 'ERR_SHUTDOWN_ABORTED' || err.code === 'ABORT_ERR' || err.name === 'AbortError')
        ? 0
        : 1;
    await shutdown(code);
  }
})();
