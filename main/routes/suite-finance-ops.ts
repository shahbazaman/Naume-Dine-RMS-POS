import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { getDatabase, withTxn } from '../db';
import { requirePermission } from '../services/authorization';
import { suiteActorId } from './suite-shared';

export const suiteFinanceOpsRoutes = Router();

function nowIso(): string {
  return new Date().toISOString();
}
function todayDate(): string {
  return nowIso().slice(0, 10);
}

// Sub-Order Types (AC, Non-AC, Garden, Bar, etc.)
suiteFinanceOpsRoutes.get('/sub-order-types', requirePermission('settings.view'), (_req, res) => {
  res.json(
    getDatabase()
      .prepare('SELECT * FROM pp_sub_order_types ORDER BY sort_order ASC, created_at ASC')
      .all(),
  );
});

suiteFinanceOpsRoutes.post(
  '/sub-order-types',
  requirePermission('settings.manage'),
  (req: Request, res: Response) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name is required' });
    const id = `sot-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        `INSERT INTO pp_sub_order_types (id, name, parent_type, area_label, is_active, sort_order, created_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        id,
        name,
        String(req.body?.parent_type || 'dine_in'),
        req.body?.area_label || null,
        Number(req.body?.sort_order || 0),
        nowIso(),
      );
    res.status(201).json({ id, name });
  },
);

suiteFinanceOpsRoutes.patch(
  '/sub-order-types/:id/toggle',
  requirePermission('settings.manage'),
  (req, res) => {
    const db = getDatabase();
    const row = db
      .prepare('SELECT is_active FROM pp_sub_order_types WHERE id = ?')
      .get(String(req.params.id)) as { is_active: number } | undefined;
    if (!row) return res.status(404).json({ error: 'Not found' });
    db.prepare('UPDATE pp_sub_order_types SET is_active = ? WHERE id = ?').run(
      row.is_active ? 0 : 1,
      String(req.params.id),
    );
    res.json({ id: req.params.id, is_active: row.is_active ? 0 : 1 });
  },
);

// Due Payments Ledger & Settlements
suiteFinanceOpsRoutes.get('/due-payments', requirePermission('expenses.view'), (_req, res) => {
  const db = getDatabase();
  const rows = db.prepare('SELECT * FROM pp_due_payments ORDER BY created_at DESC').all() as Array<{
    id: string;
  }>;
  const settlements = db.prepare(
    'SELECT * FROM pp_due_settlements WHERE due_id = ? ORDER BY settled_at DESC',
  );
  res.json(rows.map((r) => ({ ...r, settlements: settlements.all(r.id) })));
});

suiteFinanceOpsRoutes.post(
  '/due-payments',
  requirePermission('expenses.manage'),
  (req: Request, res: Response) => {
    const customerName = String(req.body?.customer_name || '').trim();
    const totalDue = Number(req.body?.total_due || 0);
    if (!customerName || totalDue <= 0)
      return res.status(400).json({ error: 'Customer name and amount > 0 required' });
    const id = `due-${randomUUID().slice(0, 8)}`;
    const ts = nowIso();
    getDatabase()
      .prepare(
        `INSERT INTO pp_due_payments (id, bill_id, bill_number, customer_id, customer_name, customer_phone, total_due, paid_amount, balance, due_date, status, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'open', ?, ?, ?, ?)`,
      )
      .run(
        id,
        req.body?.bill_id || null,
        req.body?.bill_number || null,
        req.body?.customer_id || null,
        customerName,
        req.body?.customer_phone || null,
        totalDue,
        totalDue,
        req.body?.due_date || null,
        req.body?.notes || null,
        suiteActorId(req),
        ts,
        ts,
      );
    res.status(201).json({ id, balance: totalDue });
  },
);

suiteFinanceOpsRoutes.post(
  '/due-payments/:id/settle',
  requirePermission('expenses.pay'),
  (req: Request, res: Response) => {
    const amount = Number(req.body?.amount || 0);
    if (amount <= 0) return res.status(400).json({ error: 'Settlement amount must be > 0' });
    const db = getDatabase();
    const id = String(req.params.id);
    const due = db.prepare('SELECT * FROM pp_due_payments WHERE id = ?').get(id) as
      | { id: string; total_due: number; paid_amount: number; balance: number }
      | undefined;
    if (!due) return res.status(404).json({ error: 'Due payment record not found' });
    if (amount > due.balance + 0.01)
      return res.status(400).json({ error: 'Amount exceeds remaining balance' });
    const ts = nowIso();
    const nextPaid = Number((due.paid_amount + amount).toFixed(2));
    const nextBalance = Math.max(0, Number((due.total_due - nextPaid).toFixed(2)));
    const status = nextBalance === 0 ? 'settled' : 'partial';

    withTxn(() => {
      db.prepare(
        `INSERT INTO pp_due_settlements (id, due_id, amount, method, reference_no, settled_at, created_by, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        `dst-${randomUUID().slice(0, 8)}`,
        id,
        amount,
        String(req.body?.method || 'cash'),
        req.body?.reference_no || null,
        ts,
        suiteActorId(req),
        req.body?.notes || null,
      );
      db.prepare(
        'UPDATE pp_due_payments SET paid_amount = ?, balance = ?, status = ?, updated_at = ? WHERE id = ?',
      ).run(nextPaid, nextBalance, status, ts, id);
    });
    res.json({ id, paid_amount: nextPaid, balance: nextBalance, status });
  },
);

// Cash Denominations Calculator (Missing Amount = Opening + Cash Bills - Counted Closing)
suiteFinanceOpsRoutes.get('/denominations', requirePermission('expenses.view'), (_req, res) => {
  res.json(
    getDatabase()
      .prepare('SELECT * FROM pp_cash_denominations ORDER BY created_at DESC LIMIT 50')
      .all(),
  );
});

suiteFinanceOpsRoutes.post(
  '/denominations',
  requirePermission('expenses.manage'),
  (req: Request, res: Response) => {
    const counts =
      req.body?.counts && typeof req.body.counts === 'object'
        ? (req.body.counts as Record<string, number>)
        : {};
    let countedTotal = 0;
    for (const [denom, qty] of Object.entries(counts)) {
      const d = Number(denom);
      const q = Math.max(0, Number(qty || 0));
      if (Number.isFinite(d) && Number.isFinite(q)) countedTotal += d * q;
    }
    const opening = Number(req.body?.opening_amount || 0);
    const cashBills = Number(req.body?.cash_bills_amount || 0);
    const expected = Number((opening + cashBills).toFixed(2));
    countedTotal = Number(countedTotal.toFixed(2));
    const missing = Number((expected - countedTotal).toFixed(2));
    const id = `den-${randomUUID().slice(0, 8)}`;

    getDatabase()
      .prepare(
        `INSERT INTO pp_cash_denominations (id, business_date, opening_amount, cash_bills_amount, closing_expected, counted_total, missing_amount, counts_json, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        String(req.body?.business_date || todayDate()),
        opening,
        cashBills,
        expected,
        countedTotal,
        missing,
        JSON.stringify(counts),
        req.body?.notes || null,
        suiteActorId(req),
        nowIso(),
      );
    res.status(201).json({
      id,
      closing_expected: expected,
      counted_total: countedTotal,
      missing_amount: missing,
    });
  },
);

// Withdrawals & Cash Top-Ups
suiteFinanceOpsRoutes.get('/cash-transfers', requirePermission('expenses.view'), (_req, res) => {
  res.json(
    getDatabase()
      .prepare('SELECT * FROM pp_cash_transfers ORDER BY created_at DESC LIMIT 100')
      .all(),
  );
});

suiteFinanceOpsRoutes.post(
  '/cash-transfers',
  requirePermission('expenses.manage'),
  (req: Request, res: Response) => {
    const type = req.body?.transfer_type === 'top_up' ? 'top_up' : 'withdrawal';
    const amount = Number(req.body?.amount || 0);
    if (amount <= 0) return res.status(400).json({ error: 'Amount must be > 0' });
    const id = `ctf-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        `INSERT INTO pp_cash_transfers (id, transfer_type, category, amount, transfer_date, reference_no, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        type,
        String(
          req.body?.category || (type === 'top_up' ? 'Cash Float' : 'Owner Withdrawal'),
        ).trim(),
        amount,
        String(req.body?.transfer_date || todayDate()),
        req.body?.reference_no || null,
        req.body?.notes || null,
        suiteActorId(req),
        nowIso(),
      );
    res.status(201).json({ id, transfer_type: type, amount });
  },
);
