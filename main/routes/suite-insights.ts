import { Router, Request, Response } from 'express';
import { getDatabase } from '../db';
import { requirePermission } from '../services/authorization';

export const suiteInsightsRoutes = Router();

const TIME_SLOTS = [
  '04:00am - 08:00am',
  '08:00am - 12:00pm',
  '12:00pm - 04:00pm',
  '04:00pm - 08:00pm',
  '08:00pm - 12:00am',
  '12:00am - 04:00am',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function resolveDateRange(req: Request): { from: string; to: string } {
  const preset = String(req.query.preset || 'today');
  const today = new Date();
  const y = new Date(today);
  y.setDate(y.getDate() - 1);
  if (preset === 'yesterday') return { from: toIsoDate(y), to: toIsoDate(y) };
  if (preset === '7d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: toIsoDate(start), to: toIsoDate(today) };
  }
  if (preset === '30d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { from: toIsoDate(start), to: toIsoDate(today) };
  }
  if (preset === 'this_month') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: toIsoDate(start), to: toIsoDate(today) };
  }
  if (preset === 'last_month') {
    const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const end = new Date(today.getFullYear(), today.getMonth(), 0);
    return { from: toIsoDate(start), to: toIsoDate(end) };
  }
  if (preset === 'custom' && req.query.from && req.query.to) {
    return { from: String(req.query.from).slice(0, 10), to: String(req.query.to).slice(0, 10) };
  }
  return { from: toIsoDate(today), to: toIsoDate(today) };
}

function bucketIndex(isoTs: string | null): number {
  if (!isoTs) return 2;
  const d = new Date(isoTs);
  if (Number.isNaN(d.getTime())) return 2;
  const h = d.getHours();
  if (h >= 4 && h < 8) return 0;
  if (h >= 8 && h < 12) return 1;
  if (h >= 12 && h < 16) return 2;
  if (h >= 16 && h < 20) return 3;
  if (h >= 20) return 4;
  return 5;
}

function parsePaymentMethod(paymentDetails: string | null): Record<string, number> {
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
    // Non-JSON legacy payment details safely fall back to other
  }
  return out;
}

suiteInsightsRoutes.get(
  '/insights',
  requirePermission('reports.view'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const { from, to } = resolveDateRange(req);
      const startIso = from;
      const endIso = to;

      const orders = db
        .prepare(
          `SELECT id, type, status, total, discount_amount, online_platform, created_at
         FROM orders WHERE substr(created_at, 1, 10) BETWEEN ? AND ?`,
        )
        .all(startIso, endIso) as Array<{
        id: string;
        type: string | null;
        status: string;
        total: number;
        discount_amount: number;
        online_platform: string | null;
        created_at: string;
      }>;

      const bills = db
        .prepare(
          `SELECT id, order_id, total, paid_amount, balance, payment_status, payment_details, created_at
         FROM bills WHERE substr(created_at, 1, 10) BETWEEN ? AND ?`,
        )
        .all(startIso, endIso) as Array<{
        id: string;
        order_id: string;
        total: number;
        paid_amount: number;
        balance: number;
        payment_status: string;
        payment_details: string | null;
        created_at: string;
      }>;

      const series = TIME_SLOTS.map((label) => ({ label, dineIn: 0, pickUp: 0, delivery: 0 }));
      let totalSales = 0;
      let dineInTotal = 0;
      let pickUpTotal = 0;
      let deliveryTotal = 0;
      let onlineTotal = 0;
      let successfulCount = 0;
      let complimentaryCount = 0;
      let cancelledCount = 0;

      for (const o of orders) {
        if (o.status === 'cancelled' || o.status === 'voided') {
          cancelledCount += 1;
          continue;
        }
        successfulCount += 1;
        const amt = Number(o.total || 0);
        if (amt === 0) complimentaryCount += 1;
        totalSales += amt;
        const idx = bucketIndex(o.created_at);
        const t = String(o.type || '').toLowerCase();
        if (t.includes('deliv')) {
          deliveryTotal += amt;
          series[idx].delivery += amt;
        } else if (t.includes('take') || t.includes('pick') || t.includes('counter')) {
          pickUpTotal += amt;
          series[idx].pickUp += amt;
        } else {
          dineInTotal += amt;
          series[idx].dineIn += amt;
        }
        if (o.online_platform) onlineTotal += amt;
      }

      const tenders: Record<string, number> = {
        cash: 0,
        card: 0,
        upi: 0,
        other: 0,
        due: 0,
        notPaid: 0,
      };
      for (const b of bills) {
        if (b.payment_status === 'unpaid') {
          tenders.notPaid += Number(b.balance || b.total || 0);
          continue;
        }
        const split = parsePaymentMethod(b.payment_details);
        const keys = Object.keys(split);
        if (keys.length === 0) {
          tenders.other += Number(b.paid_amount || 0);
        } else {
          for (const k of keys) {
            if (k in tenders) tenders[k] += split[k];
            else tenders.other += split[k];
          }
        }
      }

      const itemsAgg = db
        .prepare(
          `SELECT product_name AS name,
                SUM(quantity) AS qty,
                SUM(total) AS revenue
         FROM order_items
         WHERE substr(created_at, 1, 10) BETWEEN ? AND ? AND status NOT IN ('cancelled','voided')
         GROUP BY product_name
         ORDER BY revenue DESC`,
        )
        .all(startIso, endIso) as Array<{ name: string; qty: number; revenue: number }>;

      const topItems = itemsAgg.slice(0, 5);
      const lowItems = [...itemsAgg].reverse().slice(0, 5);

      const lastClosure = db
        .prepare(
          `SELECT opening_float_cents, expected_cash_cents, counted_cash_cents, variance_cents, business_date
         FROM cash_closures ORDER BY created_at DESC LIMIT 1`,
        )
        .get() as
        | {
            opening_float_cents: number;
            expected_cash_cents: number;
            counted_cash_cents: number;
            variance_cents: number;
            business_date: string;
          }
        | undefined;

      const opening = lastClosure ? lastClosure.opening_float_cents / 100 : 0;
      const closing = lastClosure ? lastClosure.counted_cash_cents / 100 : 0;
      const missingAmount = Number((opening + tenders.cash - closing).toFixed(2));

      res.json({
        range: { from, to },
        totalSales: Number(totalSales.toFixed(2)),
        totalOrders: orders.length,
        counts: {
          successful: successfulCount,
          complimentary: complimentaryCount,
          cancelled: cancelledCount,
        },
        channels: {
          dineIn: Number(dineInTotal.toFixed(2)),
          pickUp: Number(pickUpTotal.toFixed(2)),
          delivery: Number(deliveryTotal.toFixed(2)),
          online: Number(onlineTotal.toFixed(2)),
        },
        tenders: Object.fromEntries(
          Object.entries(tenders).map(([k, v]) => [k, Number(v.toFixed(2))]),
        ),
        series,
        topItems,
        lowItems,
        cashFormula: {
          opening,
          cashBills: Number(tenders.cash.toFixed(2)),
          closing,
          missingAmount,
          businessDate: lastClosure?.business_date || to,
        },
      });
    } catch (error) {
      console.error('[Suite Insights] error:', error);
      res.status(500).json({ error: 'Failed to load insights' });
    }
  },
);

suiteInsightsRoutes.get(
  '/risk-analysis',
  requirePermission('reports.view'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const { from, to } = resolveDateRange(req);
      const startIso = from;
      const endIso = to;

      const cancellations = db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(total), 0) AS amt
         FROM orders WHERE status IN ('cancelled','voided') AND substr(created_at, 1, 10) BETWEEN ? AND ?`,
        )
        .get(startIso, endIso) as { cnt: number; amt: number };

      const discounts = db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(discount_amount), 0) AS amt
         FROM bills WHERE discount_amount > 0 AND substr(created_at, 1, 10) BETWEEN ? AND ?`,
        )
        .get(startIso, endIso) as { cnt: number; amt: number };

      const complimentary = db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(subtotal), 0) AS amt
         FROM orders WHERE total = 0 AND subtotal > 0 AND substr(created_at, 1, 10) BETWEEN ? AND ?`,
        )
        .get(startIso, endIso) as { cnt: number; amt: number };

      const priceOverrides = db
        .prepare(
          `SELECT COUNT(*) AS cnt,
                COALESCE(SUM(MAX(0, (COALESCE(original_unit_price, unit_price) - unit_price) * quantity)), 0) AS amt
         FROM order_items WHERE price_overridden = 1 AND substr(created_at, 1, 10) BETWEEN ? AND ?`,
        )
        .get(startIso, endIso) as { cnt: number; amt: number };

      const unbilledOrders = db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(o.total), 0) AS amt
         FROM orders o LEFT JOIN bills b ON b.order_id = o.id
         WHERE b.id IS NULL AND o.status NOT IN ('cancelled','voided') AND substr(o.created_at, 1, 10) BETWEEN ? AND ?`,
        )
        .get(startIso, endIso) as { cnt: number; amt: number };

      const reprints = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM order_audit_log
         WHERE lower(action) LIKE '%print%' AND substr(created_at, 1, 10) BETWEEN ? AND ?`,
        )
        .get(startIso, endIso) as { cnt: number };

      const expenses = db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_minor), 0) AS minor
         FROM expenses WHERE voided_at IS NULL AND incurred_on BETWEEN ? AND ?`,
        )
        .get(from, to) as { cnt: number; minor: number };

      const waived = db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(balance), 0) AS amt
         FROM bills WHERE payment_status = 'partial' AND balance > 0 AND created_at BETWEEN ? AND ?`,
        )
        .get(startIso, endIso) as { cnt: number; amt: number };

      const manual = db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(paid_amount), 0) AS amt
         FROM bills WHERE lower(COALESCE(payment_details,'')) LIKE '%cash%' AND created_at BETWEEN ? AND ?`,
        )
        .get(startIso, endIso) as { cnt: number; amt: number };

      const staffRisk = db
        .prepare(
          `SELECT COALESCE(u.name, 'Unknown') AS staffName,
                COUNT(*) AS events
         FROM order_audit_log l LEFT JOIN users u ON u.id = l.actor_user_id
         WHERE l.created_at BETWEEN ? AND ?
           AND (lower(l.action) LIKE '%cancel%' OR lower(l.action) LIKE '%void%' OR lower(l.action) LIKE '%discount%' OR lower(l.action) LIKE '%override%')
         GROUP BY staffName ORDER BY events DESC LIMIT 8`,
        )
        .all(startIso, endIso) as Array<{ staffName: string; events: number }>;

      const areas = [
        {
          key: 'manual',
          title: 'Unverified / Cash Payments',
          count: manual.cnt,
          exposure: Number((manual.amt || 0).toFixed(2)),
          severity: manual.amt > 5000 ? 'high' : manual.amt > 1000 ? 'medium' : 'low',
          noticed: `${manual.cnt} cash-settled bills recorded without digital bank verification.`,
          whyMatters:
            'Cash and manual tenders can be altered or under-reported if drawer reconciliation is skipped.',
          action: 'Run daily note/coin Cash Denomination counts and encourage UPI/Card clearing.',
        },
        {
          key: 'discounts',
          title: 'Discounts Applied',
          count: discounts.cnt,
          exposure: Number((discounts.amt || 0).toFixed(2)),
          severity: discounts.amt > 2000 ? 'high' : discounts.amt > 500 ? 'medium' : 'low',
          noticed: `${discounts.cnt} bills received manual or automatic discounts.`,
          whyMatters: 'Repeated ad-hoc discounts quietly erode gross food margins.',
          action: 'Require manager PIN for custom discounts and configure capped coupon rules.',
        },
        {
          key: 'expenses',
          title: 'Cash / Petty Expenses',
          count: expenses.cnt,
          exposure: Number(((expenses.minor || 0) / 100).toFixed(2)),
          severity: expenses.minor > 500000 ? 'high' : expenses.minor > 100000 ? 'medium' : 'low',
          noticed: `${expenses.cnt} non-voided expense entries logged in this range.`,
          whyMatters: 'Unverified cash payouts distort shift closing variance.',
          action: 'Attach bill references and review Expense Master categories weekly.',
        },
        {
          key: 'cancellations',
          title: 'Cancelled / Voided Orders',
          count: cancellations.cnt,
          exposure: Number((cancellations.amt || 0).toFixed(2)),
          severity: cancellations.cnt >= 5 ? 'high' : cancellations.cnt >= 2 ? 'medium' : 'low',
          noticed: `${cancellations.cnt} cancelled or voided orders detected.`,
          whyMatters: 'Post-KOT cancellations can hide unbilled takeaway sales or kitchen wastage.',
          action: 'Audit cancellation reasons and compare void events by staff member.',
        },
        {
          key: 'complimentary',
          title: 'Complimentary / NC Bills',
          count: complimentary.cnt,
          exposure: Number((complimentary.amt || 0).toFixed(2)),
          severity: complimentary.amt > 1000 ? 'high' : complimentary.cnt > 0 ? 'medium' : 'low',
          noticed: `${complimentary.cnt} zero-value bills with non-zero item subtotals.`,
          whyMatters: 'Unapproved NC items bypass cash/card capture completely.',
          action: 'Limit complimentary authority to managers and tag recipient reason.',
        },
        {
          key: 'kot',
          title: 'Orders / KOT Without Bill',
          count: unbilledOrders.cnt,
          exposure: Number((unbilledOrders.amt || 0).toFixed(2)),
          severity: unbilledOrders.cnt >= 3 ? 'high' : unbilledOrders.cnt >= 1 ? 'medium' : 'low',
          noticed: `${unbilledOrders.cnt} active/completed orders currently have no generated bill.`,
          whyMatters:
            'Items prepared in kitchen without a settled bill represent direct revenue leakage.',
          action: 'Close or bill all open running orders before ending the business day.',
        },
        {
          key: 'reprints',
          title: 'Bill Reprints',
          count: reprints.cnt,
          exposure: 0,
          severity: reprints.cnt >= 10 ? 'high' : reprints.cnt >= 4 ? 'medium' : 'low',
          noticed: `${reprints.cnt} print audit events logged for orders/bills.`,
          whyMatters: 'Excessive bill reprints can indicate re-using old receipts for cash tables.',
          action: 'Mark duplicate copies clearly and review shift-wise reprint spikes.',
        },
        {
          key: 'price',
          title: 'Item Price Overrides',
          count: priceOverrides.cnt,
          exposure: Number((priceOverrides.amt || 0).toFixed(2)),
          severity: priceOverrides.amt > 500 ? 'high' : priceOverrides.cnt > 0 ? 'medium' : 'low',
          noticed: `${priceOverrides.cnt} order lines had unit price manually overridden.`,
          whyMatters: 'Downward price overrides bypass discount reporting.',
          action: 'Review override reasons and restrict item price override permission.',
        },
        {
          key: 'waived',
          title: 'Partial / Waived Balances',
          count: waived.cnt,
          exposure: Number((waived.amt || 0).toFixed(2)),
          severity: waived.amt > 1000 ? 'high' : waived.cnt > 0 ? 'medium' : 'low',
          noticed: `${waived.cnt} bills remain partially settled with open balance.`,
          whyMatters: 'Outstanding balances age quickly without structured Due Payment tracking.',
          action: 'Move credit bills into Due Payments Ledger and follow up weekly.',
        },
      ];

      const totalExposure = Number(areas.reduce((sum, a) => sum + a.exposure, 0).toFixed(2));
      const totalInstances = areas.reduce((sum, a) => sum + a.count, 0);
      res.json({ range: { from, to }, totalExposure, totalInstances, areas, staffRisk });
    } catch (error) {
      console.error('[Suite Risk] error:', error);
      res.status(500).json({ error: 'Failed to load risk analysis' });
    }
  },
);

suiteInsightsRoutes.get(
  '/reports/kot-history',
  requirePermission('reports.view'),
  (req: Request, res: Response) => {
    const db = getDatabase();
    const { from, to } = resolveDateRange(req);
    const rows = db
      .prepare(
        `SELECT o.id, o.order_number AS orderNumber, o.type, o.status, o.created_at AS createdAt,
              o.cooking_started_at AS cookingStartedAt, o.ready_at AS readyAt,
              b.bill_number AS billNumber, b.printed_at AS billPrintedAt,
              COUNT(oi.id) AS itemCount,
              GROUP_CONCAT(oi.product_name || ' x' || oi.quantity, ', ') AS itemsSummary
       FROM orders o
       LEFT JOIN order_items oi ON oi.order_id = o.id AND oi.status NOT IN ('voided')
       LEFT JOIN bills b ON b.order_id = o.id
       WHERE substr(o.created_at, 1, 10) BETWEEN ? AND ?
       GROUP BY o.id ORDER BY o.created_at DESC LIMIT 200`,
      )
      .all(from, to) as Array<Record<string, unknown>>;

    const enriched = rows.map((r) => {
      const start = r.cookingStartedAt
        ? new Date(String(r.cookingStartedAt)).getTime()
        : new Date(String(r.createdAt)).getTime();
      const end = r.readyAt ? new Date(String(r.readyAt)).getTime() : null;
      const durationMin = end && start && end >= start ? Math.round((end - start) / 60000) : null;
      return { ...r, usedInBill: Boolean(r.billNumber), durationMin };
    });
    res.json({ range: { from, to }, rows: enriched });
  },
);

suiteInsightsRoutes.get(
  '/reports/hsn-summary',
  requirePermission('reports.view'),
  (req: Request, res: Response) => {
    const db = getDatabase();
    const { from, to } = resolveDateRange(req);
    const rows = db
      .prepare(
        `SELECT COALESCE(NULLIF(TRIM(p.hsn_code), ''), '9963') AS hsnCode,
              COALESCE(p.name, oi.product_name) AS sampleItem,
              COUNT(oi.id) AS lineCount,
              SUM(oi.quantity) AS totalQty,
              SUM(oi.subtotal) AS taxableValue,
              SUM(oi.tax_amount) AS totalTax,
              SUM(oi.total) AS invoiceValue
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE substr(oi.created_at, 1, 10) BETWEEN ? AND ? AND oi.status NOT IN ('cancelled','voided')
       GROUP BY hsnCode ORDER BY taxableValue DESC`,
      )
      .all(from, to) as Array<{
      hsnCode: string;
      sampleItem: string;
      lineCount: number;
      totalQty: number;
      taxableValue: number;
      totalTax: number;
      invoiceValue: number;
    }>;

    res.json({
      range: { from, to },
      rows: rows.map((r) => ({
        ...r,
        taxableValue: Number((r.taxableValue || 0).toFixed(2)),
        cgst: Number(((r.totalTax || 0) / 2).toFixed(2)),
        sgst: Number(((r.totalTax || 0) / 2).toFixed(2)),
        igst: 0,
        totalTax: Number((r.totalTax || 0).toFixed(2)),
        invoiceValue: Number((r.invoiceValue || 0).toFixed(2)),
      })),
    });
  },
);

suiteInsightsRoutes.get(
  '/reports/fcr',
  requirePermission('reports.view'),
  (req: Request, res: Response) => {
    const db = getDatabase();
    const { from, to } = resolveDateRange(req);
    const rows = db
      .prepare(
        `SELECT oi.product_name AS itemName,
              SUM(oi.quantity) AS qtySold,
              SUM(oi.total) AS salesValue,
              SUM(COALESCE(oi.ingredient_cost, 0) * oi.quantity) AS theoreticalCost
       FROM order_items oi
       WHERE substr(oi.created_at, 1, 10) BETWEEN ? AND ? AND oi.status NOT IN ('cancelled','voided')
       GROUP BY oi.product_name ORDER BY salesValue DESC LIMIT 100`,
      )
      .all(from, to) as Array<{
      itemName: string;
      qtySold: number;
      salesValue: number;
      theoreticalCost: number;
    }>;

    res.json({
      range: { from, to },
      rows: rows.map((r) => {
        const margin = r.salesValue - r.theoreticalCost;
        const foodCostPct =
          r.salesValue > 0 ? Number(((r.theoreticalCost / r.salesValue) * 100).toFixed(1)) : 0;
        return {
          ...r,
          salesValue: Number(r.salesValue.toFixed(2)),
          theoreticalCost: Number(r.theoreticalCost.toFixed(2)),
          margin: Number(margin.toFixed(2)),
          foodCostPct,
        };
      }),
    });
  },
);

suiteInsightsRoutes.get(
  '/reports/reprint-audit',
  requirePermission('reports.view'),
  (req: Request, res: Response) => {
    const db = getDatabase();
    const { from, to } = resolveDateRange(req);
    const rows = db
      .prepare(
        `SELECT l.id, l.order_id AS orderId, l.action, l.created_at AS createdAt,
              COALESCE(u.name, 'System') AS actorName, l.details_json AS detailsJson
       FROM order_audit_log l LEFT JOIN users u ON u.id = l.actor_user_id
       WHERE lower(l.action) LIKE '%print%' AND substr(l.created_at, 1, 10) BETWEEN ? AND ?
       ORDER BY l.created_at DESC LIMIT 200`,
      )
      .all(from, to);
    res.json({ range: { from, to }, rows });
  },
);

suiteInsightsRoutes.get(
  '/reports/favorites',
  requirePermission('reports.view'),
  (_req: Request, res: Response) => {
    const db = getDatabase();
    const rows = db.prepare('SELECT report_key FROM pp_report_favorites').all() as Array<{
      report_key: string;
    }>;
    res.json({ favorites: rows.map((r) => r.report_key) });
  },
);

suiteInsightsRoutes.put(
  '/reports/favorites',
  requirePermission('reports.view'),
  (req: Request, res: Response) => {
    const db = getDatabase();
    const key = String(req.body?.report_key || '').trim();
    if (!key) return res.status(400).json({ error: 'report_key required' });
    const exists = db.prepare('SELECT 1 FROM pp_report_favorites WHERE report_key = ?').get(key);
    if (exists) {
      db.prepare('DELETE FROM pp_report_favorites WHERE report_key = ?').run(key);
      res.json({ report_key: key, favorited: false });
    } else {
      db.prepare('INSERT INTO pp_report_favorites (report_key, created_at) VALUES (?, ?)').run(
        key,
        new Date().toISOString(),
      );
      res.json({ report_key: key, favorited: true });
    }
  },
);
