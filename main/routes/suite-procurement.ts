import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { getDatabase, withTxn } from '../db';
import { requirePermission } from '../services/authorization';
import { suiteActorId } from './suite-shared';

export const suiteProcurementRoutes = Router();

function nowIso(): string {
  return new Date().toISOString();
}

function todayDate(): string {
  return nowIso().slice(0, 10);
}

// Vendors
suiteProcurementRoutes.get('/vendors', requirePermission('inventory.view'), (_req, res) => {
  const rows = getDatabase().prepare('SELECT * FROM pp_vendors ORDER BY created_at DESC').all();
  res.json(rows);
});

suiteProcurementRoutes.post(
  '/vendors',
  requirePermission('inventory.manage'),
  (req: Request, res: Response) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Vendor name is required' });
    const id = `vnd-${randomUUID().slice(0, 8)}`;
    const ts = nowIso();
    getDatabase()
      .prepare(
        `INSERT INTO pp_vendors (id, name, company_name, gstin, phone, email, address, vendor_type, opening_balance, is_active, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .run(
        id,
        name,
        req.body?.company_name || null,
        req.body?.gstin || null,
        req.body?.phone || null,
        req.body?.email || null,
        req.body?.address || null,
        req.body?.vendor_type || 'vendor',
        Number(req.body?.opening_balance || 0),
        req.body?.notes || null,
        ts,
        ts,
      );
    res.status(201).json(getDatabase().prepare('SELECT * FROM pp_vendors WHERE id = ?').get(id));
  },
);

suiteProcurementRoutes.delete('/vendors/:id', requirePermission('inventory.manage'), (req, res) => {
  getDatabase().prepare('DELETE FROM pp_vendors WHERE id = ?').run(String(req.params.id));
  res.json({ deleted: true });
});

// Purchase Orders
suiteProcurementRoutes.get('/purchase-orders', requirePermission('inventory.view'), (_req, res) => {
  const db = getDatabase();
  const orders = db
    .prepare('SELECT * FROM pp_purchase_orders ORDER BY created_at DESC')
    .all() as Array<{ id: string }>;
  const itemsStmt = db.prepare('SELECT * FROM pp_purchase_order_items WHERE po_id = ?');
  res.json(orders.map((o) => ({ ...o, items: itemsStmt.all(o.id) })));
});

suiteProcurementRoutes.post(
  '/purchase-orders',
  requirePermission('inventory.manage'),
  (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0)
      return res.status(400).json({ error: 'At least one PO line item is required' });
    const db = getDatabase();
    const id = `po-${randomUUID().slice(0, 8)}`;
    const ts = nowIso();
    const poNumber = String(req.body?.po_number || `PO-${Date.now().toString().slice(-6)}`).trim();

    let subtotal = 0;
    let taxAmount = 0;
    const computed = items.map((it: Record<string, unknown>) => {
      const qty = Math.max(0, Number(it.quantity || 0));
      const price = Math.max(0, Number(it.unit_price || 0));
      const taxPct = Math.max(0, Number(it.tax_pct || 0));
      const sub = qty * price;
      const tax = (sub * taxPct) / 100;
      subtotal += sub;
      taxAmount += tax;
      return {
        supply_id: it.supply_id ? String(it.supply_id) : null,
        item_name: String(it.item_name || 'Item').trim(),
        unit: String(it.unit || 'pcs'),
        quantity: qty,
        unit_price: price,
        tax_pct: taxPct,
        line_total: Number((sub + tax).toFixed(2)),
      };
    });

    withTxn(() => {
      db.prepare(
        `INSERT INTO pp_purchase_orders (id, po_number, vendor_id, vendor_name, order_date, expected_date, status, subtotal, tax_amount, total_amount, terms, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        poNumber,
        req.body?.vendor_id || null,
        req.body?.vendor_name || null,
        String(req.body?.order_date || todayDate()),
        req.body?.expected_date || null,
        Number(subtotal.toFixed(2)),
        Number(taxAmount.toFixed(2)),
        Number((subtotal + taxAmount).toFixed(2)),
        req.body?.terms || null,
        req.body?.notes || null,
        suiteActorId(req),
        ts,
        ts,
      );
      const ins = db.prepare(
        `INSERT INTO pp_purchase_order_items (id, po_id, supply_id, item_name, unit, quantity, unit_price, tax_pct, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const c of computed) {
        ins.run(
          `poi-${randomUUID().slice(0, 8)}`,
          id,
          c.supply_id,
          c.item_name,
          c.unit,
          c.quantity,
          c.unit_price,
          c.tax_pct,
          c.line_total,
        );
      }
    });
    res
      .status(201)
      .json({ id, po_number: poNumber, total_amount: Number((subtotal + taxAmount).toFixed(2)) });
  },
);

// Purchase Bills (with CGST / SGST / IGST per line item + optional stock receive)
suiteProcurementRoutes.get('/purchase-bills', requirePermission('inventory.view'), (_req, res) => {
  const db = getDatabase();
  const bills = db
    .prepare('SELECT * FROM pp_purchase_bills ORDER BY created_at DESC')
    .all() as Array<{ id: string }>;
  const itemsStmt = db.prepare('SELECT * FROM pp_purchase_bill_items WHERE bill_id = ?');
  res.json(bills.map((b) => ({ ...b, items: itemsStmt.all(b.id) })));
});

suiteProcurementRoutes.post(
  '/purchase-bills',
  requirePermission('inventory.manage'),
  (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0)
      return res.status(400).json({ error: 'At least one invoice line item is required' });
    const db = getDatabase();
    const id = `pb-${randomUUID().slice(0, 8)}`;
    const ts = nowIso();
    const billNumber = String(
      req.body?.bill_number || `PB-${Date.now().toString().slice(-6)}`,
    ).trim();
    const updateStock = Boolean(req.body?.update_stock);

    let subtotal = 0;
    let cgstAmt = 0;
    let sgstAmt = 0;
    let igstAmt = 0;

    const computed = items.map((it: Record<string, unknown>) => {
      const qty = Math.max(0, Number(it.quantity || 0));
      const price = Math.max(0, Number(it.unit_price || 0));
      const cgstPct = Math.max(0, Number(it.cgst_pct || 0));
      const sgstPct = Math.max(0, Number(it.sgst_pct || 0));
      const igstPct = Math.max(0, Number(it.igst_pct || 0));
      const sub = qty * price;
      const cTax = (sub * cgstPct) / 100;
      const sTax = (sub * sgstPct) / 100;
      const iTax = (sub * igstPct) / 100;
      const tax = cTax + sTax + iTax;
      subtotal += sub;
      cgstAmt += cTax;
      sgstAmt += sTax;
      igstAmt += iTax;
      return {
        supply_id: it.supply_id ? String(it.supply_id) : null,
        item_name: String(it.item_name || 'Item').trim(),
        unit: String(it.unit || 'pcs'),
        quantity: qty,
        unit_price: price,
        cgst_pct: cgstPct,
        sgst_pct: sgstPct,
        igst_pct: igstPct,
        line_subtotal: Number(sub.toFixed(2)),
        line_tax: Number(tax.toFixed(2)),
        line_total: Number((sub + tax).toFixed(2)),
      };
    });

    const rawTotal = subtotal + cgstAmt + sgstAmt + igstAmt;
    const roundedTotal = Math.round(rawTotal);
    const roundOff = Number((roundedTotal - rawTotal).toFixed(2));

    withTxn(() => {
      db.prepare(
        `INSERT INTO pp_purchase_bills (id, bill_number, po_id, source_type, vendor_id, vendor_name, invoice_date, subtotal, cgst_amount, sgst_amount, igst_amount, round_off, total_amount, paid_amount, payment_status, stock_updated, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'unpaid', ?, ?, ?, ?, ?)`,
      ).run(
        id,
        billNumber,
        req.body?.po_id || null,
        req.body?.source_type || 'vendor',
        req.body?.vendor_id || null,
        req.body?.vendor_name || null,
        String(req.body?.invoice_date || todayDate()),
        Number(subtotal.toFixed(2)),
        Number(cgstAmt.toFixed(2)),
        Number(sgstAmt.toFixed(2)),
        Number(igstAmt.toFixed(2)),
        roundOff,
        Number(rawTotal.toFixed(2)),
        updateStock ? 1 : 0,
        req.body?.notes || null,
        suiteActorId(req),
        ts,
        ts,
      );

      const ins = db.prepare(
        `INSERT INTO pp_purchase_bill_items (id, bill_id, supply_id, item_name, unit, quantity, unit_price, cgst_pct, sgst_pct, igst_pct, line_subtotal, line_tax, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const c of computed) {
        ins.run(
          `pbi-${randomUUID().slice(0, 8)}`,
          id,
          c.supply_id,
          c.item_name,
          c.unit,
          c.quantity,
          c.unit_price,
          c.cgst_pct,
          c.sgst_pct,
          c.igst_pct,
          c.line_subtotal,
          c.line_tax,
          c.line_total,
        );
        if (updateStock && c.supply_id) {
          const sup = db
            .prepare('SELECT stock_quantity, base_unit FROM supplies WHERE id = ?')
            .get(c.supply_id) as { stock_quantity: number; base_unit: string } | undefined;
          if (sup) {
            const nextQty = Number(sup.stock_quantity || 0) + c.quantity;
            db.prepare(
              'UPDATE supplies SET stock_quantity = ?, unit_cost = ?, updated_at = ? WHERE id = ?',
            ).run(nextQty, c.unit_price, ts, c.supply_id);
            const actorUserId = suiteActorId(req);
            if (actorUserId) {
              db.prepare(
                `INSERT INTO supply_movements (supply_id, quantity_delta, movement_type, unit, stock_after, reason, actor_user_id, reference_type, reference_id, created_at, unit_cost, total_cost, unit_cost_after)
               VALUES (?, ?, 'receive', ?, ?, ?, ?, 'pp_purchase_bill', ?, ?, ?, ?, ?)`,
              ).run(
                c.supply_id,
                c.quantity,
                sup.base_unit,
                nextQty,
                `Purchase Bill ${billNumber}`,
                actorUserId,
                id,
                ts,
                c.unit_price,
                c.line_subtotal,
                c.unit_price,
              );
            }
          }
        }
      }
      if (req.body?.po_id) {
        db.prepare(
          "UPDATE pp_purchase_orders SET status = 'converted', updated_at = ? WHERE id = ?",
        ).run(ts, String(req.body.po_id));
      }
    });

    res.status(201).json({
      id,
      bill_number: billNumber,
      subtotal: Number(subtotal.toFixed(2)),
      cgst_amount: Number(cgstAmt.toFixed(2)),
      sgst_amount: Number(sgstAmt.toFixed(2)),
      igst_amount: Number(igstAmt.toFixed(2)),
      total_amount: Number(rawTotal.toFixed(2)),
      stock_updated: updateStock,
    });
  },
);

// Debit Notes
suiteProcurementRoutes.get('/debit-notes', requirePermission('inventory.view'), (_req, res) => {
  res.json(getDatabase().prepare('SELECT * FROM pp_debit_notes ORDER BY created_at DESC').all());
});

suiteProcurementRoutes.post(
  '/debit-notes',
  requirePermission('inventory.manage'),
  (req: Request, res: Response) => {
    const amount = Number(req.body?.amount || 0);
    if (amount <= 0) return res.status(400).json({ error: 'Debit note amount must be > 0' });
    const id = `dn-${randomUUID().slice(0, 8)}`;
    const noteNumber = String(req.body?.note_number || `DN-${Date.now().toString().slice(-6)}`);
    getDatabase()
      .prepare(
        `INSERT INTO pp_debit_notes (id, note_number, bill_id, vendor_id, vendor_name, note_date, reason, amount, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?)`,
      )
      .run(
        id,
        noteNumber,
        req.body?.bill_id || null,
        req.body?.vendor_id || null,
        req.body?.vendor_name || null,
        String(req.body?.note_date || todayDate()),
        req.body?.reason || null,
        amount,
        suiteActorId(req),
        nowIso(),
      );
    res.status(201).json({ id, note_number: noteNumber, amount });
  },
);

// Vendor Payments
suiteProcurementRoutes.get('/vendor-payments', requirePermission('inventory.view'), (_req, res) => {
  res.json(
    getDatabase().prepare('SELECT * FROM pp_vendor_payments ORDER BY created_at DESC').all(),
  );
});

suiteProcurementRoutes.post(
  '/vendor-payments',
  requirePermission('inventory.manage'),
  (req: Request, res: Response) => {
    const amount = Number(req.body?.amount || 0);
    if (amount <= 0) return res.status(400).json({ error: 'Payment amount must be > 0' });
    const db = getDatabase();
    const id = `vp-${randomUUID().slice(0, 8)}`;
    const ts = nowIso();
    withTxn(() => {
      db.prepare(
        `INSERT INTO pp_vendor_payments (id, vendor_id, vendor_name, bill_id, payment_date, amount, method, reference_no, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        req.body?.vendor_id || null,
        req.body?.vendor_name || null,
        req.body?.bill_id || null,
        String(req.body?.payment_date || todayDate()),
        amount,
        String(req.body?.method || 'bank'),
        req.body?.reference_no || null,
        req.body?.notes || null,
        suiteActorId(req),
        ts,
      );
      if (req.body?.bill_id) {
        const bill = db
          .prepare('SELECT total_amount, paid_amount FROM pp_purchase_bills WHERE id = ?')
          .get(String(req.body.bill_id)) as
          | { total_amount: number; paid_amount: number }
          | undefined;
        if (bill) {
          const nextPaid = Number((bill.paid_amount + amount).toFixed(2));
          const status = nextPaid >= bill.total_amount ? 'paid' : 'partial';
          db.prepare(
            'UPDATE pp_purchase_bills SET paid_amount = ?, payment_status = ?, updated_at = ? WHERE id = ?',
          ).run(nextPaid, status, ts, String(req.body.bill_id));
        }
      }
    });
    res.status(201).json({ id, amount });
  },
);

// Wastage & Transfer Challans
suiteProcurementRoutes.get('/wastage', requirePermission('inventory.view'), (_req, res) => {
  res.json(getDatabase().prepare('SELECT * FROM pp_wastage_logs ORDER BY created_at DESC').all());
});

suiteProcurementRoutes.post(
  '/wastage',
  requirePermission('inventory.manage'),
  (req: Request, res: Response) => {
    const itemName = String(req.body?.item_name || '').trim();
    const qty = Number(req.body?.quantity || 0);
    if (!itemName || qty <= 0)
      return res.status(400).json({ error: 'Item name and quantity > 0 required' });
    const id = `wst-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        `INSERT INTO pp_wastage_logs (id, supply_id, item_name, quantity, unit, estimated_cost, reason, logged_date, deducted_from_stock, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        id,
        req.body?.supply_id || null,
        itemName,
        qty,
        String(req.body?.unit || 'pcs'),
        Number(req.body?.estimated_cost || 0),
        req.body?.reason || null,
        String(req.body?.logged_date || todayDate()),
        suiteActorId(req),
        nowIso(),
      );
    res.status(201).json({ id });
  },
);

suiteProcurementRoutes.get('/transfers', requirePermission('inventory.view'), (_req, res) => {
  res.json(
    getDatabase().prepare('SELECT * FROM pp_transfer_challans ORDER BY created_at DESC').all(),
  );
});

suiteProcurementRoutes.post(
  '/transfers',
  requirePermission('inventory.manage'),
  (req: Request, res: Response) => {
    const fromLoc = String(req.body?.from_location || '').trim();
    const toLoc = String(req.body?.to_location || '').trim();
    if (!fromLoc || !toLoc)
      return res.status(400).json({ error: 'From and To locations required' });
    const id = `trf-${randomUUID().slice(0, 8)}`;
    const challanNumber = `TC-${Date.now().toString().slice(-6)}`;
    getDatabase()
      .prepare(
        `INSERT INTO pp_transfer_challans (id, challan_number, from_location, to_location, transfer_date, items_json, total_value, status, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'dispatched', ?, ?, ?)`,
      )
      .run(
        id,
        challanNumber,
        fromLoc,
        toLoc,
        String(req.body?.transfer_date || todayDate()),
        JSON.stringify(Array.isArray(req.body?.items) ? req.body.items : []),
        Number(req.body?.total_value || 0),
        req.body?.notes || null,
        suiteActorId(req),
        nowIso(),
      );
    res.status(201).json({ id, challan_number: challanNumber });
  },
);

// Daily Stock Closing Tracker (1-31 calendar heatmap)
suiteProcurementRoutes.get(
  '/daily-closings',
  requirePermission('inventory.view'),
  (req: Request, res: Response) => {
    const month = String(req.query.month || todayDate().slice(0, 7));
    const db = getDatabase();
    const rows = db
      .prepare(
        'SELECT * FROM pp_daily_stock_closings WHERE closing_date LIKE ? ORDER BY closing_date DESC, created_at DESC',
      )
      .all(`${month}%`) as Array<{ closing_date: string }>;
    const updatedDays = new Set(rows.map((r) => Number(r.closing_date.slice(8, 10))));
    const today = new Date();
    const curMonth = todayDate().slice(0, 7);
    const daysElapsed =
      month === curMonth
        ? today.getDate()
        : new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
    const accuracyPct = daysElapsed > 0 ? Math.round((updatedDays.size / daysElapsed) * 100) : 0;
    res.json({
      month,
      daysElapsed,
      updatedDays: Array.from(updatedDays).sort((a, b) => a - b),
      accuracyPct: Math.min(100, accuracyPct),
      entries: rows,
    });
  },
);

suiteProcurementRoutes.post(
  '/daily-closings',
  requirePermission('inventory.manage'),
  (req: Request, res: Response) => {
    const itemName = String(req.body?.item_name || '').trim();
    if (!itemName) return res.status(400).json({ error: 'item_name required' });
    const expectedQty = Number(req.body?.expected_qty || 0);
    const closingQty = Number(req.body?.closing_qty || 0);
    const id = `dsc-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        `INSERT INTO pp_daily_stock_closings (id, closing_date, supply_id, item_name, expected_qty, closing_qty, variance_qty, primary_unit, secondary_qty, secondary_unit, comment, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        String(req.body?.closing_date || todayDate()),
        req.body?.supply_id || null,
        itemName,
        expectedQty,
        closingQty,
        Number((closingQty - expectedQty).toFixed(3)),
        String(req.body?.primary_unit || 'pcs'),
        Number(req.body?.secondary_qty || 0),
        req.body?.secondary_unit || null,
        req.body?.comment || null,
        suiteActorId(req),
        nowIso(),
      );
    res.status(201).json({ id, variance_qty: Number((closingQty - expectedQty).toFixed(3)) });
  },
);

// 9-tab Inventory Settings
suiteProcurementRoutes.get('/settings', requirePermission('inventory.view'), (_req, res) => {
  const rows = getDatabase()
    .prepare('SELECT key, value FROM pp_inventory_settings')
    .all() as Array<{ key: string; value: string }>;
  res.json(Object.fromEntries(rows.map((r) => [r.key, r.value])));
});

suiteProcurementRoutes.put(
  '/settings',
  requirePermission('inventory.manage'),
  (req: Request, res: Response) => {
    const updates =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const db = getDatabase();
    const ts = nowIso();
    const stmt = db.prepare(
      `INSERT INTO pp_inventory_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    withTxn(() => {
      for (const [k, v] of Object.entries(updates)) {
        if (k.length <= 64) stmt.run(k, String(v ?? ''), ts);
      }
    });
    res.json({ saved: true });
  },
);
