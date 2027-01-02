import { randomUUID } from 'node:crypto';
import { Router, Request, Response } from 'express';
import expressRateLimit from 'express-rate-limit';
import { getDatabase, getSettingValue } from '../db';
import { parsePhoneE164 } from '../lib/phone';
import { requirePermission } from '../services/authorization';
import { sendOwnerWhatsAppAlert } from '../services/owner-whatsapp-alert';
import { sendMessage } from '../services/whatsapp';
import { suiteActorId, suiteNowIso, suiteTodayDate } from './suite-shared';

export const suiteGrowthRoutes = Router();
export const publicFeedbackRoutes = Router();

const publicFeedbackLimiter = expressRateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});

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

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replaceAll('"', '""')}"`;
}

// ─── 1. Public Feedback Form & Dish/Staff Analytics ─────────────────────────
publicFeedbackRoutes.get('/meta', publicFeedbackLimiter, (_req, res) => {
  const db = getDatabase();
  const storeName =
    readInvSetting('branding_client_name') ||
    getSettingValue('business_name') ||
    getSettingValue('store_name') ||
    'Restaurant';
  const items = db
    .prepare(
      'SELECT id, name FROM products WHERE is_active = 1 AND deleted_at IS NULL ORDER BY name ASC LIMIT 150',
    )
    .all() as Array<{ id: string; name: string }>;
  const staff = db
    .prepare('SELECT id, name FROM users WHERE is_active = 1 ORDER BY name ASC LIMIT 100')
    .all() as Array<{ id: string; name: string }>;
  res.json({ storeName, items, staff });
});

publicFeedbackRoutes.post('/', publicFeedbackLimiter, (req: Request, res: Response) => {
  const db = getDatabase();
  const rating = Math.max(1, Math.min(5, Math.round(Number(req.body?.rating || 0))));
  const comment = String(req.body?.comment || '')
    .trim()
    .slice(0, 1000);
  if (!Number.isFinite(rating) || rating < 1) {
    return res.status(400).json({ error: 'Overall rating (1-5) is required' });
  }
  const id = `fb-${randomUUID().slice(0, 8)}`;
  const now = suiteNowIso();
  db.prepare(
    `INSERT INTO pp_feedback (id, feedback_type, customer_name, customer_phone, order_number, rating, comment, status, created_at)
     VALUES (?, 'public', ?, ?, ?, ?, ?, 'open', ?)`,
  ).run(
    id,
    req.body?.customer_name ? String(req.body.customer_name).trim().slice(0, 120) : null,
    req.body?.customer_phone ? String(req.body.customer_phone).trim().slice(0, 32) : null,
    req.body?.order_number ? String(req.body.order_number).trim().slice(0, 64) : null,
    rating,
    comment || `${rating}/5 rating`,
    now,
  );
  const insertRating = db.prepare(
    `INSERT INTO pp_feedback_ratings (id, feedback_id, target_type, target_id, target_name, rating, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const kind of ['item', 'staff'] as const) {
    const list = Array.isArray(req.body?.[`${kind}_ratings`]) ? req.body[`${kind}_ratings`] : [];
    for (const entry of list.slice(0, 20)) {
      const r = Math.max(1, Math.min(5, Math.round(Number(entry?.rating || 0))));
      const name = String(entry?.name || '')
        .trim()
        .slice(0, 120);
      if (!name || r < 1) continue;
      insertRating.run(
        `fbr-${randomUUID().slice(0, 8)}`,
        id,
        kind,
        entry?.id ? String(entry.id) : null,
        name,
        r,
        now,
      );
    }
  }
  res.status(201).json({ id, ok: true });
});

suiteGrowthRoutes.get('/feedback/analytics', requirePermission('customers.view'), (_req, res) => {
  const db = getDatabase();
  const summary = db
    .prepare(
      'SELECT COUNT(*) AS count, ROUND(AVG(rating), 2) AS avg_rating FROM pp_feedback WHERE rating IS NOT NULL',
    )
    .get() as { count: number; avg_rating: number | null };
  const byItem = db
    .prepare(
      `SELECT target_name AS name, COUNT(*) AS count, ROUND(AVG(rating), 2) AS avg_rating
       FROM pp_feedback_ratings WHERE target_type = 'item'
       GROUP BY target_name ORDER BY avg_rating ASC, count DESC LIMIT 30`,
    )
    .all();
  const byStaff = db
    .prepare(
      `SELECT target_name AS name, COUNT(*) AS count, ROUND(AVG(rating), 2) AS avg_rating
       FROM pp_feedback_ratings WHERE target_type = 'staff'
       GROUP BY target_name ORDER BY avg_rating DESC, count DESC LIMIT 30`,
    )
    .all();
  const recent = db
    .prepare(
      `SELECT id, feedback_type, customer_name, order_number, rating, comment, status, created_at
       FROM pp_feedback ORDER BY created_at DESC LIMIT 30`,
    )
    .all();
  res.json({ summary, byItem, byStaff, recent });
});

// ─── 2. Perishable Expiry / Batch Tracking ──────────────────────────────────
suiteGrowthRoutes.get('/batches', requirePermission('inventory.view'), (_req, res) => {
  const today = suiteTodayDate();
  const soon = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  const rows = getDatabase()
    .prepare(
      `SELECT * FROM pp_supply_batches
       ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, expiry_date ASC LIMIT 200`,
    )
    .all() as Array<{ expiry_date: string; status: string }>;
  res.json(
    rows.map((r) => ({
      ...r,
      alert:
        r.status !== 'active'
          ? 'closed'
          : r.expiry_date < today
            ? 'expired'
            : r.expiry_date <= soon
              ? 'expiring_soon'
              : 'ok',
    })),
  );
});

suiteGrowthRoutes.post('/batches', requirePermission('inventory.manage'), (req, res) => {
  const supplyName = String(req.body?.supply_name || '').trim();
  const expiryDate = String(req.body?.expiry_date || '').trim();
  if (!supplyName || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
    return res.status(400).json({ error: 'Item name and expiry date (YYYY-MM-DD) required' });
  }
  const id = `bat-${randomUUID().slice(0, 8)}`;
  getDatabase()
    .prepare(
      `INSERT INTO pp_supply_batches (id, supply_id, supply_name, batch_code, quantity, unit, expiry_date, status, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    )
    .run(
      id,
      req.body?.supply_id ? String(req.body.supply_id) : null,
      supplyName,
      req.body?.batch_code ? String(req.body.batch_code).trim() : null,
      Number(req.body?.quantity || 0),
      String(req.body?.unit || 'pcs'),
      expiryDate,
      req.body?.notes ? String(req.body.notes).trim() : null,
      suiteNowIso(),
    );
  res.status(201).json({ id });
});

suiteGrowthRoutes.patch('/batches/:id', requirePermission('inventory.manage'), (req, res) => {
  const status = String(req.body?.status || 'discarded');
  if (!['active', 'used', 'discarded'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  getDatabase()
    .prepare('UPDATE pp_supply_batches SET status = ? WHERE id = ?')
    .run(status, String(req.params.id));
  res.json({ ok: true });
});

suiteGrowthRoutes.delete('/batches/:id', requirePermission('inventory.manage'), (req, res) => {
  getDatabase().prepare('DELETE FROM pp_supply_batches WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

// ─── 3. Low-Stock → 1-Click Draft PO & WhatsApp Alert ───────────────────────
function queryLowStockSupplies() {
  return getDatabase()
    .prepare(
      `SELECT id, name, base_unit, stock_quantity, low_stock_threshold
       FROM supplies
       WHERE deleted_at IS NULL AND low_stock_threshold > 0 AND stock_quantity <= low_stock_threshold
       ORDER BY (stock_quantity - low_stock_threshold) ASC LIMIT 100`,
    )
    .all() as Array<{
    id: string;
    name: string;
    base_unit: string;
    stock_quantity: number;
    low_stock_threshold: number;
  }>;
}

suiteGrowthRoutes.get('/low-stock', requirePermission('inventory.view'), (_req, res) => {
  res.json(queryLowStockSupplies());
});

suiteGrowthRoutes.post('/low-stock/draft-po', requirePermission('inventory.manage'), (req, res) => {
  const low = queryLowStockSupplies();
  if (low.length === 0) {
    return res.status(400).json({ error: 'No supplies are currently below their reorder point.' });
  }
  const db = getDatabase();
  const id = `po-${randomUUID().slice(0, 8)}`;
  const poNumber = `PO-AUTO-${Date.now().toString().slice(-6)}`;
  const now = suiteNowIso();
  db.prepare(
    `INSERT INTO pp_purchase_orders (id, po_number, vendor_id, vendor_name, order_date, status, subtotal, tax_amount, total, notes, created_by, created_at)
     VALUES (?, ?, NULL, ?, ?, 'draft', 0, 0, 0, 'Auto-drafted from low-stock reorder points', ?, ?)`,
  ).run(
    id,
    poNumber,
    String(req.body?.vendor_name || 'Default Vendor'),
    suiteTodayDate(),
    suiteActorId(req),
    now,
  );
  const insItem = db.prepare(
    `INSERT INTO pp_purchase_order_items (id, po_id, supply_id, item_name, quantity, unit, unit_price, tax_rate, line_total)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0)`,
  );
  for (const s of low) {
    const qty = Math.max(1, Math.ceil(s.low_stock_threshold * 2 - s.stock_quantity));
    insItem.run(`poi-${randomUUID().slice(0, 8)}`, id, s.id, s.name, qty, s.base_unit || 'pcs');
  }
  res.status(201).json({ id, po_number: poNumber, item_count: low.length });
});

suiteGrowthRoutes.post(
  '/low-stock/whatsapp-alert',
  requirePermission('inventory.manage'),
  (_req, res) => {
    const low = queryLowStockSupplies();
    if (low.length === 0) return res.json({ sent: false, count: 0 });
    const lines = low
      .slice(0, 15)
      .map((s) => `- ${s.name}: ${s.stock_quantity} ${s.base_unit} (min ${s.low_stock_threshold})`);
    sendOwnerWhatsAppAlert('LOW STOCK ALERT', lines.join('\n'));
    res.json({ sent: true, count: low.length });
  },
);

// ─── 4. QR Menu Chef Specials / Moving Items / Promo Banner ─────────────────
suiteGrowthRoutes.get('/qr-menu-extras', requirePermission('settings.view'), (_req, res) => {
  let featuredIds: string[] = [];
  let promoBanner = { enabled: false, title: '', subtitle: '' };
  try {
    const parsed = JSON.parse(readInvSetting('qr_menu_featured_ids') || '[]');
    if (Array.isArray(parsed)) featuredIds = parsed.map(String);
  } catch {
    featuredIds = [];
  }
  try {
    const parsed = JSON.parse(readInvSetting('qr_menu_promo_banner') || '{}');
    if (parsed && typeof parsed === 'object') {
      promoBanner = {
        enabled: Boolean(parsed.enabled),
        title: String(parsed.title || ''),
        subtitle: String(parsed.subtitle || ''),
      };
    }
  } catch {
    // Keep defaults
  }
  const products = getDatabase()
    .prepare(
      'SELECT id, name, price FROM products WHERE is_active = 1 AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC',
    )
    .all();
  res.json({ featuredIds, promoBanner, products });
});

suiteGrowthRoutes.put('/qr-menu-extras', requirePermission('catalog.manage'), (req, res) => {
  const ids = Array.isArray(req.body?.featuredIds)
    ? req.body.featuredIds.map(String).slice(0, 30)
    : [];
  const rawBanner = req.body?.promoBanner || {};
  const banner = {
    enabled: Boolean(rawBanner.enabled),
    title: String(rawBanner.title || '')
      .trim()
      .slice(0, 120),
    subtitle: String(rawBanner.subtitle || '')
      .trim()
      .slice(0, 200),
  };
  writeInvSetting('qr_menu_featured_ids', JSON.stringify(ids));
  writeInvSetting('qr_menu_promo_banner', JSON.stringify(banner));
  res.json({ ok: true, featuredIds: ids, promoBanner: banner });
});

// ─── 5. Walk-In Waitlist Queue ──────────────────────────────────────────────
suiteGrowthRoutes.get('/waitlist', requirePermission('tables.view'), (_req, res) => {
  res.json(
    getDatabase()
      .prepare(
        `SELECT * FROM pp_waitlist
         ORDER BY CASE WHEN status IN ('waiting','notified') THEN 0 ELSE 1 END, created_at ASC LIMIT 100`,
      )
      .all(),
  );
});

suiteGrowthRoutes.post('/waitlist', requirePermission('tables.view'), (req, res) => {
  const name = String(req.body?.guest_name || '').trim();
  if (!name) return res.status(400).json({ error: 'Guest name required' });
  const id = `wl-${randomUUID().slice(0, 8)}`;
  const now = suiteNowIso();
  getDatabase()
    .prepare(
      `INSERT INTO pp_waitlist (id, guest_name, guest_phone, pax, quoted_wait_mins, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?, ?)`,
    )
    .run(
      id,
      name,
      req.body?.guest_phone ? String(req.body.guest_phone).trim() : null,
      Math.max(1, Math.min(50, Number(req.body?.pax || 2))),
      Math.max(1, Math.min(240, Number(req.body?.quoted_wait_mins || 15))),
      req.body?.notes ? String(req.body.notes).trim() : null,
      now,
      now,
    );
  res.status(201).json({ id });
});

suiteGrowthRoutes.patch('/waitlist/:id', requirePermission('tables.view'), (req, res) => {
  const status = String(req.body?.status || 'seated');
  if (!['waiting', 'notified', 'seated', 'cancelled'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  getDatabase()
    .prepare('UPDATE pp_waitlist SET status = ?, updated_at = ? WHERE id = ?')
    .run(status, suiteNowIso(), String(req.params.id));
  res.json({ ok: true });
});

suiteGrowthRoutes.post(
  '/waitlist/:id/notify',
  requirePermission('tables.view'),
  async (req, res) => {
    const db = getDatabase();
    const row = db.prepare('SELECT * FROM pp_waitlist WHERE id = ?').get(String(req.params.id)) as
      | { guest_name: string; guest_phone: string | null }
      | undefined;
    if (!row) return res.status(404).json({ error: 'Waitlist entry not found' });
    if (!row.guest_phone) return res.status(400).json({ error: 'No guest phone on this entry' });
    const parsed = parsePhoneE164(row.guest_phone, getSettingValue('country') || 'IN');
    if (!parsed?.e164) return res.status(400).json({ error: 'Invalid phone number' });
    const storeName =
      getSettingValue('business_name') || getSettingValue('store_name') || 'Our restaurant';
    await sendMessage({
      phoneE164: parsed.e164,
      body: `Hi ${row.guest_name}, your table at ${storeName} is ready! Please check in at the counter.`,
      billId: null,
      customerId: null,
      kind: 'z_report',
      userId: suiteActorId(req),
    });
    const now = suiteNowIso();
    db.prepare(
      "UPDATE pp_waitlist SET status = 'notified', notified_at = ?, updated_at = ? WHERE id = ?",
    ).run(now, now, String(req.params.id));
    res.json({ ok: true });
  },
);

suiteGrowthRoutes.delete('/waitlist/:id', requirePermission('tables.view'), (req, res) => {
  getDatabase().prepare('DELETE FROM pp_waitlist WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

// ─── 6. Digital Gift Cards / Store Credit (Opt-in) ──────────────────────────
suiteGrowthRoutes.get('/gift-cards', requirePermission('customers.view'), (_req, res) => {
  res.json(
    getDatabase().prepare('SELECT * FROM pp_gift_cards ORDER BY created_at DESC LIMIT 200').all(),
  );
});

suiteGrowthRoutes.post('/gift-cards', requirePermission('customers.edit'), (req, res) => {
  const amount = Math.max(0, Number(req.body?.initial_balance || 0));
  if (amount <= 0) return res.status(400).json({ error: 'Initial balance must be > 0' });
  const rand = randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase();
  const code = `GC-${rand.slice(0, 4)}-${rand.slice(4, 8)}`;
  const id = `gc-${randomUUID().slice(0, 8)}`;
  const now = suiteNowIso();
  const db = getDatabase();
  db.prepare(
    `INSERT INTO pp_gift_cards (id, code, recipient_name, recipient_phone, initial_balance, balance, status, expires_at, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
  ).run(
    id,
    code,
    req.body?.recipient_name ? String(req.body.recipient_name).trim() : null,
    req.body?.recipient_phone ? String(req.body.recipient_phone).trim() : null,
    amount,
    amount,
    req.body?.expires_at ? String(req.body.expires_at).trim() : null,
    req.body?.notes ? String(req.body.notes).trim() : null,
    now,
    now,
  );
  db.prepare(
    `INSERT INTO pp_gift_card_ledger (id, card_id, delta, balance_after, kind, reference, actor_id, created_at)
     VALUES (?, ?, ?, ?, 'issue', ?, ?, ?)`,
  ).run(`gcl-${randomUUID().slice(0, 8)}`, id, amount, amount, code, suiteActorId(req), now);
  res.status(201).json({ id, code, balance: amount });
});

suiteGrowthRoutes.post(
  '/gift-cards/:id/adjust',
  requirePermission('customers.edit'),
  (req, res) => {
    const db = getDatabase();
    const card = db
      .prepare('SELECT * FROM pp_gift_cards WHERE id = ?')
      .get(String(req.params.id)) as { id: string; balance: number; status: string } | undefined;
    if (!card) return res.status(404).json({ error: 'Gift card not found' });
    const kind = String(req.body?.kind || 'redeem');
    if (kind === 'disable') {
      db.prepare("UPDATE pp_gift_cards SET status = 'disabled', updated_at = ? WHERE id = ?").run(
        suiteNowIso(),
        card.id,
      );
      return res.json({ ok: true, status: 'disabled' });
    }
    const amount = Math.abs(Number(req.body?.amount || 0));
    if (amount <= 0) return res.status(400).json({ error: 'Amount must be > 0' });
    const delta = kind === 'topup' ? amount : -amount;
    const next = Number((card.balance + delta).toFixed(2));
    if (next < 0) return res.status(400).json({ error: 'Insufficient gift card balance' });
    const now = suiteNowIso();
    db.prepare('UPDATE pp_gift_cards SET balance = ?, updated_at = ? WHERE id = ?').run(
      next,
      now,
      card.id,
    );
    db.prepare(
      `INSERT INTO pp_gift_card_ledger (id, card_id, delta, balance_after, kind, reference, actor_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      `gcl-${randomUUID().slice(0, 8)}`,
      card.id,
      delta,
      next,
      kind,
      req.body?.reference ? String(req.body.reference).trim() : null,
      suiteActorId(req),
      now,
    );
    res.json({ ok: true, balance: next });
  },
);

// ─── 7. Shift Roster & Monthly Payroll Export ───────────────────────────────
suiteGrowthRoutes.get('/shifts', requirePermission('staff.view'), (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
    ? String(req.query.month)
    : suiteTodayDate().slice(0, 7);
  res.json(
    getDatabase()
      .prepare(
        'SELECT * FROM pp_shift_rosters WHERE shift_date LIKE ? ORDER BY shift_date ASC, start_time ASC',
      )
      .all(`${month}-%`),
  );
});

suiteGrowthRoutes.post('/shifts', requirePermission('staff.operational.manage'), (req, res) => {
  const staffName = String(req.body?.staff_name || '').trim();
  const shiftDate = String(req.body?.shift_date || '').trim();
  const startTime = String(req.body?.start_time || '09:00').trim();
  const endTime = String(req.body?.end_time || '17:00').trim();
  if (!staffName || !/^\d{4}-\d{2}-\d{2}$/.test(shiftDate)) {
    return res.status(400).json({ error: 'Staff name and shift date (YYYY-MM-DD) required' });
  }
  const id = `shf-${randomUUID().slice(0, 8)}`;
  getDatabase()
    .prepare(
      `INSERT INTO pp_shift_rosters (id, staff_name, shift_date, start_time, end_time, hourly_rate, role_label, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      staffName,
      shiftDate,
      startTime,
      endTime,
      Math.max(0, Number(req.body?.hourly_rate || 0)),
      req.body?.role_label ? String(req.body.role_label).trim() : null,
      req.body?.notes ? String(req.body.notes).trim() : null,
      suiteNowIso(),
    );
  res.status(201).json({ id });
});

suiteGrowthRoutes.delete(
  '/shifts/:id',
  requirePermission('staff.operational.manage'),
  (req, res) => {
    getDatabase().prepare('DELETE FROM pp_shift_rosters WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  },
);

function computePayroll(month: string) {
  const db = getDatabase();
  const shifts = db
    .prepare('SELECT * FROM pp_shift_rosters WHERE shift_date LIKE ?')
    .all(`${month}-%`) as Array<{
    staff_name: string;
    start_time: string;
    end_time: string;
    hourly_rate: number;
  }>;
  const map = new Map<
    string,
    {
      staff_name: string;
      shifts: number;
      scheduled_hours: number;
      hourly_rate: number;
      gross_pay: number;
    }
  >();
  const mins = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };
  for (const s of shifts) {
    let diff = mins(s.end_time) - mins(s.start_time);
    if (diff < 0) diff += 24 * 60;
    const hrs = diff / 60;
    const prev = map.get(s.staff_name) || {
      staff_name: s.staff_name,
      shifts: 0,
      scheduled_hours: 0,
      hourly_rate: s.hourly_rate,
      gross_pay: 0,
    };
    prev.shifts += 1;
    prev.scheduled_hours = Number((prev.scheduled_hours + hrs).toFixed(2));
    if (s.hourly_rate > 0) prev.hourly_rate = s.hourly_rate;
    prev.gross_pay = Number((prev.gross_pay + hrs * s.hourly_rate).toFixed(2));
    map.set(s.staff_name, prev);
  }
  return [...map.values()].sort((a, b) => a.staff_name.localeCompare(b.staff_name));
}

suiteGrowthRoutes.get('/payroll/summary', requirePermission('staff.view'), (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
    ? String(req.query.month)
    : suiteTodayDate().slice(0, 7);
  res.json({ month, rows: computePayroll(month) });
});

suiteGrowthRoutes.get('/payroll/export.csv', requirePermission('staff.view'), (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
    ? String(req.query.month)
    : suiteTodayDate().slice(0, 7);
  const rows = computePayroll(month);
  const lines = [
    ['Staff Name', 'Month', 'Shifts', 'Scheduled Hours', 'Hourly Rate', 'Gross Pay']
      .map(csvCell)
      .join(','),
    ...rows.map((r) =>
      [r.staff_name, month, r.shifts, r.scheduled_hours, r.hourly_rate, r.gross_pay]
        .map(csvCell)
        .join(','),
    ),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="payroll-${month}.csv"`);
  res.send(lines.join('\n'));
});
