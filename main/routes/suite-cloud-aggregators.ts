import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Router, Request, Response } from 'express';
import { getDatabase } from '../db';
import { requirePermission } from '../services/authorization';
import { suiteNowIso } from './suite-shared';

export const suiteCloudAggregatorRoutes = Router();
export const aggregatorWebhookRoutes = Router();

const SUPPORTED_AGGREGATORS = [
  { provider: 'zomato', display_name: 'Zomato' },
  { provider: 'swiggy', display_name: 'Swiggy' },
  { provider: 'ubereats', display_name: 'Uber Eats' },
  { provider: 'doordash', display_name: 'DoorDash' },
] as const;

const ALLOWED_PROVIDERS = new Set<string>(SUPPORTED_AGGREGATORS.map((a) => a.provider));

function readInvSetting(key: string): string {
  const row = getDatabase()
    .prepare('SELECT value FROM pp_inventory_settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row?.value ?? '';
}

function writeInvSetting(key: string, value: string): void {
  getDatabase()
    .prepare(
      `INSERT INTO pp_inventory_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, value, suiteNowIso());
}

function validateSafeRemoteUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.hostname === '169.254.169.254' || u.hostname === 'metadata.google.internal') return null;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

// ─── Cloud Remote Server Connection (Cloud vs Localhost) ────────────────────
suiteCloudAggregatorRoutes.get('/cloud-config', requirePermission('settings.view'), (_req, res) => {
  res.json({
    mode: readInvSetting('cloud_mode_enabled') === 'true' ? 'cloud' : 'localhost',
    remoteUrl: readInvSetting('cloud_remote_api_url'),
    hostingHint:
      'Run node dev-server.js on an HTTPS VPS/Cloud host to connect branches remotely and receive live Zomato/Swiggy/Uber Eats/DoorDash webhooks 24/7.',
  });
});

suiteCloudAggregatorRoutes.put(
  '/cloud-config',
  requirePermission('settings.manage'),
  (req, res) => {
    const mode = req.body?.mode === 'cloud' ? 'cloud' : 'localhost';
    const rawUrl = String(req.body?.remoteUrl || '').trim();
    if (mode === 'cloud') {
      const safe = validateSafeRemoteUrl(rawUrl);
      if (!safe) return res.status(400).json({ error: 'Enter a valid http(s) cloud server URL.' });
      writeInvSetting('cloud_mode_enabled', 'true');
      writeInvSetting('cloud_remote_api_url', safe);
      return res.json({ ok: true, mode: 'cloud', remoteUrl: safe });
    }
    writeInvSetting('cloud_mode_enabled', 'false');
    if (rawUrl) {
      const safe = validateSafeRemoteUrl(rawUrl);
      if (safe) writeInvSetting('cloud_remote_api_url', safe);
    }
    res.json({ ok: true, mode: 'localhost', remoteUrl: readInvSetting('cloud_remote_api_url') });
  },
);

suiteCloudAggregatorRoutes.post(
  '/cloud-config/test',
  requirePermission('settings.manage'),
  async (req, res) => {
    const safe = validateSafeRemoteUrl(
      String(req.body?.remoteUrl || readInvSetting('cloud_remote_api_url')),
    );
    if (!safe) return res.status(400).json({ ok: false, error: 'Invalid cloud server URL.' });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const healthUrl = safe.endsWith('/api') ? `${safe}/health` : `${safe}/api/health`;
      const r = await fetch(healthUrl, { signal: ctrl.signal });
      const data = await r.json().catch(() => null);
      res.json({ ok: r.ok, status: r.status, health: data });
    } catch (err) {
      res.json({ ok: false, error: err instanceof Error ? err.message : 'Unreachable' });
    } finally {
      clearTimeout(timer);
    }
  },
);

// ─── Native Aggregator Connector Hub (Zomato, Swiggy, Uber Eats, DoorDash) ──
function ensureConnectorRows(): void {
  const db = getDatabase();
  const ins = db.prepare(
    `INSERT OR IGNORE INTO pp_aggregator_connectors (provider, display_name, updated_at) VALUES (?, ?, ?)`,
  );
  const now = suiteNowIso();
  for (const a of SUPPORTED_AGGREGATORS) {
    ins.run(a.provider, a.display_name, now);
  }
}

suiteCloudAggregatorRoutes.get('/aggregators', requirePermission('settings.view'), (_req, res) => {
  ensureConnectorRows();
  const rows = getDatabase()
    .prepare('SELECT * FROM pp_aggregator_connectors ORDER BY provider ASC')
    .all() as Array<Record<string, unknown>>;
  res.json(
    rows.map((r) => ({
      provider: r.provider,
      display_name: r.display_name,
      mode: r.mode,
      middleware_preset: r.middleware_preset,
      api_base_url: r.api_base_url,
      store_id: r.store_id,
      has_api_key: Boolean(r.api_key),
      has_webhook_secret: Boolean(r.webhook_secret),
      menu_sync_enabled: Boolean(r.menu_sync_enabled),
      enabled: Boolean(r.enabled),
      status: r.status,
      last_event_at: r.last_event_at,
      last_error: r.last_error,
      webhook_path: `/api/webhooks/aggregator/${String(r.provider)}`,
    })),
  );
});

suiteCloudAggregatorRoutes.put(
  '/aggregators/:provider',
  requirePermission('settings.manage'),
  (req, res) => {
    const provider = String(req.params.provider).toLowerCase();
    if (!ALLOWED_PROVIDERS.has(provider)) {
      return res.status(404).json({ error: 'Unknown aggregator provider' });
    }
    ensureConnectorRows();
    const db = getDatabase();
    const existing = db
      .prepare('SELECT api_key, webhook_secret FROM pp_aggregator_connectors WHERE provider = ?')
      .get(provider) as { api_key: string; webhook_secret: string };
    const mode = req.body?.mode === 'direct' ? 'direct' : 'middleware';
    const preset = String(req.body?.middleware_preset || 'urbanpiper').slice(0, 40);
    const baseUrl = String(req.body?.api_base_url || '')
      .trim()
      .slice(0, 250);
    const storeId = String(req.body?.store_id || '')
      .trim()
      .slice(0, 120);
    const apiKey =
      typeof req.body?.api_key === 'string' && req.body.api_key.length > 0
        ? req.body.api_key.trim()
        : existing.api_key;
    const secret =
      typeof req.body?.webhook_secret === 'string' && req.body.webhook_secret.length > 0
        ? req.body.webhook_secret.trim()
        : existing.webhook_secret;
    const enabled = Boolean(req.body?.enabled) ? 1 : 0;
    const menuSync = Boolean(req.body?.menu_sync_enabled) ? 1 : 0;
    const status =
      enabled && storeId && (apiKey || secret)
        ? 'configured'
        : enabled
          ? 'awaiting_credentials'
          : 'disconnected';
    db.prepare(
      `UPDATE pp_aggregator_connectors
     SET mode = ?, middleware_preset = ?, api_base_url = ?, store_id = ?, api_key = ?, webhook_secret = ?,
         menu_sync_enabled = ?, enabled = ?, status = ?, updated_at = ?
     WHERE provider = ?`,
    ).run(
      mode,
      preset,
      baseUrl,
      storeId,
      apiKey,
      secret,
      menuSync,
      enabled,
      status,
      suiteNowIso(),
      provider,
    );
    res.json({ ok: true, provider, status });
  },
);

aggregatorWebhookRoutes.post('/:provider', (req: Request, res: Response) => {
  const provider = String(req.params.provider).toLowerCase();
  if (!ALLOWED_PROVIDERS.has(provider)) {
    return res.status(404).json({ error: 'Unknown aggregator provider' });
  }
  ensureConnectorRows();
  const db = getDatabase();
  const conn = db
    .prepare('SELECT * FROM pp_aggregator_connectors WHERE provider = ?')
    .get(provider) as { enabled: number; webhook_secret: string } | undefined;
  if (!conn?.enabled) {
    return res.status(409).json({ error: `${provider} connector is disabled.` });
  }
  if (conn.webhook_secret) {
    const provided = String(
      req.header('x-aggregator-signature') || req.header('x-hub-signature-256') || '',
    ).replace(/^sha256=/, '');
    const expected = createHmac('sha256', conn.webhook_secret)
      .update(JSON.stringify(req.body || {}))
      .digest('hex');
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }
  }
  const externalId = String(
    req.body?.external_order_id || req.body?.order_id || `AGG-${randomUUID().slice(0, 8)}`,
  );
  const now = suiteNowIso();
  db.prepare(
    'UPDATE pp_aggregator_connectors SET last_event_at = ?, last_error = NULL, status = ?, updated_at = ? WHERE provider = ?',
  ).run(now, 'connected', now, provider);
  // Queue safely in channel_orders so it lands on the unified Online Orders screen.
  const expiresAt = new Date(Date.now() + 2 * 3600_000).toISOString();
  const body = (req.body || {}) as Record<string, unknown>;
  const customer = (body.customer || {}) as Record<string, unknown>;
  try {
    db.prepare(
      `INSERT INTO channel_orders (
        id, gateway_order_id, source, order_type, display_number,
        customer_name, customer_phone, note, payload_json,
        estimated_subtotal, currency, status, received_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?)`,
    ).run(
      `co-${randomUUID().slice(0, 8)}`,
      externalId,
      `partner:${provider}`,
      body.order_type === 'takeaway' ? 'takeaway' : 'delivery',
      String(body.display_number || externalId).slice(0, 32),
      customer.name ? String(customer.name).slice(0, 120) : null,
      customer.phone ? String(customer.phone).slice(0, 32) : null,
      body.note ? String(body.note).slice(0, 500) : null,
      JSON.stringify(body),
      Math.max(0, Number(body.estimated_subtotal || body.total || 0)),
      String(body.currency || 'INR').slice(0, 8),
      now,
      expiresAt,
    );
  } catch (err) {
    return res
      .status(500)
      .json({ error: err instanceof Error ? err.message : 'Could not record order' });
  }
  res.status(202).json({ ok: true, provider, external_order_id: externalId });
});

// ─── Backup Cloud Keys & Secrets (Google Drive / Dropbox / Custom Clouds) ───
suiteCloudAggregatorRoutes.get(
  '/backup-credentials',
  requirePermission('settings.manage'),
  (_req, res) => {
    res.json({
      google_drive_has_client_id: Boolean(
        readInvSetting('google_drive_client_id') || process.env.GOOGLE_DRIVE_CLIENT_ID,
      ),
      google_drive_has_client_secret: Boolean(
        readInvSetting('google_drive_client_secret') || process.env.GOOGLE_DRIVE_CLIENT_SECRET,
      ),
      dropbox_has_app_key: Boolean(
        readInvSetting('dropbox_app_key') || process.env.DROPBOX_APP_KEY,
      ),
      dropbox_has_app_secret: Boolean(
        readInvSetting('dropbox_app_secret') || process.env.DROPBOX_APP_SECRET,
      ),
    });
  },
);

suiteCloudAggregatorRoutes.put(
  '/backup-credentials',
  requirePermission('settings.manage'),
  (req, res) => {
    const keys = [
      ['google_drive_client_id', req.body?.google_drive_client_id],
      ['google_drive_client_secret', req.body?.google_drive_client_secret],
      ['dropbox_app_key', req.body?.dropbox_app_key],
      ['dropbox_app_secret', req.body?.dropbox_app_secret],
    ] as const;
    for (const [k, raw] of keys) {
      if (typeof raw === 'string' && raw.trim().length > 0) {
        writeInvSetting(k, raw.trim());
      }
    }
    res.json({ ok: true });
  },
);

suiteCloudAggregatorRoutes.get(
  '/custom-clouds',
  requirePermission('settings.manage'),
  (_req, res) => {
    const rows = getDatabase()
      .prepare('SELECT * FROM pp_custom_clouds ORDER BY created_at DESC')
      .all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        provider_type: r.provider_type,
        endpoint_url: r.endpoint_url,
        bucket_or_folder: r.bucket_or_folder,
        has_access_key: Boolean(r.access_key),
        has_secret_key: Boolean(r.secret_key),
        notes: r.notes,
        last_tested_at: r.last_tested_at,
        last_status: r.last_status,
      })),
    );
  },
);

suiteCloudAggregatorRoutes.post(
  '/custom-clouds',
  requirePermission('settings.manage'),
  (req, res) => {
    const name = String(req.body?.name || '').trim();
    const safeUrl = validateSafeRemoteUrl(String(req.body?.endpoint_url || ''));
    if (!name || !safeUrl) {
      return res.status(400).json({ error: 'Name and valid http(s) endpoint URL required.' });
    }
    const id = `cld-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        `INSERT INTO pp_custom_clouds (id, name, provider_type, endpoint_url, bucket_or_folder, access_key, secret_key, notes, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(
        id,
        name.slice(0, 120),
        String(req.body?.provider_type || 's3').slice(0, 40),
        safeUrl,
        String(req.body?.bucket_or_folder || '')
          .trim()
          .slice(0, 160),
        String(req.body?.access_key || '').trim(),
        String(req.body?.secret_key || '').trim(),
        req.body?.notes ? String(req.body.notes).trim().slice(0, 300) : null,
        suiteNowIso(),
      );
    res.status(201).json({ id, ok: true });
  },
);

suiteCloudAggregatorRoutes.post(
  '/custom-clouds/:id/test',
  requirePermission('settings.manage'),
  async (req, res) => {
    const db = getDatabase();
    const row = db
      .prepare('SELECT id, endpoint_url FROM pp_custom_clouds WHERE id = ?')
      .get(String(req.params.id)) as { id: string; endpoint_url: string } | undefined;
    if (!row) return res.status(404).json({ error: 'Cloud connection not found' });
    const safe = validateSafeRemoteUrl(row.endpoint_url);
    if (!safe) return res.status(400).json({ ok: false, error: 'Invalid endpoint URL' });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const r = await fetch(safe, { method: 'HEAD', signal: ctrl.signal });
      const status = r.status < 500 ? `reachable (${r.status})` : `error (${r.status})`;
      db.prepare(
        'UPDATE pp_custom_clouds SET last_tested_at = ?, last_status = ? WHERE id = ?',
      ).run(suiteNowIso(), status, row.id);
      res.json({ ok: r.status < 500, status });
    } catch (err) {
      const status = err instanceof Error ? err.message : 'unreachable';
      db.prepare(
        'UPDATE pp_custom_clouds SET last_tested_at = ?, last_status = ? WHERE id = ?',
      ).run(suiteNowIso(), status, row.id);
      res.json({ ok: false, status });
    } finally {
      clearTimeout(timer);
    }
  },
);

suiteCloudAggregatorRoutes.delete(
  '/custom-clouds/:id',
  requirePermission('settings.manage'),
  (req, res) => {
    getDatabase().prepare('DELETE FROM pp_custom_clouds WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  },
);

// ─── 1-Click Enable UPI & Split Checks (Fresh Installs) ─────────────────────
suiteCloudAggregatorRoutes.post(
  '/quick-enable-upi',
  requirePermission('settings.manage'),
  (_req, res) => {
    const db = getDatabase();
    const now = suiteNowIso();
    const existing = db
      .prepare("SELECT id FROM payment_methods WHERE name = 'UPI' COLLATE NOCASE")
      .get() as { id: number } | undefined;
    if (existing) {
      db.prepare('UPDATE payment_methods SET is_active = 1, updated_at = ? WHERE id = ?').run(
        now,
        existing.id,
      );
    } else {
      db.prepare(
        'INSERT INTO payment_methods (name, is_active, sort_order, created_at, updated_at) VALUES (?, 1, 1, ?, ?)',
      ).run('UPI', now, now);
    }
    db.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES ('split_checks_enabled', 'true', ?)
     ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at`,
    ).run(now);
    res.json({ ok: true });
  },
);

// ─── Backup Cloud Keys & Secrets (Google Drive / Dropbox / Custom Clouds) ───
suiteCloudAggregatorRoutes.get(
  '/backup-credentials',
  requirePermission('settings.manage'),
  (_req, res) => {
    res.json({
      google_drive_has_client_id: Boolean(
        readInvSetting('google_drive_client_id') || process.env.GOOGLE_DRIVE_CLIENT_ID,
      ),
      google_drive_has_client_secret: Boolean(
        readInvSetting('google_drive_client_secret') || process.env.GOOGLE_DRIVE_CLIENT_SECRET,
      ),
      dropbox_has_app_key: Boolean(
        readInvSetting('dropbox_app_key') || process.env.DROPBOX_APP_KEY,
      ),
      dropbox_has_app_secret: Boolean(
        readInvSetting('dropbox_app_secret') || process.env.DROPBOX_APP_SECRET,
      ),
    });
  },
);

suiteCloudAggregatorRoutes.put(
  '/backup-credentials',
  requirePermission('settings.manage'),
  (req, res) => {
    const keys = [
      ['google_drive_client_id', req.body?.google_drive_client_id],
      ['google_drive_client_secret', req.body?.google_drive_client_secret],
      ['dropbox_app_key', req.body?.dropbox_app_key],
      ['dropbox_app_secret', req.body?.dropbox_app_secret],
    ] as const;
    for (const [k, raw] of keys) {
      if (typeof raw === 'string' && raw.trim().length > 0) {
        writeInvSetting(k, raw.trim());
      }
    }
    res.json({ ok: true });
  },
);

suiteCloudAggregatorRoutes.get(
  '/custom-clouds',
  requirePermission('settings.manage'),
  (_req, res) => {
    const rows = getDatabase()
      .prepare('SELECT * FROM pp_custom_clouds ORDER BY created_at DESC')
      .all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        provider_type: r.provider_type,
        endpoint_url: r.endpoint_url,
        bucket_or_folder: r.bucket_or_folder,
        has_access_key: Boolean(r.access_key),
        has_secret_key: Boolean(r.secret_key),
        notes: r.notes,
        last_tested_at: r.last_tested_at,
        last_status: r.last_status,
      })),
    );
  },
);

suiteCloudAggregatorRoutes.post(
  '/custom-clouds',
  requirePermission('settings.manage'),
  (req, res) => {
    const name = String(req.body?.name || '').trim();
    const safeUrl = validateSafeRemoteUrl(String(req.body?.endpoint_url || ''));
    if (!name || !safeUrl) {
      return res.status(400).json({ error: 'Name and valid http(s) endpoint URL required.' });
    }
    const id = `cld-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        `INSERT INTO pp_custom_clouds (id, name, provider_type, endpoint_url, bucket_or_folder, access_key, secret_key, notes, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(
        id,
        name.slice(0, 120),
        String(req.body?.provider_type || 's3').slice(0, 40),
        safeUrl,
        String(req.body?.bucket_or_folder || '')
          .trim()
          .slice(0, 160),
        String(req.body?.access_key || '').trim(),
        String(req.body?.secret_key || '').trim(),
        req.body?.notes ? String(req.body.notes).trim().slice(0, 300) : null,
        suiteNowIso(),
      );
    res.status(201).json({ id, ok: true });
  },
);

suiteCloudAggregatorRoutes.post(
  '/custom-clouds/:id/test',
  requirePermission('settings.manage'),
  async (req, res) => {
    const db = getDatabase();
    const row = db
      .prepare('SELECT id, endpoint_url FROM pp_custom_clouds WHERE id = ?')
      .get(String(req.params.id)) as { id: string; endpoint_url: string } | undefined;
    if (!row) return res.status(404).json({ error: 'Cloud connection not found' });
    const safe = validateSafeRemoteUrl(row.endpoint_url);
    if (!safe) return res.status(400).json({ ok: false, error: 'Invalid endpoint URL' });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const r = await fetch(safe, { method: 'HEAD', signal: ctrl.signal });
      const status = r.status < 500 ? `reachable (${r.status})` : `error (${r.status})`;
      db.prepare(
        'UPDATE pp_custom_clouds SET last_tested_at = ?, last_status = ? WHERE id = ?',
      ).run(suiteNowIso(), status, row.id);
      res.json({ ok: r.status < 500, status });
    } catch (err) {
      const status = err instanceof Error ? err.message : 'unreachable';
      db.prepare(
        'UPDATE pp_custom_clouds SET last_tested_at = ?, last_status = ? WHERE id = ?',
      ).run(suiteNowIso(), status, row.id);
      res.json({ ok: false, status });
    } finally {
      clearTimeout(timer);
    }
  },
);

suiteCloudAggregatorRoutes.delete(
  '/custom-clouds/:id',
  requirePermission('settings.manage'),
  (req, res) => {
    getDatabase().prepare('DELETE FROM pp_custom_clouds WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  },
);

// ─── 1-Click Enable UPI & Split Checks (Fresh Installs) ─────────────────────
suiteCloudAggregatorRoutes.post(
  '/quick-enable-upi',
  requirePermission('settings.manage'),
  (_req, res) => {
    const db = getDatabase();
    const now = suiteNowIso();
    const existing = db
      .prepare("SELECT id FROM payment_methods WHERE name = 'UPI' COLLATE NOCASE")
      .get() as { id: number } | undefined;
    if (existing) {
      db.prepare('UPDATE payment_methods SET is_active = 1, updated_at = ? WHERE id = ?').run(
        now,
        existing.id,
      );
    } else {
      db.prepare(
        'INSERT INTO payment_methods (name, is_active, sort_order, created_at, updated_at) VALUES (?, 1, 1, ?, ?)',
      ).run('UPI', now, now);
    }
    db.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES ('split_checks_enabled', 'true', ?)
     ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at`,
    ).run(now);
    res.json({ ok: true });
  },
);
