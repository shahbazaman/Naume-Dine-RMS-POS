import { Router, Request, Response } from 'express';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import * as dns from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';
import expressRateLimit from 'express-rate-limit';
import { getDatabase, getSettingValue } from '../db';
import { requirePermission } from '../services/authorization';
import {
  isPublicAddress,
  OutboundUrlError,
  parseOutboundUrl,
  publicLookup,
} from '../security/outbound-url';
import { suiteNowIso } from './suite-shared';

export const suiteBranchesRoutes = Router();

const KEY_REPORT = 'branch_report_key';
const KEY_LOCAL_NAME = 'branch_display_name';
const KEY_LINKED = 'linked_branches_json';
const FETCH_TIMEOUT_MS = 8000;
const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_LINKED_BRANCHES = 20;

interface LinkedBranch {
  id: string;
  name: string;
  url: string;
  apiKey: string;
  enabled: boolean;
  addedAt: string;
}

export interface BranchSnapshot {
  branchName: string;
  range: { from: string; to: string; preset: string };
  orders: {
    total: number;
    successful: number;
    cancelled: number;
    complimentary: number;
    aov: number;
  };
  sales: { gross: number; net: number; tax: number; discount: number };
  payments: { cash: number; card: number; upi: number; other: number; due: number; unpaid: number };
  channels: { dineIn: number; takeaway: number; delivery: number; online: number };
  expenses: number;
  netEstimate: number;
  topItems: Array<{ name: string; qty: number; revenue: number }>;
  currencySymbol: string;
  generatedAt: string;
}

const snapshotKeyRateLimit = expressRateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function resolveDateRange(query: Request['query']): { from: string; to: string; preset: string } {
  const preset = String(query.preset || 'today');
  const today = new Date();
  const y = new Date(today);
  y.setDate(y.getDate() - 1);
  if (preset === 'yesterday') return { from: toIsoDate(y), to: toIsoDate(y), preset };
  if (preset === '7d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: toIsoDate(start), to: toIsoDate(today), preset };
  }
  if (preset === '30d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { from: toIsoDate(start), to: toIsoDate(today), preset };
  }
  if (preset === 'this_month') {
    return {
      from: toIsoDate(new Date(today.getFullYear(), today.getMonth(), 1)),
      to: toIsoDate(today),
      preset,
    };
  }
  if (preset === 'last_month') {
    const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const end = new Date(today.getFullYear(), today.getMonth(), 0);
    return { from: toIsoDate(start), to: toIsoDate(end), preset };
  }
  if (preset === 'custom' && typeof query.from === 'string' && typeof query.to === 'string') {
    const from = query.from.slice(0, 10);
    const to = query.to.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return { from, to, preset };
    }
  }
  return { from: toIsoDate(today), to: toIsoDate(today), preset: 'today' };
}

function readSuiteSetting(key: string): string {
  const row = getDatabase()
    .prepare('SELECT value FROM pp_inventory_settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row?.value || '';
}

function writeSuiteSetting(key: string, value: string): void {
  getDatabase()
    .prepare(
      `INSERT INTO pp_inventory_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, value, suiteNowIso());
}

function getLocalBranchName(): string {
  return (
    readSuiteSetting(KEY_LOCAL_NAME) ||
    readSuiteSetting('branding_client_name') ||
    getSettingValue('business_name') ||
    getSettingValue('store_name') ||
    'Main Branch'
  );
}

function maskKeyHint(key: string): string {
  if (!key) return '';
  return key.length <= 4 ? '••••' : `••••${key.slice(-4)}`;
}

function keysEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function readLinkedBranches(): LinkedBranch[] {
  const raw = readSuiteSetting(KEY_LINKED);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((b) => b && typeof b.id === 'string' && typeof b.url === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeLinkedBranches(list: LinkedBranch[]): void {
  writeSuiteSetting(KEY_LINKED, JSON.stringify(list));
}

function parsePaymentSplit(paymentDetails: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (!paymentDetails) return out;
  try {
    const parsed = JSON.parse(paymentDetails);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    for (const p of arr) {
      if (!p || typeof p !== 'object') continue;
      const raw = String((p as { method?: unknown }).method || 'other').toLowerCase();
      const amt = Number((p as { amount?: unknown }).amount || 0);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      let key = 'other';
      if (raw.includes('cash')) key = 'cash';
      else if (raw.includes('card') || raw.includes('debit') || raw.includes('credit'))
        key = 'card';
      else if (raw.includes('upi') || raw.includes('qr')) key = 'upi';
      else if (raw.includes('due')) key = 'due';
      out[key] = (out[key] || 0) + amt;
    }
  } catch {
    // Legacy non-JSON payment details fall back to other
  }
  return out;
}

export function buildLocalSnapshot(range: {
  from: string;
  to: string;
  preset: string;
}): BranchSnapshot {
  const db = getDatabase();
  const startIso = range.from;
  const endIso = range.to;

  const orders = db
    .prepare(
      `SELECT type, status, subtotal, tax_amount, discount_amount, total, online_platform
       FROM orders WHERE substr(created_at, 1, 10) BETWEEN ? AND ?`,
    )
    .all(startIso, endIso) as Array<{
    type: string | null;
    status: string;
    subtotal: number;
    tax_amount: number;
    discount_amount: number;
    total: number;
    online_platform: string | null;
  }>;

  let successful = 0;
  let cancelled = 0;
  let complimentary = 0;
  let gross = 0;
  let net = 0;
  let tax = 0;
  let discount = 0;
  const channels = { dineIn: 0, takeaway: 0, delivery: 0, online: 0 };

  for (const o of orders) {
    if (o.status === 'cancelled' || o.status === 'voided') {
      cancelled += 1;
      continue;
    }
    successful += 1;
    const total = Number(o.total || 0);
    if (total === 0) complimentary += 1;
    gross += total;
    net += Number(o.subtotal || total - Number(o.tax_amount || 0));
    tax += Number(o.tax_amount || 0);
    discount += Number(o.discount_amount || 0);
    const t = String(o.type || '').toLowerCase();
    if (t.includes('deliv')) channels.delivery += total;
    else if (t.includes('take') || t.includes('pick') || t.includes('counter'))
      channels.takeaway += total;
    else channels.dineIn += total;
    if (o.online_platform) channels.online += total;
  }

  const bills = db
    .prepare(
      `SELECT total, paid_amount, balance, payment_status, payment_details
       FROM bills WHERE substr(created_at, 1, 10) BETWEEN ? AND ?`,
    )
    .all(startIso, endIso) as Array<{
    total: number;
    paid_amount: number;
    balance: number;
    payment_status: string;
    payment_details: string | null;
  }>;

  const payments = { cash: 0, card: 0, upi: 0, other: 0, due: 0, unpaid: 0 };
  for (const b of bills) {
    if (b.payment_status === 'unpaid') {
      payments.unpaid += Number(b.balance || b.total || 0);
      continue;
    }
    const split = parsePaymentSplit(b.payment_details);
    const keys = Object.keys(split);
    if (keys.length === 0) payments.other += Number(b.paid_amount || 0);
    else {
      for (const k of keys) {
        if (k in payments) payments[k as keyof typeof payments] += split[k];
        else payments.other += split[k];
      }
    }
  }

  const expRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_minor), 0) AS total_minor
       FROM expenses WHERE incurred_on BETWEEN ? AND ? AND voided_at IS NULL`,
    )
    .get(range.from, range.to) as { total_minor: number } | undefined;
  const expenses = round2(Number(expRow?.total_minor || 0) / 100);

  const topItems = db
    .prepare(
      `SELECT product_name AS name, SUM(quantity) AS qty, SUM(total) AS revenue
       FROM order_items
       WHERE substr(created_at, 1, 10) BETWEEN ? AND ? AND status NOT IN ('cancelled','voided')
       GROUP BY product_name
       ORDER BY revenue DESC
       LIMIT 5`,
    )
    .all(startIso, endIso) as Array<{ name: string; qty: number; revenue: number }>;

  return {
    branchName: getLocalBranchName(),
    range,
    orders: {
      total: orders.length,
      successful,
      cancelled,
      complimentary,
      aov: successful > 0 ? round2(gross / successful) : 0,
    },
    sales: { gross: round2(gross), net: round2(net), tax: round2(tax), discount: round2(discount) },
    payments: {
      cash: round2(payments.cash),
      card: round2(payments.card),
      upi: round2(payments.upi),
      other: round2(payments.other),
      due: round2(payments.due),
      unpaid: round2(payments.unpaid),
    },
    channels: {
      dineIn: round2(channels.dineIn),
      takeaway: round2(channels.takeaway),
      delivery: round2(channels.delivery),
      online: round2(channels.online),
    },
    expenses,
    netEstimate: round2(net - expenses),
    topItems: topItems.map((i) => ({
      name: String(i.name || 'Item'),
      qty: Number(i.qty || 0),
      revenue: round2(Number(i.revenue || 0)),
    })),
    currencySymbol: getSettingValue('currency_symbol') || '₹',
    generatedAt: suiteNowIso(),
  };
}

function isTailscaleCgnatAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) {
    const parts = address.split('.').map(Number);
    return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
  }
  if (family === 6) {
    return address.toLowerCase().startsWith('fd7a:115c:a1e0:');
  }
  return false;
}

function isTailscaleHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return host.endsWith('.ts.net');
}

/** Allow public IPs for any host; for Tailscale *.ts.net also allow Tailscale CGNAT (100.64.0.0/10). */
const branchLookup: net.LookupFunction = (hostname, options, cb) => {
  if (!isTailscaleHost(hostname)) {
    return publicLookup(hostname, options, cb);
  }
  const wantAll = Boolean(
    options && typeof options === 'object' && (options as dns.LookupAllOptions).all,
  );
  dns.lookup(hostname, { all: true }, (err, addresses) => {
    if (err) return (cb as (e: NodeJS.ErrnoException | null) => void)(err);
    const list = Array.isArray(addresses) ? addresses : [];
    const allowed = list.filter(
      (entry) => isPublicAddress(entry.address) || isTailscaleCgnatAddress(entry.address),
    );
    if (allowed.length === 0) {
      return (cb as (e: NodeJS.ErrnoException | null) => void)(
        new OutboundUrlError('Tailscale address resolved to an unexpected private network'),
      );
    }
    if (wantAll) {
      (cb as (e: NodeJS.ErrnoException | null, a: dns.LookupAddress[]) => void)(null, allowed);
    } else {
      (cb as (e: NodeJS.ErrnoException | null, a: string, f: number) => void)(
        null,
        allowed[0].address,
        allowed[0].family,
      );
    }
  });
};

function isTailscaleUrlHost(rawHost: string): boolean {
  const host = rawHost
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
    .replace(/\.$/, '');
  return isTailscaleHost(host) || isTailscaleCgnatAddress(host);
}

/**
 * Parse a remote branch URL:
 * - Allows http:// or https:// for Tailscale mesh targets (*.ts.net or 100.64.0.0/10 / fd7a:115c:a1e0::/48)
 *   so Android Termux branches work via the official Tailscale app without root/Funnel.
 *   (Traffic inside the Tailscale mesh is already WireGuard-encrypted.)
 * - Delegates all other URLs to strict parseOutboundUrl (HTTPS + public IPs only).
 */
function parseBranchUrl(raw: unknown): URL {
  const isDev = process.env.NODE_ENV !== 'production';
  if (typeof raw === 'string' && raw.length <= 500) {
    try {
      const candidate = new URL(raw.trim());
      if (
        !candidate.username &&
        !candidate.password &&
        (candidate.protocol === 'http:' || candidate.protocol === 'https:') &&
        isTailscaleUrlHost(candidate.hostname)
      ) {
        return candidate;
      }
    } catch {
      // Fall through to parseOutboundUrl for canonical error message
    }
  }
  return parseOutboundUrl(raw, isDev);
}

function normalizeBranchBaseUrl(raw: unknown): string {
  const parsed = parseBranchUrl(raw);
  parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString().replace(/\/+$/, '');
}

function fetchRemoteSnapshot(
  branch: LinkedBranch,
  range: { from: string; to: string; preset: string },
): Promise<BranchSnapshot> {
  const baseUrl = parseBranchUrl(branch.url);
  const basePath = baseUrl.pathname.replace(/\/+$/, '');
  const qs = new URLSearchParams({ preset: range.preset, from: range.from, to: range.to });
  const target = new URL(
    `${basePath}/api/suite/branches/snapshot?${qs.toString()}`,
    baseUrl.origin,
  );
  const transport = target.protocol === 'https:' ? https : http;
  const hostBare = target.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const lookupFn =
    target.protocol === 'https:' || isTailscaleHost(hostBare) ? branchLookup : undefined;

  return new Promise((resolve, reject) => {
    const req = transport.request(
      target,
      {
        method: 'GET',
        headers: { 'x-branch-key': branch.apiKey, Accept: 'application/json' },
        timeout: FETCH_TIMEOUT_MS,
        lookup: lookupFn,
      },
      (resp) => {
        let size = 0;
        const chunks: Buffer[] = [];
        resp.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            req.destroy(new Error('Response exceeded size limit'));
            return;
          }
          chunks.push(chunk);
        });
        resp.on('end', () => {
          const code = resp.statusCode || 0;
          if (code < 200 || code >= 300) {
            reject(
              new Error(
                code === 401 || code === 403 ? 'Invalid branch report key' : `HTTP ${code}`,
              ),
            );
            return;
          }
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as BranchSnapshot;
            if (!parsed?.sales || !parsed?.orders) {
              reject(new Error('Invalid snapshot payload'));
              return;
            }
            resolve(parsed);
          } catch {
            reject(new Error('Invalid JSON from branch'));
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('Branch request timed out')));
    req.on('error', reject);
    req.end();
  });
}

function handleSnapshot(req: Request, res: Response): void {
  const range = resolveDateRange(req.query);
  res.json(buildLocalSnapshot(range));
}

// Dual auth: x-branch-key (for HQ remote pull) OR normal reports.view JWT.
suiteBranchesRoutes.get('/snapshot', snapshotKeyRateLimit, (req: Request, res: Response, next) => {
  const headerKey = String(req.headers['x-branch-key'] || '').trim();
  if (headerKey) {
    const storedKey = readSuiteSetting(KEY_REPORT);
    if (!storedKey || !keysEqual(headerKey, storedKey)) {
      return res.status(403).json({ error: 'Invalid or disabled branch report key.' });
    }
    return handleSnapshot(req, res);
  }
  return requirePermission('reports.view')(req, res, () => handleSnapshot(req, res));
});

suiteBranchesRoutes.get(
  '/config',
  requirePermission('reports.view'),
  (_req: Request, res: Response) => {
    const reportKey = readSuiteSetting(KEY_REPORT);
    const branches = readLinkedBranches().map((b) => ({
      id: b.id,
      name: b.name,
      url: b.url,
      enabled: b.enabled,
      hasKey: Boolean(b.apiKey),
      keyHint: maskKeyHint(b.apiKey),
      addedAt: b.addedAt,
    }));
    res.json({
      localBranchName: getLocalBranchName(),
      hasReportKey: Boolean(reportKey),
      keyHint: maskKeyHint(reportKey),
      branches,
    });
  },
);

suiteBranchesRoutes.put(
  '/local-name',
  requirePermission('settings.manage'),
  (req: Request, res: Response) => {
    const name = String(req.body?.name || '')
      .trim()
      .slice(0, 120);
    if (!name) return res.status(400).json({ error: 'Branch name is required.' });
    writeSuiteSetting(KEY_LOCAL_NAME, name);
    res.json({ saved: true, localBranchName: name });
  },
);

suiteBranchesRoutes.post(
  '/key/rotate',
  requirePermission('settings.manage'),
  (_req: Request, res: Response) => {
    const reportKey = randomBytes(24).toString('hex');
    writeSuiteSetting(KEY_REPORT, reportKey);
    res.json({ reportKey, keyHint: maskKeyHint(reportKey) });
  },
);

suiteBranchesRoutes.delete(
  '/key',
  requirePermission('settings.manage'),
  (_req: Request, res: Response) => {
    writeSuiteSetting(KEY_REPORT, '');
    res.json({ revoked: true });
  },
);

suiteBranchesRoutes.post(
  '/',
  requirePermission('settings.manage'),
  (req: Request, res: Response) => {
    const name = String(req.body?.name || '')
      .trim()
      .slice(0, 120);
    const apiKey = String(req.body?.apiKey || '').trim();
    if (!name) return res.status(400).json({ error: 'Branch name is required.' });
    if (apiKey.length < 16)
      return res.status(400).json({ error: 'Enter the remote branch Report Key.' });
    let url: string;
    try {
      url = normalizeBranchBaseUrl(req.body?.url);
    } catch (err) {
      return res
        .status(400)
        .json({ error: err instanceof OutboundUrlError ? err.message : 'Invalid branch URL.' });
    }
    const existing = readLinkedBranches();
    if (existing.length >= MAX_LINKED_BRANCHES) {
      return res
        .status(400)
        .json({ error: `Maximum ${MAX_LINKED_BRANCHES} linked branches supported.` });
    }
    const created: LinkedBranch = {
      id: `br-${randomUUID().slice(0, 8)}`,
      name,
      url,
      apiKey,
      enabled: true,
      addedAt: suiteNowIso(),
    };
    writeLinkedBranches([...existing, created]);
    res.status(201).json({
      id: created.id,
      name: created.name,
      url: created.url,
      enabled: created.enabled,
      hasKey: true,
      keyHint: maskKeyHint(created.apiKey),
      addedAt: created.addedAt,
    });
  },
);

suiteBranchesRoutes.patch(
  '/:id',
  requirePermission('settings.manage'),
  (req: Request, res: Response) => {
    const id = String(req.params.id);
    const list = readLinkedBranches();
    const idx = list.findIndex((b) => b.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Branch not found.' });
    const current = { ...list[idx] };
    if (req.body?.name !== undefined) {
      const nextName = String(req.body.name || '')
        .trim()
        .slice(0, 120);
      if (!nextName) return res.status(400).json({ error: 'Branch name is required.' });
      current.name = nextName;
    }
    if (req.body?.url !== undefined) {
      try {
        current.url = normalizeBranchBaseUrl(req.body.url);
      } catch (err) {
        return res
          .status(400)
          .json({ error: err instanceof OutboundUrlError ? err.message : 'Invalid branch URL.' });
      }
    }
    if (req.body?.apiKey) {
      const nextKey = String(req.body.apiKey).trim();
      if (nextKey.length < 16) return res.status(400).json({ error: 'Report Key is too short.' });
      current.apiKey = nextKey;
    }
    if (typeof req.body?.enabled === 'boolean') current.enabled = req.body.enabled;
    list[idx] = current;
    writeLinkedBranches(list);
    res.json({
      id: current.id,
      name: current.name,
      url: current.url,
      enabled: current.enabled,
      keyHint: maskKeyHint(current.apiKey),
    });
  },
);

suiteBranchesRoutes.delete(
  '/:id',
  requirePermission('settings.manage'),
  (req: Request, res: Response) => {
    const id = String(req.params.id);
    writeLinkedBranches(readLinkedBranches().filter((b) => b.id !== id));
    res.json({ deleted: true });
  },
);

suiteBranchesRoutes.post(
  '/:id/test',
  requirePermission('reports.view'),
  async (req: Request, res: Response) => {
    const branch = readLinkedBranches().find((b) => b.id === String(req.params.id));
    if (!branch) return res.status(404).json({ error: 'Branch not found.' });
    const start = Date.now();
    try {
      const snap = await fetchRemoteSnapshot(branch, resolveDateRange({ preset: 'today' }));
      res.json({ ok: true, branchName: snap.branchName, latencyMs: Date.now() - start });
    } catch (err) {
      res.json({
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Connection failed',
      });
    }
  },
);

suiteBranchesRoutes.get(
  '/combined',
  requirePermission('reports.view'),
  async (req: Request, res: Response) => {
    const range = resolveDateRange(req.query);
    const local = buildLocalSnapshot(range);
    const enabledRemote = readLinkedBranches().filter((b) => b.enabled);

    const remoteResults = await Promise.allSettled(
      enabledRemote.map((b) => fetchRemoteSnapshot(b, range)),
    );

    type BranchEntry = {
      id: string;
      label: string;
      url: string | null;
      status: 'local' | 'online' | 'offline';
      error?: string;
      snapshot: BranchSnapshot | null;
    };

    const branches: BranchEntry[] = [
      { id: 'local', label: local.branchName, url: null, status: 'local', snapshot: local },
    ];

    enabledRemote.forEach((b, i) => {
      const result = remoteResults[i];
      if (result.status === 'fulfilled') {
        branches.push({
          id: b.id,
          label: b.name,
          url: b.url,
          status: 'online',
          snapshot: result.value,
        });
      } else {
        branches.push({
          id: b.id,
          label: b.name,
          url: b.url,
          status: 'offline',
          error: result.reason instanceof Error ? result.reason.message : 'Unreachable',
          snapshot: null,
        });
      }
    });

    const combined = {
      orders: { total: 0, successful: 0, cancelled: 0, complimentary: 0, aov: 0 },
      sales: { gross: 0, net: 0, tax: 0, discount: 0 },
      payments: { cash: 0, card: 0, upi: 0, other: 0, due: 0, unpaid: 0 },
      channels: { dineIn: 0, takeaway: 0, delivery: 0, online: 0 },
      expenses: 0,
      netEstimate: 0,
      topItems: [] as Array<{ name: string; qty: number; revenue: number }>,
      onlineCount: 0,
      totalCount: branches.length,
      currencySymbol: local.currencySymbol,
    };

    const itemTotals = new Map<string, { name: string; qty: number; revenue: number }>();

    for (const entry of branches) {
      if (!entry.snapshot) continue;
      combined.onlineCount += 1;
      const s = entry.snapshot;
      combined.orders.total += s.orders.total;
      combined.orders.successful += s.orders.successful;
      combined.orders.cancelled += s.orders.cancelled;
      combined.orders.complimentary += s.orders.complimentary;
      combined.sales.gross += s.sales.gross;
      combined.sales.net += s.sales.net;
      combined.sales.tax += s.sales.tax;
      combined.sales.discount += s.sales.discount;
      combined.payments.cash += s.payments.cash;
      combined.payments.card += s.payments.card;
      combined.payments.upi += s.payments.upi;
      combined.payments.other += s.payments.other;
      combined.payments.due += s.payments.due;
      combined.payments.unpaid += s.payments.unpaid;
      combined.channels.dineIn += s.channels.dineIn;
      combined.channels.takeaway += s.channels.takeaway;
      combined.channels.delivery += s.channels.delivery;
      combined.channels.online += s.channels.online;
      combined.expenses += s.expenses;
      for (const item of s.topItems || []) {
        const key = item.name.trim().toLowerCase();
        const prev = itemTotals.get(key) || { name: item.name, qty: 0, revenue: 0 };
        prev.qty += Number(item.qty || 0);
        prev.revenue += Number(item.revenue || 0);
        itemTotals.set(key, prev);
      }
    }

    combined.sales.gross = round2(combined.sales.gross);
    combined.sales.net = round2(combined.sales.net);
    combined.sales.tax = round2(combined.sales.tax);
    combined.sales.discount = round2(combined.sales.discount);
    combined.expenses = round2(combined.expenses);
    combined.netEstimate = round2(combined.sales.net - combined.expenses);
    combined.orders.aov =
      combined.orders.successful > 0
        ? round2(combined.sales.gross / combined.orders.successful)
        : 0;
    combined.payments = {
      cash: round2(combined.payments.cash),
      card: round2(combined.payments.card),
      upi: round2(combined.payments.upi),
      other: round2(combined.payments.other),
      due: round2(combined.payments.due),
      unpaid: round2(combined.payments.unpaid),
    };
    combined.channels = {
      dineIn: round2(combined.channels.dineIn),
      takeaway: round2(combined.channels.takeaway),
      delivery: round2(combined.channels.delivery),
      online: round2(combined.channels.online),
    };
    combined.topItems = [...itemTotals.values()]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8)
      .map((i) => ({ name: i.name, qty: i.qty, revenue: round2(i.revenue) }));

    res.json({ range, combined, branches, generatedAt: suiteNowIso() });
  },
);
