import { randomUUID } from 'node:crypto';
import { Router, Request, Response } from 'express';
import { getDatabase } from '../db';
import { requirePermission } from '../services/authorization';
import { sendOwnerWhatsAppAlert } from '../services/owner-whatsapp-alert';
import { suiteNowIso, suiteTodayDate } from './suite-shared';

export const suiteOpsIntelRoutes = Router();

const CHANNELS = ['dine_in', 'takeaway', 'delivery', 'zomato', 'swiggy', 'ubereats', 'doordash'];

// ─── 1. Target vs Actual Sales + Low-Sales WhatsApp Warning ─────────────────
suiteOpsIntelRoutes.get('/sales-target', requirePermission('reports.view'), (_req, res) => {
  const db = getDatabase();
  const today = suiteTodayDate();
  const month = today.slice(0, 7);
  const cfg = (db.prepare("SELECT * FROM pp_sales_targets WHERE id = 'default'").get() as
    | {
        daily_target: number;
        monthly_target: number;
        alert_enabled: number;
        alert_after_hour: number;
        alert_sent_date: string | null;
      }
    | undefined) || {
    daily_target: 0,
    monthly_target: 0,
    alert_enabled: 0,
    alert_after_hour: 18,
    alert_sent_date: null,
  };
  const todayRow = db
    .prepare(
      `SELECT COALESCE(SUM(total), 0) AS revenue, COUNT(*) AS orders
       FROM orders WHERE status NOT IN ('cancelled', 'voided') AND substr(created_at, 1, 10) = ?`,
    )
    .get(today) as { revenue: number; orders: number };
  const monthRow = db
    .prepare(
      `SELECT COALESCE(SUM(total), 0) AS revenue, COUNT(*) AS orders
       FROM orders WHERE status NOT IN ('cancelled', 'voided') AND substr(created_at, 1, 7) = ?`,
    )
    .get(month) as { revenue: number; orders: number };
  res.json({
    config: {
      daily_target: Number(cfg.daily_target || 0),
      monthly_target: Number(cfg.monthly_target || 0),
      alert_enabled: Boolean(cfg.alert_enabled),
      alert_after_hour: Number(cfg.alert_after_hour || 18),
      alert_sent_date: cfg.alert_sent_date,
    },
    actual: {
      today,
      month,
      today_revenue: Number((todayRow.revenue || 0).toFixed(2)),
      today_orders: Number(todayRow.orders || 0),
      month_revenue: Number((monthRow.revenue || 0).toFixed(2)),
      month_orders: Number(monthRow.orders || 0),
    },
  });
});

suiteOpsIntelRoutes.put('/sales-target', requirePermission('settings.manage'), (req, res) => {
  const daily = Math.max(0, Number(req.body?.daily_target || 0));
  const monthly = Math.max(0, Number(req.body?.monthly_target || 0));
  const alertEnabled = req.body?.alert_enabled ? 1 : 0;
  const afterHour = Math.max(0, Math.min(23, Math.round(Number(req.body?.alert_after_hour ?? 18))));
  getDatabase()
    .prepare(
      `INSERT INTO pp_sales_targets (id, daily_target, monthly_target, alert_enabled, alert_after_hour, updated_at)
       VALUES ('default', ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         daily_target = excluded.daily_target,
         monthly_target = excluded.monthly_target,
         alert_enabled = excluded.alert_enabled,
         alert_after_hour = excluded.alert_after_hour,
         updated_at = excluded.updated_at`,
    )
    .run(daily, monthly, alertEnabled, afterHour, suiteNowIso());
  res.json({ ok: true });
});

suiteOpsIntelRoutes.post(
  '/sales-target/check-alert',
  requirePermission('reports.view'),
  (_req, res) => {
    const db = getDatabase();
    const today = suiteTodayDate();
    const cfg = db.prepare("SELECT * FROM pp_sales_targets WHERE id = 'default'").get() as
      | { daily_target: number; alert_enabled: number }
      | undefined;
    if (!cfg || cfg.daily_target <= 0) {
      return res.json({ sent: false, reason: 'Set a daily sales target first' });
    }
    const actual = db
      .prepare(
        `SELECT COALESCE(SUM(total), 0) AS revenue FROM orders
       WHERE status NOT IN ('cancelled', 'voided') AND substr(created_at, 1, 10) = ?`,
      )
      .get(today) as { revenue: number };
    const pct = Math.round(((actual.revenue || 0) / cfg.daily_target) * 100);
    if (actual.revenue < cfg.daily_target) {
      sendOwnerWhatsAppAlert(
        'LOW SALES ALERT',
        `Today (${today}): ${actual.revenue.toFixed(2)} / target ${cfg.daily_target.toFixed(2)} (${pct}%).`,
      );
      db.prepare("UPDATE pp_sales_targets SET alert_sent_date = ? WHERE id = 'default'").run(today);
      return res.json({ sent: true, pct });
    }
    res.json({ sent: false, pct, reason: 'Target already achieved!' });
  },
);

// ─── 2. Raw Material Price Trends & Pilferage Alert ─────────────────────────
suiteOpsIntelRoutes.get('/price-trends', requirePermission('inventory.view'), (_req, res) => {
  const db = getDatabase();
  const manual = db
    .prepare('SELECT * FROM pp_supply_price_history ORDER BY recorded_at DESC LIMIT 120')
    .all() as Array<{
    id: string;
    supply_name: string;
    unit_cost: number;
    unit: string;
    vendor_name: string | null;
    recorded_at: string;
  }>;
  const supplies = db
    .prepare(
      'SELECT id, name, base_unit, unit_cost FROM supplies WHERE deleted_at IS NULL ORDER BY name ASC LIMIT 150',
    )
    .all() as Array<{ id: string; name: string; base_unit: string; unit_cost: number }>;

  const byItem = new Map<
    string,
    { name: string; unit: string; points: Array<{ cost: number; at: string }> }
  >();
  for (const row of [...manual].reverse()) {
    const k = row.supply_name.toLowerCase();
    const cur = byItem.get(k) || { name: row.supply_name, unit: row.unit, points: [] };
    cur.points.push({ cost: Number(row.unit_cost), at: row.recorded_at.slice(0, 10) });
    byItem.set(k, cur);
  }
  const trends = [...byItem.values()].map((t) => {
    const first = t.points[0]?.cost ?? 0;
    const latest = t.points.at(-1)?.cost ?? 0;
    const deltaPct = first > 0 ? Number((((latest - first) / first) * 100).toFixed(1)) : 0;
    return { name: t.name, unit: t.unit, first, latest, deltaPct, samples: t.points.length };
  });
  const wastage = db
    .prepare(
      `SELECT item_name, COALESCE(SUM(quantity), 0) AS qty, COALESCE(SUM(estimated_cost), 0) AS cost
       FROM pp_wastage_logs GROUP BY item_name ORDER BY cost DESC LIMIT 10`,
    )
    .all();
  res.json({ trends, wastage, supplies });
});

suiteOpsIntelRoutes.post('/price-trends', requirePermission('inventory.manage'), (req, res) => {
  const name = String(req.body?.supply_name || '').trim();
  const cost = Number(req.body?.unit_cost || 0);
  if (!name || cost <= 0) {
    return res.status(400).json({ error: 'Supply name and positive unit cost required' });
  }
  const id = `sph-${randomUUID().slice(0, 8)}`;
  getDatabase()
    .prepare(
      `INSERT INTO pp_supply_price_history (id, supply_id, supply_name, unit_cost, unit, vendor_name, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      req.body?.supply_id ? String(req.body.supply_id) : null,
      name,
      cost,
      String(req.body?.unit || 'pcs'),
      req.body?.vendor_name ? String(req.body.vendor_name).trim() : null,
      suiteNowIso(),
    );
  res.status(201).json({ id });
});

suiteOpsIntelRoutes.post('/pilferage-check', requirePermission('inventory.manage'), (req, res) => {
  const thresholdPct = Math.max(1, Number(req.body?.threshold_pct || 5));
  const db = getDatabase();
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
  const waste = db
    .prepare(
      'SELECT COALESCE(SUM(estimated_cost), 0) AS cost FROM pp_wastage_logs WHERE logged_date >= ?',
    )
    .get(weekAgo) as { cost: number };
  const rev = db
    .prepare(
      `SELECT COALESCE(SUM(total), 0) AS revenue FROM orders
       WHERE status NOT IN ('cancelled', 'voided') AND substr(created_at, 1, 10) >= ?`,
    )
    .get(weekAgo) as { revenue: number };
  const pct = rev.revenue > 0 ? Number(((waste.cost / rev.revenue) * 100).toFixed(2)) : 0;
  if (waste.cost > 0 && (rev.revenue === 0 || pct >= thresholdPct)) {
    sendOwnerWhatsAppAlert(
      'PILFERAGE / WASTAGE ALERT',
      `Last 7 days wastage: ${waste.cost.toFixed(2)} (${pct}% of sales ${rev.revenue.toFixed(2)}, threshold ${thresholdPct}%).`,
    );
    return res.json({ alerted: true, wastageCost: waste.cost, revenue: rev.revenue, pct });
  }
  res.json({ alerted: false, wastageCost: waste.cost, revenue: rev.revenue, pct });
});

// ─── 3. Offline Demand Forecasting ("Prep Tomorrow") ────────────────────────
suiteOpsIntelRoutes.get('/demand-forecast', requirePermission('reports.view'), (_req, res) => {
  const db = getDatabase();
  const tomorrow = new Date(Date.now() + 86400_000);
  const weekday = tomorrow.getUTCDay(); // 0=Sun..6=Sat
  const since = new Date(Date.now() - 56 * 86400_000).toISOString().slice(0, 10);
  const dailyRows = db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue
       FROM orders WHERE status NOT IN ('cancelled', 'voided') AND substr(created_at, 1, 10) >= ?
       GROUP BY day`,
    )
    .all(since) as Array<{ day: string; orders: number; revenue: number }>;
  const matched = dailyRows.filter((r) => new Date(`${r.day}T00:00:00Z`).getUTCDay() === weekday);
  const basis = matched.length > 0 ? matched : dailyRows;
  const avgOrders = basis.length
    ? Math.round(basis.reduce((a, b) => a + b.orders, 0) / basis.length)
    : 0;
  const avgRevenue = basis.length
    ? Number((basis.reduce((a, b) => a + b.revenue, 0) / basis.length).toFixed(2))
    : 0;
  const itemRows = db
    .prepare(
      `SELECT oi.product_name AS name, SUM(oi.quantity) AS total_qty, COUNT(DISTINCT substr(o.created_at, 1, 10)) AS days
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status NOT IN ('cancelled', 'voided') AND oi.voided_at IS NULL AND substr(o.created_at, 1, 10) >= ?
       GROUP BY oi.product_name ORDER BY total_qty DESC LIMIT 12`,
    )
    .all(since) as Array<{ name: string; total_qty: number; days: number }>;
  const dayCount = Math.max(1, dailyRows.length);
  const prepItems = itemRows.map((i) => ({
    name: i.name,
    avg_daily_qty: Number((i.total_qty / dayCount).toFixed(1)),
    suggested_prep: Math.max(1, Math.ceil((i.total_qty / dayCount) * 1.1)),
  }));
  res.json({
    target_date: tomorrow.toISOString().slice(0, 10),
    sample_days: basis.length,
    predicted_orders: avgOrders,
    predicted_revenue: avgRevenue,
    prep_items: prepItems,
  });
});

// ─── 4. Time-of-Day Menu Scheduling ─────────────────────────────────────────
suiteOpsIntelRoutes.get('/menu-schedules', requirePermission('catalog.view'), (_req, res) => {
  const db = getDatabase();
  const categories = db
    .prepare(
      'SELECT id, name FROM categories WHERE is_active = 1 AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC',
    )
    .all();
  const schedules = db
    .prepare('SELECT * FROM pp_category_schedules ORDER BY category_name ASC')
    .all();
  res.json({ categories, schedules });
});

suiteOpsIntelRoutes.put('/menu-schedules', requirePermission('catalog.manage'), (req, res) => {
  const categoryId = String(req.body?.category_id || '').trim();
  const start = String(req.body?.start_time || '').trim();
  const end = String(req.body?.end_time || '').trim();
  if (!categoryId || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) {
    return res.status(400).json({ error: 'Category and HH:MM start/end times required' });
  }
  getDatabase()
    .prepare(
      `INSERT INTO pp_category_schedules (category_id, category_name, start_time, end_time, enabled, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(category_id) DO UPDATE SET
         category_name = excluded.category_name, start_time = excluded.start_time,
         end_time = excluded.end_time, enabled = excluded.enabled, updated_at = excluded.updated_at`,
    )
    .run(
      categoryId,
      String(req.body?.category_name || categoryId),
      start,
      end,
      req.body?.enabled === false ? 0 : 1,
      suiteNowIso(),
    );
  res.json({ ok: true });
});

suiteOpsIntelRoutes.delete(
  '/menu-schedules/:categoryId',
  requirePermission('catalog.manage'),
  (req, res) => {
    getDatabase()
      .prepare('DELETE FROM pp_category_schedules WHERE category_id = ?')
      .run(String(req.params.categoryId));
    res.json({ ok: true });
  },
);

// ─── 5. Channel-Specific Pricing (No Duplicate SKUs) ────────────────────────
suiteOpsIntelRoutes.get('/channel-prices', requirePermission('catalog.view'), (_req, res) => {
  const db = getDatabase();
  const products = db
    .prepare(
      'SELECT id, name, price FROM products WHERE is_active = 1 AND deleted_at IS NULL ORDER BY name ASC LIMIT 200',
    )
    .all();
  const overrides = db.prepare('SELECT * FROM pp_channel_prices ORDER BY updated_at DESC').all();
  res.json({ channels: CHANNELS, products, overrides });
});

suiteOpsIntelRoutes.put('/channel-prices', requirePermission('catalog.manage'), (req, res) => {
  const productId = String(req.body?.product_id || '').trim();
  const channel = String(req.body?.channel || '')
    .trim()
    .toLowerCase();
  const price = Number(req.body?.price);
  if (!productId || !CHANNELS.includes(channel) || !Number.isFinite(price) || price < 0) {
    return res.status(400).json({ error: 'Valid product, channel, and price >= 0 required' });
  }
  getDatabase()
    .prepare(
      `INSERT INTO pp_channel_prices (id, product_id, channel, price, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(product_id, channel) DO UPDATE SET price = excluded.price, updated_at = excluded.updated_at`,
    )
    .run(`cp-${randomUUID().slice(0, 8)}`, productId, channel, price, suiteNowIso());
  res.json({ ok: true });
});

suiteOpsIntelRoutes.delete(
  '/channel-prices/:id',
  requirePermission('catalog.manage'),
  (req, res) => {
    getDatabase().prepare('DELETE FROM pp_channel_prices WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  },
);

// ─── 6. Aggregator Payout Reconciliation ────────────────────────────────────
suiteOpsIntelRoutes.get('/aggregator-payouts', requirePermission('reports.view'), (_req, res) => {
  res.json(
    getDatabase()
      .prepare(
        'SELECT * FROM pp_aggregator_payouts ORDER BY period_from DESC, created_at DESC LIMIT 100',
      )
      .all(),
  );
});

suiteOpsIntelRoutes.post('/aggregator-payouts', requirePermission('reports.view'), (req, res) => {
  const provider = String(req.body?.provider || 'zomato').toLowerCase();
  const from = String(req.body?.period_from || suiteTodayDate());
  const to = String(req.body?.period_to || from);
  const gross = Math.max(0, Number(req.body?.gross_sales || 0));
  const commPct = Math.max(0, Math.min(100, Number(req.body?.commission_pct || 0)));
  const commAmt = Number(((gross * commPct) / 100).toFixed(2));
  const gstTds = Math.max(0, Number(req.body?.gst_tds_amount || 0));
  const discAds = Math.max(0, Number(req.body?.discounts_ads_amount || 0));
  const netExpected = Number((gross - commAmt - gstTds - discAds).toFixed(2));
  const actual = Math.max(0, Number(req.body?.actual_received || 0));
  const id = `pay-${randomUUID().slice(0, 8)}`;
  getDatabase()
    .prepare(
      `INSERT INTO pp_aggregator_payouts (
        id, provider, period_from, period_to, gross_sales, commission_pct, commission_amount,
        gst_tds_amount, discounts_ads_amount, net_expected, actual_received, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      provider,
      from,
      to,
      gross,
      commPct,
      commAmt,
      gstTds,
      discAds,
      netExpected,
      actual,
      req.body?.notes || null,
      suiteNowIso(),
    );
  res
    .status(201)
    .json({ id, net_expected: netExpected, diff: Number((actual - netExpected).toFixed(2)) });
});

suiteOpsIntelRoutes.delete(
  '/aggregator-payouts/:id',
  requirePermission('reports.view'),
  (req, res) => {
    getDatabase()
      .prepare('DELETE FROM pp_aggregator_payouts WHERE id = ?')
      .run(String(req.params.id));
    res.json({ ok: true });
  },
);

// ─── 7. Cancellation & Void Analytics Breakdown ─────────────────────────────
suiteOpsIntelRoutes.get(
  '/cancellation-analytics',
  requirePermission('reports.view'),
  (_req, res) => {
    const db = getDatabase();
    const totals = db
      .prepare(
        `SELECT COUNT(*) AS count, COALESCE(SUM(total), 0) AS amount
       FROM orders WHERE status IN ('cancelled', 'voided')`,
      )
      .get() as { count: number; amount: number };
    const byReason = db
      .prepare(
        `SELECT COALESCE(NULLIF(TRIM(cancellation_reason), ''), 'No reason recorded') AS reason,
              COUNT(*) AS count, COALESCE(SUM(total), 0) AS amount
       FROM orders WHERE status IN ('cancelled', 'voided')
       GROUP BY reason ORDER BY count DESC LIMIT 15`,
      )
      .all();
    const byStaff = db
      .prepare(
        `SELECT COALESCE(u.name, o.user_id, 'Unknown') AS staff,
              COUNT(*) AS count, COALESCE(SUM(o.total), 0) AS amount
       FROM orders o LEFT JOIN users u ON u.id = o.user_id
       WHERE o.status IN ('cancelled', 'voided')
       GROUP BY staff ORDER BY count DESC LIMIT 15`,
      )
      .all();
    const byHour = db
      .prepare(
        `SELECT substr(created_at, 12, 2) AS hour, COUNT(*) AS count
       FROM orders WHERE status IN ('cancelled', 'voided')
       GROUP BY hour ORDER BY hour ASC`,
      )
      .all();
    res.json({ totals, byReason, byStaff, byHour });
  },
);

// ─── 8. Delivery Zones & Zone-Based Charges ─────────────────────────────────
suiteOpsIntelRoutes.get('/delivery-zones', requirePermission('settings.view'), (_req, res) => {
  res.json(
    getDatabase()
      .prepare('SELECT * FROM pp_delivery_zones ORDER BY min_km ASC, zone_name ASC')
      .all(),
  );
});

suiteOpsIntelRoutes.post('/delivery-zones', requirePermission('settings.manage'), (req, res) => {
  const name = String(req.body?.zone_name || '').trim();
  if (!name) return res.status(400).json({ error: 'Zone name required' });
  const id = `dz-${randomUUID().slice(0, 8)}`;
  getDatabase()
    .prepare(
      `INSERT INTO pp_delivery_zones (id, zone_name, pincodes, min_km, max_km, delivery_fee, min_order, eta_mins, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    )
    .run(
      id,
      name,
      String(req.body?.pincodes || '').trim(),
      Math.max(0, Number(req.body?.min_km || 0)),
      Math.max(0, Number(req.body?.max_km || 5)),
      Math.max(0, Number(req.body?.delivery_fee || 0)),
      Math.max(0, Number(req.body?.min_order || 0)),
      Math.max(5, Math.round(Number(req.body?.eta_mins || 30))),
      suiteNowIso(),
    );
  res.status(201).json({ id });
});

suiteOpsIntelRoutes.delete(
  '/delivery-zones/:id',
  requirePermission('settings.manage'),
  (req, res) => {
    getDatabase().prepare('DELETE FROM pp_delivery_zones WHERE id = ?').run(String(req.params.id));
    res.json({ ok: true });
  },
);

suiteOpsIntelRoutes.get('/delivery-zones/quote', (req: Request, res: Response) => {
  const pincode = String(req.query.pincode || '').trim();
  const km = req.query.km != null ? Number(req.query.km) : NaN;
  const zones = getDatabase()
    .prepare('SELECT * FROM pp_delivery_zones WHERE is_active = 1 ORDER BY delivery_fee ASC')
    .all() as Array<{
    id: string;
    zone_name: string;
    pincodes: string;
    min_km: number;
    max_km: number;
    delivery_fee: number;
    min_order: number;
    eta_mins: number;
  }>;
  const match =
    (pincode &&
      zones.find((z) =>
        z.pincodes
          .split(',')
          .map((p) => p.trim())
          .includes(pincode),
      )) ||
    (Number.isFinite(km) ? zones.find((z) => km >= z.min_km && km <= z.max_km) : undefined) ||
    null;
  res.json({ matched: Boolean(match), zone: match });
});
