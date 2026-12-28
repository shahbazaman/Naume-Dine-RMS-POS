import { Router } from 'express';
import { randomUUID } from 'crypto';
import QRCode from 'qrcode';
import { getDatabase, getSettingValue } from '../db';
import { requirePermission } from '../services/authorization';
import { suiteActorId, suiteNowIso, suiteTodayDate } from './suite-shared';

function setSettingValue(key: string, value: string): void {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, value, suiteNowIso());
}

function ensureAttendanceTable(): void {
  const db = getDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS suite_staff_attendance (
      id TEXT PRIMARY KEY,
      staff_id TEXT NOT NULL,
      staff_name TEXT NOT NULL,
      clock_in_at TEXT NOT NULL,
      clock_out_at TEXT,
      minutes_worked INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_suite_att_in ON suite_staff_attendance(clock_in_at);
  `);
}

function readUpiConfig() {
  return {
    vpa: getSettingValue('suite_upi_vpa') || '',
    name: getSettingValue('suite_upi_name') || getSettingValue('business_name') || 'Store',
    phone: getSettingValue('suite_eod_phone') || '',
  };
}

function readKdsSlaConfig() {
  return {
    warnMinutes: Math.max(1, Number(getSettingValue('suite_kds_sla_warn_min') || 10) || 10),
    critMinutes: Math.max(2, Number(getSettingValue('suite_kds_sla_crit_min') || 15) || 15),
    soundEnabled: (getSettingValue('suite_kds_sla_sound') || 'true') !== 'false',
  };
}

export const suiteModernRoutes = Router();

// #1 — UPI Dynamic QR Code (100% offline SVG via qrcode)
suiteModernRoutes.get('/upi-config', requirePermission('settings.view'), (_req, res) => {
  res.json(readUpiConfig());
});

suiteModernRoutes.put('/upi-config', requirePermission('settings.manage'), (req, res) => {
  const body = req.body as { vpa?: string; name?: string; phone?: string };
  if (body.vpa !== undefined) setSettingValue('suite_upi_vpa', String(body.vpa).trim());
  if (body.name !== undefined) setSettingValue('suite_upi_name', String(body.name).trim());
  if (body.phone !== undefined) setSettingValue('suite_eod_phone', String(body.phone).trim());
  res.json(readUpiConfig());
});

suiteModernRoutes.get('/upi-qr', async (req, res) => {
  try {
    const cfg = readUpiConfig();
    const vpa = String(req.query.vpa || cfg.vpa || '').trim();
    if (!vpa || !vpa.includes('@')) {
      res.status(400).json({ error: 'Configure a valid UPI ID (example@upi) first.' });
      return;
    }
    const name = String(req.query.name || cfg.name || 'Store').trim();
    const amount = Number(req.query.amount || 0);
    const note = String(req.query.note || '').trim();
    const params = new URLSearchParams({ pa: vpa, pn: name, cu: 'INR' });
    if (Number.isFinite(amount) && amount > 0) params.set('am', amount.toFixed(2));
    if (note) params.set('tn', note.slice(0, 60));
    const uri = `upi://pay?${params.toString()}`;
    const svg = await QRCode.toString(uri, { type: 'svg', margin: 1, width: 220 });
    res.json({ uri, svg, vpa, name, amount: Number.isFinite(amount) ? amount : 0 });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'QR generation failed' });
  }
});

// #3 — Kitchen Prep Timer SLA Escalation Config
suiteModernRoutes.get('/kds-sla', (_req, res) => {
  res.json(readKdsSlaConfig());
});

suiteModernRoutes.put('/kds-sla', requirePermission('settings.manage'), (req, res) => {
  const body = req.body as { warnMinutes?: number; critMinutes?: number; soundEnabled?: boolean };
  const warn = Math.max(1, Math.min(120, Math.round(Number(body.warnMinutes || 10))));
  const crit = Math.max(warn + 1, Math.min(180, Math.round(Number(body.critMinutes || 15))));
  setSettingValue('suite_kds_sla_warn_min', String(warn));
  setSettingValue('suite_kds_sla_crit_min', String(crit));
  if (body.soundEnabled !== undefined) {
    setSettingValue('suite_kds_sla_sound', body.soundEnabled ? 'true' : 'false');
  }
  res.json(readKdsSlaConfig());
});

// #5 — Daily End-of-Day Summary (copy / WhatsApp share)
suiteModernRoutes.get('/eod-summary', requirePermission('reports.view'), (req, res) => {
  const db = getDatabase();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ''))
    ? String(req.query.date)
    : suiteTodayDate();
  const storeName = getSettingValue('business_name') || 'Naume RMS and POS';

  const totals = db
    .prepare(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue
       FROM bills WHERE substr(created_at, 1, 10) = ? AND payment_status = 'paid'`,
    )
    .get(date) as { orders: number; revenue: number };

  const expRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_minor), 0) AS minor
       FROM expenses WHERE incurred_on = ? AND voided_at IS NULL`,
    )
    .get(date) as { minor: number };
  const expenses = Number((expRow.minor / 100).toFixed(2));

  const billRows = db
    .prepare(
      `SELECT payment_details FROM bills WHERE substr(created_at, 1, 10) = ? AND payment_status = 'paid'`,
    )
    .all(date) as Array<{ payment_details: string | null }>;
  const tenders: Record<string, number> = { UPI: 0, Cash: 0, Card: 0, Other: 0 };
  for (const row of billRows) {
    if (!row.payment_details) continue;
    try {
      const parsed = JSON.parse(row.payment_details);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const line of list) {
        const amt = Number(line?.amount || 0);
        const m = String(line?.method || '').toLowerCase();
        if (m.includes('upi')) tenders.UPI += amt;
        else if (m === 'cash') tenders.Cash += amt;
        else if (m === 'card') tenders.Card += amt;
        else tenders.Other += amt;
      }
    } catch {
      // Ignore malformed legacy payment JSON
    }
  }

  const topItems = db
    .prepare(
      `SELECT oi.product_name AS name, SUM(oi.quantity) AS qty, SUM(oi.total) AS sales
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE substr(o.created_at, 1, 10) = ? AND o.status != 'cancelled'
       GROUP BY oi.product_name ORDER BY qty DESC LIMIT 5`,
    )
    .all(date) as Array<{ name: string; qty: number; sales: number }>;

  const textLines = [
    `*${storeName} — End of Day Report (${date})*`,
    `Paid Bills: ${totals.orders}`,
    `Total Sales: Rs.${Number(totals.revenue).toFixed(2)}`,
    `UPI: Rs.${tenders.UPI.toFixed(2)} | Cash: Rs.${tenders.Cash.toFixed(2)} | Card: Rs.${tenders.Card.toFixed(2)}`,
    `Expenses: Rs.${expenses.toFixed(2)}`,
    `Net: Rs.${(Number(totals.revenue) - expenses).toFixed(2)}`,
    ...(topItems.length
      ? ['', 'Top Items:', ...topItems.map((it, i) => `${i + 1}. ${it.name} x${it.qty}`)]
      : []),
  ];
  const shareText = textLines.join('\n');
  const phone = String(getSettingValue('suite_eod_phone') || '').replace(/\D/g, '');
  const whatsappUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(shareText)}`
    : `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  res.json({
    date,
    storeName,
    orders: totals.orders,
    revenue: Number(Number(totals.revenue).toFixed(2)),
    expenses,
    net: Number((Number(totals.revenue) - expenses).toFixed(2)),
    tenders,
    topItems,
    shareText,
    whatsappUrl,
  });
});

// #6 — QSR Token Display TV Board (no PII, safe for wall TV)
suiteModernRoutes.get('/token-board', (_req, res) => {
  const db = getDatabase();
  const sla = readKdsSlaConfig();
  const rows = db
    .prepare(
      `SELECT id, order_number, type, status, created_at, updated_at
       FROM orders
       WHERE status IN ('pending', 'confirmed', 'preparing', 'ready')
       ORDER BY created_at ASC LIMIT 40`,
    )
    .all() as Array<{
    id: string;
    order_number: string;
    type: string;
    status: string;
    created_at: string;
    updated_at: string;
  }>;

  const nowMs = Date.now();
  const mapItem = (r: (typeof rows)[number]) => {
    const mins = Math.max(0, Math.floor((nowMs - new Date(r.created_at).getTime()) / 60000));
    const slaState = mins >= sla.critMinutes ? 'crit' : mins >= sla.warnMinutes ? 'warn' : 'ok';
    return {
      id: r.id,
      token: r.order_number,
      type: r.type,
      status: r.status,
      elapsedMinutes: mins,
      slaState,
    };
  };

  res.json({
    sla,
    storeName: getSettingValue('business_name') || 'Naume RMS and POS',
    preparing: rows.filter((r) => r.status !== 'ready').map(mapItem),
    ready: rows.filter((r) => r.status === 'ready').map(mapItem),
  });
});

// #7 — Staff Attendance & Monthly Payroll CSV Export
suiteModernRoutes.get('/attendance', requirePermission('staff.view'), (req, res) => {
  ensureAttendanceTable();
  const db = getDatabase();
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
    ? String(req.query.month)
    : suiteTodayDate().slice(0, 7);

  const records = db
    .prepare(
      `SELECT * FROM suite_staff_attendance
       WHERE substr(clock_in_at, 1, 7) = ?
       ORDER BY clock_in_at DESC LIMIT 200`,
    )
    .all(month) as Array<{
    id: string;
    staff_id: string;
    staff_name: string;
    clock_in_at: string;
    clock_out_at: string | null;
    minutes_worked: number;
    note: string | null;
  }>;

  const byStaff = new Map<string, { staffName: string; shifts: number; totalMinutes: number }>();
  for (const r of records) {
    const prev = byStaff.get(r.staff_name) || {
      staffName: r.staff_name,
      shifts: 0,
      totalMinutes: 0,
    };
    prev.shifts += 1;
    prev.totalMinutes += r.minutes_worked || 0;
    byStaff.set(r.staff_name, prev);
  }

  res.json({
    month,
    records,
    summary: [...byStaff.values()].map((s) => ({
      ...s,
      totalHours: Number((s.totalMinutes / 60).toFixed(2)),
    })),
  });
});

suiteModernRoutes.post('/attendance/punch', (req, res) => {
  ensureAttendanceTable();
  const db = getDatabase();
  const body = req.body as { staffName?: string; note?: string };
  const actorId = suiteActorId(req) || 'local';
  const staffName = String(body.staffName || '').trim() || actorId;
  const nowIso = suiteNowIso();

  const open = db
    .prepare(
      `SELECT * FROM suite_staff_attendance WHERE lower(staff_name) = lower(?) AND clock_out_at IS NULL ORDER BY clock_in_at DESC LIMIT 1`,
    )
    .get(staffName) as { id: string; clock_in_at: string } | undefined;

  if (open) {
    const mins = Math.max(
      1,
      Math.round((new Date(nowIso).getTime() - new Date(open.clock_in_at).getTime()) / 60000),
    );
    db.prepare(
      `UPDATE suite_staff_attendance SET clock_out_at = ?, minutes_worked = ?, note = COALESCE(?, note) WHERE id = ?`,
    ).run(nowIso, mins, body.note || null, open.id);
    res.json({ action: 'clock_out', staffName, minutesWorked: mins, clockOutAt: nowIso });
    return;
  }

  const id = randomUUID();
  db.prepare(
    `INSERT INTO suite_staff_attendance (id, staff_id, staff_name, clock_in_at, minutes_worked, note, created_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`,
  ).run(id, actorId, staffName, nowIso, body.note || null, nowIso);
  res.json({ action: 'clock_in', id, staffName, clockInAt: nowIso });
});

suiteModernRoutes.get('/attendance/export.csv', requirePermission('staff.view'), (req, res) => {
  ensureAttendanceTable();
  const db = getDatabase();
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
    ? String(req.query.month)
    : suiteTodayDate().slice(0, 7);
  const rows = db
    .prepare(
      `SELECT staff_name, clock_in_at, clock_out_at, minutes_worked, note
       FROM suite_staff_attendance WHERE substr(clock_in_at, 1, 7) = ? ORDER BY clock_in_at ASC`,
    )
    .all(month) as Array<{
    staff_name: string;
    clock_in_at: string;
    clock_out_at: string | null;
    minutes_worked: number;
    note: string | null;
  }>;
  const esc = (v: string | number | null) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [
    'Staff Name,Clock In,Clock Out,Minutes Worked,Hours,Note',
    ...rows.map((r) =>
      [
        esc(r.staff_name),
        esc(r.clock_in_at),
        esc(r.clock_out_at || ''),
        r.minutes_worked,
        (r.minutes_worked / 60).toFixed(2),
        esc(r.note || ''),
      ].join(','),
    ),
  ].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="attendance-${month}.csv"`);
  res.send(csv);
});
