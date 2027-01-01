import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { getDatabase, withTxn } from '../db';
import { requirePermission } from '../services/authorization';
import { suiteActorId } from './suite-shared';

export const suiteAccountingRoutes = Router();

function nowIso(): string {
  return new Date().toISOString();
}
function todayDate(): string {
  return nowIso().slice(0, 10);
}
function xmlEsc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Chart of Accounts
suiteAccountingRoutes.get('/accounts', requirePermission('reports.view'), (_req, res) => {
  res.json(getDatabase().prepare('SELECT * FROM pp_accounts ORDER BY code ASC').all());
});

suiteAccountingRoutes.post(
  '/accounts',
  requirePermission('settings.manage'),
  (req: Request, res: Response) => {
    const code = String(req.body?.code || '').trim();
    const name = String(req.body?.name || '').trim();
    const type = String(req.body?.account_type || 'expense');
    if (!code || !name) return res.status(400).json({ error: 'Account code and name required' });
    const normal = type === 'asset' || type === 'expense' ? 'debit' : 'credit';
    const id = `acct-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        `INSERT INTO pp_accounts (id, code, name, account_type, group_name, normal_balance, opening_balance, is_system, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`,
      )
      .run(
        id,
        code,
        name,
        type,
        String(req.body?.group_name || type),
        normal,
        Number(req.body?.opening_balance || 0),
        nowIso(),
      );
    res.status(201).json({ id, code, name });
  },
);

// Balanced Double-Entry Journals
suiteAccountingRoutes.get('/journals', requirePermission('reports.view'), (_req, res) => {
  const db = getDatabase();
  const entries = db
    .prepare('SELECT * FROM pp_journal_entries ORDER BY entry_date DESC, created_at DESC LIMIT 100')
    .all() as Array<{ id: string }>;
  const linesStmt = db.prepare(
    `SELECT jl.*, a.code AS account_code, a.name AS account_name
     FROM pp_journal_lines jl JOIN pp_accounts a ON a.id = jl.account_id
     WHERE jl.entry_id = ?`,
  );
  res.json(entries.map((e) => ({ ...e, lines: linesStmt.all(e.id) })));
});

suiteAccountingRoutes.post(
  '/journals',
  requirePermission('settings.manage'),
  (req: Request, res: Response) => {
    const narration = String(req.body?.narration || '').trim();
    const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
    if (!narration || lines.length < 2) {
      return res.status(400).json({ error: 'Narration and at least 2 journal lines required' });
    }
    let totalDebit = 0;
    let totalCredit = 0;
    for (const l of lines) {
      const d = Math.max(0, Number(l.debit || 0));
      const c = Math.max(0, Number(l.credit || 0));
      totalDebit += d;
      totalCredit += c;
    }
    totalDebit = Number(totalDebit.toFixed(2));
    totalCredit = Number(totalCredit.toFixed(2));
    if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.01) {
      return res.status(400).json({
        error: `Journal must be balanced (Debit ${totalDebit} != Credit ${totalCredit})`,
      });
    }

    const db = getDatabase();
    const id = `jrn-${randomUUID().slice(0, 8)}`;
    const entryNumber = `JV-${Date.now().toString().slice(-6)}`;
    const ts = nowIso();
    withTxn(() => {
      db.prepare(
        `INSERT INTO pp_journal_entries (id, entry_number, entry_date, narration, source_type, source_ref, total_debit, total_credit, created_by, created_at)
       VALUES (?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?)`,
      ).run(
        id,
        entryNumber,
        String(req.body?.entry_date || todayDate()),
        narration,
        req.body?.source_ref || null,
        totalDebit,
        totalCredit,
        suiteActorId(req),
        ts,
      );
      const ins = db.prepare(
        `INSERT INTO pp_journal_lines (id, entry_id, account_id, debit, credit, line_memo)
       VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const l of lines) {
        ins.run(
          `jl-${randomUUID().slice(0, 8)}`,
          id,
          String(l.account_id),
          Math.max(0, Number(l.debit || 0)),
          Math.max(0, Number(l.credit || 0)),
          l.line_memo || null,
        );
      }
    });
    res
      .status(201)
      .json({ id, entry_number: entryNumber, total_debit: totalDebit, total_credit: totalCredit });
  },
);

// Idempotent Daily POS Sales Sync into Double-Entry Ledger
suiteAccountingRoutes.post(
  '/sync-pos-sales',
  requirePermission('settings.manage'),
  (req: Request, res: Response) => {
    const date = String(req.body?.date || todayDate()).slice(0, 10);
    const db = getDatabase();
    const ref = `pos-sales:${date}`;
    const existing = db.prepare('SELECT id FROM pp_journal_entries WHERE source_ref = ?').get(ref);
    if (existing)
      return res.json({ synced: false, message: `POS sales for ${date} are already posted.` });

    const agg = db
      .prepare(
        `SELECT COALESCE(SUM(subtotal), 0) AS sub,
              COALESCE(SUM(tax_amount), 0) AS tax,
              COALESCE(SUM(discount_amount), 0) AS disc,
              COALESCE(SUM(paid_amount), 0) AS paid
       FROM bills WHERE substr(created_at, 1, 10) BETWEEN ? AND ? AND payment_status != 'voided'`,
      )
      .get(date, date) as { sub: number; tax: number; disc: number; paid: number };

    const gross = Number(agg.paid || 0);
    if (gross <= 0) return res.json({ synced: false, message: `No paid bills found on ${date}.` });
    const taxHalf = Number(((agg.tax || 0) / 2).toFixed(2));
    const netSales = Number((gross - taxHalf * 2).toFixed(2));

    const id = `jrn-${randomUUID().slice(0, 8)}`;
    const entryNumber = `POS-${date.replaceAll('-', '')}`;
    const ts = nowIso();
    withTxn(() => {
      db.prepare(
        `INSERT INTO pp_journal_entries (id, entry_number, entry_date, narration, source_type, source_ref, total_debit, total_credit, created_by, created_at)
       VALUES (?, ?, ?, ?, 'pos_sync', ?, ?, ?, ?, ?)`,
      ).run(
        id,
        entryNumber,
        date,
        `Daily POS Sales Summary (${date})`,
        ref,
        gross,
        gross,
        suiteActorId(req),
        ts,
      );
      const ins = db.prepare(
        `INSERT INTO pp_journal_lines (id, entry_id, account_id, debit, credit, line_memo) VALUES (?, ?, ?, ?, ?, ?)`,
      );
      ins.run(
        `jl-${randomUUID().slice(0, 8)}`,
        id,
        'acct-1020',
        gross,
        0,
        'Collected POS Receipts',
      );
      ins.run(
        `jl-${randomUUID().slice(0, 8)}`,
        id,
        'acct-4000',
        0,
        Math.max(0, netSales),
        'F&B Sales',
      );
      if (taxHalf > 0) {
        ins.run(`jl-${randomUUID().slice(0, 8)}`, id, 'acct-2100', 0, taxHalf, 'Output CGST');
        ins.run(`jl-${randomUUID().slice(0, 8)}`, id, 'acct-2110', 0, taxHalf, 'Output SGST');
      }
    });
    res.status(201).json({ synced: true, entry_number: entryNumber, amount: gross });
  },
);

function buildAccountBalances() {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT a.id, a.code, a.name, a.account_type AS type, a.group_name AS groupName, a.normal_balance AS normalBalance,
              COALESCE(SUM(jl.debit), 0) AS debit,
              COALESCE(SUM(jl.credit), 0) AS credit
       FROM pp_accounts a
       LEFT JOIN pp_journal_lines jl ON jl.account_id = a.id
       GROUP BY a.id ORDER BY a.code ASC`,
    )
    .all() as Array<{
    id: string;
    code: string;
    name: string;
    type: string;
    groupName: string;
    normalBalance: string;
    debit: number;
    credit: number;
  }>;
  return rows.map((r) => ({
    ...r,
    debit: Number(r.debit.toFixed(2)),
    credit: Number(r.credit.toFixed(2)),
    balance: Number(
      (r.normalBalance === 'debit' ? r.debit - r.credit : r.credit - r.debit).toFixed(2),
    ),
  }));
}

suiteAccountingRoutes.get('/trial-balance', requirePermission('reports.view'), (_req, res) => {
  const rows = buildAccountBalances();
  const totalDebit = Number(rows.reduce((s, r) => s + r.debit, 0).toFixed(2));
  const totalCredit = Number(rows.reduce((s, r) => s + r.credit, 0).toFixed(2));
  res.json({ rows, totalDebit, totalCredit, balanced: Math.abs(totalDebit - totalCredit) <= 0.01 });
});

suiteAccountingRoutes.get('/statements', requirePermission('reports.view'), (_req, res) => {
  const rows = buildAccountBalances();
  const income = rows.filter((r) => r.type === 'income');
  const expenses = rows.filter((r) => r.type === 'expense');
  const assets = rows.filter((r) => r.type === 'asset');
  const liabilities = rows.filter((r) => r.type === 'liability');
  const equity = rows.filter((r) => r.type === 'equity');
  const totalIncome = Number(income.reduce((s, r) => s + r.balance, 0).toFixed(2));
  const totalExpense = Number(expenses.reduce((s, r) => s + r.balance, 0).toFixed(2));
  const netProfit = Number((totalIncome - totalExpense).toFixed(2));
  res.json({
    pnl: { income, expenses, totalIncome, totalExpense, netProfit },
    balanceSheet: {
      assets,
      liabilities,
      equity,
      totalAssets: Number(assets.reduce((s, r) => s + r.balance, 0).toFixed(2)),
      totalLiabilities: Number(liabilities.reduce((s, r) => s + r.balance, 0).toFixed(2)),
      totalEquity: Number((equity.reduce((s, r) => s + r.balance, 0) + netProfit).toFixed(2)),
    },
  });
});

// Tally Prime XML Export
suiteAccountingRoutes.get('/tally-xml', requirePermission('reports.view'), (_req, res) => {
  const db = getDatabase();
  const entries = db
    .prepare('SELECT * FROM pp_journal_entries ORDER BY entry_date ASC')
    .all() as Array<{
    id: string;
    entry_number: string;
    entry_date: string;
    narration: string;
  }>;
  const linesStmt = db.prepare(
    `SELECT jl.debit, jl.credit, a.name AS account_name
     FROM pp_journal_lines jl JOIN pp_accounts a ON a.id = jl.account_id
     WHERE jl.entry_id = ?`,
  );

  const vouchers = entries
    .map((e) => {
      const dateStr = String(e.entry_date).replaceAll('-', '');
      const lines = linesStmt.all(e.id) as Array<{
        debit: number;
        credit: number;
        account_name: string;
      }>;
      const ledgerEntries = lines
        .map((l) => {
          const isDebit = l.debit > 0;
          const amt = isDebit ? -Math.abs(l.debit) : Math.abs(l.credit);
          return `            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${xmlEsc(l.account_name)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${amt.toFixed(2)}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>`;
        })
        .join('\n');
      return `        <TALLYMESSAGE>
          <VOUCHER VCHTYPE="Journal" ACTION="Create">
            <DATE>${dateStr}</DATE>
            <VOUCHERNUMBER>${xmlEsc(e.entry_number)}</VOUCHERNUMBER>
            <NARRATION>${xmlEsc(e.narration)}</NARRATION>
${ledgerEntries}
          </VOUCHER>
        </TALLYMESSAGE>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC>
      <REQUESTDATA>
${vouchers}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tally-vouchers.xml"');
  res.send(xml);
});

// 1-click CA-ready GSTR-1 B2CS summary export (JSON or CSV)
suiteAccountingRoutes.get('/gstr1', requirePermission('reports.view'), (req, res) => {
  const db = getDatabase();
  const format = String(req.query.format || 'json').toLowerCase();
  const gstinRow = db.prepare("SELECT value FROM settings WHERE key = 'tax_id'").get() as
    | { value?: string }
    | undefined;
  const now = new Date();
  const defaultPeriod = `${String(now.getMonth() + 1).padStart(2, '0')}${now.getFullYear()}`;
  const fp =
    String(req.query.fp || defaultPeriod)
      .replace(/[^0-9]/g, '')
      .slice(0, 6) || defaultPeriod;
  const bills = db
    .prepare(
      `SELECT bill_number, COALESCE(subtotal, 0) AS subtotal, COALESCE(tax_amount, 0) AS tax_amount,
              COALESCE(total, 0) AS total_amount, created_at
       FROM bills WHERE archived_at IS NULL AND payment_status IN ('paid', 'partial') ORDER BY created_at ASC`,
    )
    .all() as Array<{
    bill_number: string;
    subtotal: number;
    tax_amount: number;
    total_amount: number;
    created_at: string;
  }>;

  const buckets = new Map<number, { txval: number; cgst: number; sgst: number; total: number }>();
  for (const b of bills) {
    const txval = Math.max(0, Number(b.subtotal || 0));
    const tax = Math.max(0, Number(b.tax_amount || 0));
    const rate = txval > 0 ? Math.round((tax / txval) * 100) : 0;
    const prev = buckets.get(rate) || { txval: 0, cgst: 0, sgst: 0, total: 0 };
    prev.txval += txval;
    prev.cgst += tax / 2;
    prev.sgst += tax / 2;
    prev.total += Number(b.total_amount || 0);
    buckets.set(rate, prev);
  }
  const b2cs = Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rt, v]) => ({
      typ: 'OE',
      sply_ty: 'INTRA',
      rt,
      txval: Number(v.txval.toFixed(2)),
      iamt: 0,
      camt: Number(v.cgst.toFixed(2)),
      samt: Number(v.sgst.toFixed(2)),
      csamt: 0,
      total: Number(v.total.toFixed(2)),
    }));
  const gt = Number(bills.reduce((s, b) => s + Number(b.total_amount || 0), 0).toFixed(2));

  if (format === 'csv') {
    const csvLines = [
      'Type,SupplyType,GSTRate,TaxableValue,IGST,CGST,SGST,Cess,Total',
      ...b2cs.map(
        (r) =>
          `${r.typ},${r.sply_ty},${r.rt},${r.txval.toFixed(2)},0.00,${r.camt.toFixed(2)},${r.samt.toFixed(2)},0.00,${r.total.toFixed(2)}`,
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gstr1-${fp}.csv"`);
    res.send(csvLines.join('\n') + '\n');
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="gstr1-${fp}.json"`);
  res.json({ gstin: gstinRow?.value || '', fp, gt, cur_gt: gt, bill_count: bills.length, b2cs });
});
