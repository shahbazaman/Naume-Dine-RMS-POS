import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import expressRateLimit from 'express-rate-limit';
import { getCountryByCode, getCurrencySymbol } from '../countries';
import { getDatabase, now, recordOrderAudit, withTxn } from '../db';
import { isAllowedPrivateIp } from '../middleware/security';
import { printReceiptDetailed } from '../printers/thermal';
import { recordAudit } from '../services/audit-log';
import { requirePermission } from '../services/authorization';
import { adjustProductStock } from '../services/inventory';
import { notifyKdsUpdate, notifyOrderUpdated } from '../services/kds';
import { releaseTableIfUnoccupied } from '../services/orders';
import { applyRecipeSnapshot, parseRecipeSnapshot } from '../services/recipes';
import { getHttpRequestSignal } from '../shutdown';

const router = Router();
const readRateLimit = expressRateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  skip: (req: Request) => isAllowedPrivateIp(req.ip || req.socket.remoteAddress || ''),
});
const writeRateLimit = expressRateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  skip: (req: Request) => isAllowedPrivateIp(req.ip || req.socket.remoteAddress || ''),
});

const VALID_ORDER_TYPES = new Set(['dine_in', 'takeaway', 'delivery', 'online', 'drive_through']);
const MAX_ITEMS = 100;

interface HeldDraftRow {
  id: string;
  reference_code: string;
  original_order_id: number | null;
  status: 'held' | 'recalled' | 'completed' | 'cancelled';
  order_type: string;
  table_id: string | null;
  customer_id: string | null;
  customer_snapshot_json: string | null;
  guest_count: number;
  order_notes: string | null;
  delivery_address: string | null;
  delivery_note: string | null;
  online_platform: string | null;
  external_order_id: string | null;
  items_json: string;
  waived_charge_ids_json: string | null;
  opted_in_charge_ids_json: string | null;
  discount_json: string | null;
  subtotal: number;
  tax_amount: number;
  total: number;
  item_count: number;
  created_by_user_id: string | null;
  created_by_name: string | null;
  held_at: string;
  recalled_at: string | null;
  recalled_by_user_id: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

function safeParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function roundMoney(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

function generateReferenceCode(db: ReturnType<typeof getDatabase>): string {
  const datePart = now().slice(0, 10).replace(/-/g, '');
  const prefix = `HOLD-${datePart}-`;
  const row = db
    .prepare('SELECT COUNT(*) as c FROM held_draft_orders WHERE reference_code LIKE ?')
    .get(`${prefix}%`) as { c: number };
  let seq = (Number(row?.c) || 0) + 1;
  while (seq < 99999) {
    const code = `${prefix}${String(seq).padStart(3, '0')}`;
    const exists = db.prepare('SELECT 1 FROM held_draft_orders WHERE reference_code = ?').get(code);
    if (!exists) return code;
    seq++;
  }
  return `${prefix}${randomUUID().slice(0, 6).toUpperCase()}`;
}

function mapDraft(row: HeldDraftRow) {
  return {
    id: row.id,
    referenceCode: row.reference_code,
    originalOrderId: row.original_order_id,
    status: row.status,
    orderType: row.order_type,
    tableId: row.table_id,
    customerId: row.customer_id,
    customer: safeParse<Record<string, unknown> | null>(row.customer_snapshot_json, null),
    guestCount: row.guest_count || 1,
    orderNotes: row.order_notes || '',
    deliveryAddress: row.delivery_address || '',
    deliveryNote: row.delivery_note || '',
    onlinePlatform: row.online_platform || '',
    externalOrderId: row.external_order_id || '',
    items: safeParse<Record<string, unknown>[]>(row.items_json, []),
    waivedChargeIds: safeParse<string[]>(row.waived_charge_ids_json, []),
    optedInChargeIds: safeParse<string[]>(row.opted_in_charge_ids_json, []),
    discount: safeParse<Record<string, unknown> | null>(row.discount_json, null),
    subtotal: roundMoney(row.subtotal),
    taxAmount: roundMoney(row.tax_amount),
    total: roundMoney(row.total),
    itemCount: roundMoney(row.item_count),
    createdByUserId: row.created_by_user_id,
    createdByName: row.created_by_name,
    heldAt: row.held_at,
    recalledAt: row.recalled_at,
    recalledByUserId: row.recalled_by_user_id,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function actorFromReq(req: Request): { userId: string | null; userName: string | null } {
  const user = (req as Request & { user?: { userId?: string; name?: string; username?: string } })
    .user;
  return {
    userId: user?.userId ? String(user.userId) : null,
    userName: user?.name || user?.username || null,
  };
}

function matchesSearch(row: HeldDraftRow, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  if (row.reference_code.toLowerCase().includes(needle)) return true;
  if ((row.order_notes || '').toLowerCase().includes(needle)) return true;
  if ((row.table_id || '').toLowerCase().includes(needle)) return true;
  if (row.original_order_id && String(row.original_order_id).includes(needle)) return true;
  const cust = safeParse<{ name?: string; phone?: string } | null>(
    row.customer_snapshot_json,
    null,
  );
  if (cust?.name?.toLowerCase().includes(needle)) return true;
  if (cust?.phone?.toLowerCase().includes(needle)) return true;
  const items = safeParse<Array<{ product?: { name?: string }; special_instructions?: string }>>(
    row.items_json,
    [],
  );
  return items.some(
    (item) =>
      item?.product?.name?.toLowerCase().includes(needle) ||
      item?.special_instructions?.toLowerCase().includes(needle),
  );
}

router.get(
  '/',
  readRateLimit,
  requirePermission('held-orders.manage'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const statusParam = String(req.query.status || 'held').trim();
      const dateParam = String(req.query.date || '').trim();
      const qParam = String(req.query.q || '').trim();

      const where: string[] = [];
      const params: unknown[] = [];
      if (statusParam === 'active') {
        where.push("status IN ('held', 'recalled')");
      } else if (['held', 'recalled', 'completed', 'cancelled'].includes(statusParam)) {
        where.push('status = ?');
        params.push(statusParam);
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
        where.push('substr(held_at, 1, 10) = ?');
        params.push(dateParam);
      }
      const sql = `SELECT * FROM held_draft_orders ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY held_at DESC LIMIT 200`;
      const rows = (db.prepare(sql).all(...params) as HeldDraftRow[]).filter((row) =>
        matchesSearch(row, qParam),
      );
      const countRows = db
        .prepare(
          "SELECT status, COUNT(*) as c FROM held_draft_orders WHERE status IN ('held', 'recalled') GROUP BY status",
        )
        .all() as { status: string; c: number }[];
      const counts = { held: 0, recalled: 0 };
      for (const r of countRows) {
        if (r.status === 'held') counts.held = Number(r.c) || 0;
        if (r.status === 'recalled') counts.recalled = Number(r.c) || 0;
      }
      res.json({ drafts: rows.map(mapDraft), counts });
    } catch (error) {
      res.locals.postHogError = error;
      console.error('[API] held-drafts GET error:', error);
      res.status(500).json({ error: 'Could not load held orders' });
    }
  },
);

router.post(
  '/',
  writeRateLimit,
  requirePermission('held-orders.manage'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0 || items.length > MAX_ITEMS) {
        return res.status(400).json({ error: `items must contain 1 to ${MAX_ITEMS} items` });
      }
      const orderType = VALID_ORDER_TYPES.has(String(body.orderType || ''))
        ? String(body.orderType)
        : 'takeaway';
      const existingId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : null;
      const originalOrderId =
        Number.isSafeInteger(Number(body.originalOrderId)) && Number(body.originalOrderId) > 0
          ? Number(body.originalOrderId)
          : null;
      const actor = actorFromReq(req);
      const timestamp = now();
      const itemCount = items.reduce(
        (sum: number, item: { quantity?: unknown }) =>
          sum + Math.max(0, Number(item?.quantity) || 0),
        0,
      );
      const subtotal = roundMoney(body.subtotal);
      const taxAmount = roundMoney(body.taxAmount);
      const total = roundMoney(body.total ?? subtotal + taxAmount);

      let saved!: HeldDraftRow;
      let isUpdate = false;
      withTxn(() => {
        const existing = existingId
          ? (db.prepare('SELECT * FROM held_draft_orders WHERE id = ?').get(existingId) as
              | HeldDraftRow
              | undefined)
          : undefined;
        if (existing) {
          if (existing.status === 'completed' || existing.status === 'cancelled') {
            throw Object.assign(new Error('Cannot re-hold a completed or cancelled order'), {
              statusCode: 409,
            });
          }
          isUpdate = true;
          db.prepare(
            `UPDATE held_draft_orders
             SET original_order_id = ?, status = 'held', order_type = ?, table_id = ?,
                 customer_id = ?, customer_snapshot_json = ?, guest_count = ?, order_notes = ?,
                 delivery_address = ?, delivery_note = ?, online_platform = ?, external_order_id = ?,
                 items_json = ?, waived_charge_ids_json = ?, opted_in_charge_ids_json = ?,
                 discount_json = ?, subtotal = ?, tax_amount = ?, total = ?, item_count = ?,
                 held_at = ?, updated_at = ?
             WHERE id = ?`,
          ).run(
            originalOrderId ?? existing.original_order_id,
            orderType,
            body.tableId ? String(body.tableId) : null,
            body.customerId ? String(body.customerId) : null,
            body.customer ? JSON.stringify(body.customer) : null,
            Math.max(1, Math.floor(Number(body.guestCount) || 1)),
            String(body.orderNotes || ''),
            String(body.deliveryAddress || ''),
            String(body.deliveryNote || ''),
            String(body.onlinePlatform || ''),
            String(body.externalOrderId || ''),
            JSON.stringify(items),
            JSON.stringify(Array.isArray(body.waivedChargeIds) ? body.waivedChargeIds : []),
            JSON.stringify(Array.isArray(body.optedInChargeIds) ? body.optedInChargeIds : []),
            body.discount ? JSON.stringify(body.discount) : null,
            subtotal,
            taxAmount,
            total,
            roundMoney(itemCount),
            timestamp,
            timestamp,
            existing.id,
          );
          saved = db
            .prepare('SELECT * FROM held_draft_orders WHERE id = ?')
            .get(existing.id) as HeldDraftRow;
        } else {
          const id = `hld-${randomUUID().slice(0, 10)}`;
          const refCode = generateReferenceCode(db);
          db.prepare(
            `INSERT INTO held_draft_orders (
               id, reference_code, original_order_id, status, order_type, table_id,
               customer_id, customer_snapshot_json, guest_count, order_notes,
               delivery_address, delivery_note, online_platform, external_order_id,
               items_json, waived_charge_ids_json, opted_in_charge_ids_json, discount_json,
               subtotal, tax_amount, total, item_count,
               created_by_user_id, created_by_name, held_at, created_at, updated_at
             ) VALUES (?, ?, ?, 'held', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            id,
            refCode,
            originalOrderId,
            orderType,
            body.tableId ? String(body.tableId) : null,
            body.customerId ? String(body.customerId) : null,
            body.customer ? JSON.stringify(body.customer) : null,
            Math.max(1, Math.floor(Number(body.guestCount) || 1)),
            String(body.orderNotes || ''),
            String(body.deliveryAddress || ''),
            String(body.deliveryNote || ''),
            String(body.onlinePlatform || ''),
            String(body.externalOrderId || ''),
            JSON.stringify(items),
            JSON.stringify(Array.isArray(body.waivedChargeIds) ? body.waivedChargeIds : []),
            JSON.stringify(Array.isArray(body.optedInChargeIds) ? body.optedInChargeIds : []),
            body.discount ? JSON.stringify(body.discount) : null,
            subtotal,
            taxAmount,
            total,
            roundMoney(itemCount),
            actor.userId,
            actor.userName,
            timestamp,
            timestamp,
            timestamp,
          );
          saved = db
            .prepare('SELECT * FROM held_draft_orders WHERE id = ?')
            .get(id) as HeldDraftRow;
        }
        recordAudit({
          action: 'held_order.saved',
          entityId: saved.id,
          details: {
            event: isUpdate ? 'updated' : 'saved',
            reference_code: saved.reference_code,
            order_type: saved.order_type,
            original_order_id: saved.original_order_id,
            item_count: items.length,
            total: saved.total,
          },
        });
      });

      res.status(isUpdate ? 200 : 201).json({ success: true, draft: mapDraft(saved) });
    } catch (error) {
      res.locals.postHogError = error;
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode) return res.status(statusCode).json({ error: (error as Error).message });
      console.error('[API] held-drafts POST error:', error);
      res.status(500).json({ error: 'Could not hold order' });
    }
  },
);

router.post(
  '/print-draft',
  writeRateLimit,
  requirePermission('held-orders.manage'),
  async (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0 || items.length > MAX_ITEMS) {
        return res.status(400).json({ error: `items must contain 1 to ${MAX_ITEMS} items` });
      }
      const settingsRows = db.prepare('SELECT key, value FROM settings').all() as {
        key: string;
        value: string;
      }[];
      const settings: Record<string, string> = Object.fromEntries(
        settingsRows.map((r) => [r.key, r.value]),
      );
      const currency = settings.currency || 'INR';
      const country = settings.country || 'IN';
      const tableRow = body.tableId
        ? (db.prepare('SELECT number FROM tables WHERE id = ?').get(String(body.tableId)) as
            | { number?: string }
            | undefined)
        : undefined;
      const subtotal = roundMoney(body.subtotal);
      const taxAmount = roundMoney(body.taxAmount);
      const total = roundMoney(body.total ?? subtotal + taxAmount);
      const chargesTotal = Math.max(0, roundMoney(total - subtotal - taxAmount));
      const orderItems = items.map(
        (item: {
          product?: { id?: string; name?: string; price?: number };
          variant?: { name?: string; price?: number } | null;
          addons?: Array<{ name?: string; price?: number; quantity?: number }>;
          quantity?: number;
          unitPrice?: number;
          total?: number;
          special_instructions?: string;
        }) => {
          const qty = Number(item?.quantity) || 1;
          const unitPrice = roundMoney(
            item?.unitPrice ?? item?.variant?.price ?? item?.product?.price ?? 0,
          );
          const lineTotal = roundMoney(item?.total ?? unitPrice * qty);
          return {
            product_name: String(item?.product?.name || 'Item'),
            quantity: qty,
            unit_price: unitPrice,
            total: lineTotal,
            status: 'pending',
            addons: Array.isArray(item?.addons) ? item.addons : [],
            special_instructions: item?.special_instructions
              ? String(item.special_instructions)
              : '',
          };
        },
      );
      const order = {
        id: 0,
        order_number: String(body.referenceCode || 'DRAFT'),
        type: '',
        created_at: now(),
        table: tableRow?.number ? { name: String(tableRow.number) } : undefined,
        items: orderItems,
      };
      const bill = {
        id: 0,
        bill_number: String(body.referenceCode || 'DRAFT'),
        subtotal,
        discount_amount: 0,
        tax_amount: taxAmount,
        service_charge: chargesTotal,
        delivery_charge: 0,
        packaging_charge: 0,
        round_off: 0,
        total,
        paid_amount: 0,
        balance: total,
        payment_status: 'unpaid',
        payment_details: null,
      };
      const rawCustomerName = String(body.customer?.name || '').trim();
      const rawCustomerPhone = String(body.customer?.phone || '').trim();
      const rawCountryCode = String(body.customer?.country_code || '').trim();
      const formattedCustomerPhone = rawCustomerPhone
        ? rawCountryCode && !rawCustomerPhone.startsWith(rawCountryCode)
          ? `${rawCountryCode} ${rawCustomerPhone}`
          : rawCustomerPhone
        : '';
      const footerLines = [settings.bill_footer_message || '', 'DRAFT - NOT PAID'].filter(Boolean);
      const business = {
        name: settings.business_name || 'Chaaya Co',
        address: settings.business_address || '',
        phone: settings.business_phone || settings.phone || '',
        taxRegistrationNumber: settings.tax_registration_number || '',
        currency,
        currency_symbol: getCurrencySymbol(currency, getCountryByCode(country)?.locale) || currency,
        country,
        instagram_handle: settings.instagram_handle || '',
        customer_name: rawCustomerName,
        customer_phone: formattedCustomerPhone,
        show_customer_phone: settings.bill_show_customer_phone !== 'false',
        show_customer_name: settings.bill_show_customer_name !== 'false',
        show_table_number: settings.bill_show_table_number !== 'false',
        show_name: settings.bill_show_name !== 'false',
        show_address: settings.bill_show_address !== 'false',
        show_phone: settings.bill_show_phone !== 'false',
        show_tax_id: settings.bill_show_tax_id === 'true',
        show_tax_breakdown: false,
        show_large_order_number: false,
        merge_identical_items: settings.bill_merge_identical_items !== 'false',
        show_logo: settings.bill_show_logo === 'true',
        receipt_logo: settings.receipt_logo || '',
        receipt_logo_raster: settings.receipt_logo_raster || '',
        footer_note: footerLines.join('\n'),
        trim_decimals: settings.printer_trim_decimals === 'true',
        timezone: settings.timezone || getCountryByCode(country)?.timezone || '',
      };
      const result = await printReceiptDetailed(
        order,
        bill,
        business,
        settings.bill_template || 'classic',
        false,
        false,
        getHttpRequestSignal(req),
        undefined,
        settings.receipt_language || settings.language || 'en',
      );
      if (result.ok) {
        return res.json({ success: true, warnings: result.warnings || [] });
      }
      const detail = result.detail || 'Could not print draft bill';
      if (/no printer configured|no default printer/i.test(detail)) {
        return res.json({ success: false, fallbackBrowser: true, error: detail });
      }
      return res.status(502).json({ error: detail, detail, warnings: result.warnings || [] });
    } catch (error) {
      res.locals.postHogError = error;
      console.error('[API] held-drafts print-draft error:', error);
      return res.status(500).json({ error: 'Could not print draft bill' });
    }
  },
);

router.post(
  '/:id/recall',
  writeRateLimit,
  requirePermission('held-orders.manage'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const id = String(req.params.id || '');
      const actor = actorFromReq(req);
      const timestamp = now();
      let updated: HeldDraftRow | undefined;

      withTxn(() => {
        const current = db.prepare('SELECT * FROM held_draft_orders WHERE id = ?').get(id) as
          | HeldDraftRow
          | undefined;
        if (!current) {
          throw Object.assign(new Error('Held order not found'), { statusCode: 404 });
        }
        if (current.status !== 'held') {
          throw Object.assign(
            new Error(`Held order is already ${current.status} and cannot be recalled`),
            { statusCode: 409 },
          );
        }
        const info = db
          .prepare(
            `UPDATE held_draft_orders
             SET status = 'recalled', recalled_at = ?, recalled_by_user_id = ?, updated_at = ?
             WHERE id = ? AND status = 'held'`,
          )
          .run(timestamp, actor.userId, timestamp, id);
        if (info.changes !== 1) {
          throw Object.assign(new Error('Held order was recalled by another cashier'), {
            statusCode: 409,
          });
        }
        updated = db
          .prepare('SELECT * FROM held_draft_orders WHERE id = ?')
          .get(id) as HeldDraftRow;
        recordAudit({
          action: 'held_order.saved',
          entityId: id,
          details: { event: 'recalled', reference_code: current.reference_code },
        });
      });

      res.json({ success: true, draft: mapDraft(updated!) });
    } catch (error) {
      res.locals.postHogError = error;
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode) return res.status(statusCode).json({ error: (error as Error).message });
      console.error('[API] held-drafts recall error:', error);
      res.status(500).json({ error: 'Could not recall held order' });
    }
  },
);

router.post(
  '/:id/release',
  writeRateLimit,
  requirePermission('held-orders.manage'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const id = String(req.params.id || '');
      const timestamp = now();
      let updated: HeldDraftRow | undefined;
      withTxn(() => {
        const current = db.prepare('SELECT * FROM held_draft_orders WHERE id = ?').get(id) as
          | HeldDraftRow
          | undefined;
        if (!current) throw Object.assign(new Error('Held order not found'), { statusCode: 404 });
        if (current.status === 'recalled') {
          db.prepare(
            "UPDATE held_draft_orders SET status = 'held', updated_at = ? WHERE id = ?",
          ).run(timestamp, id);
        }
        updated = db
          .prepare('SELECT * FROM held_draft_orders WHERE id = ?')
          .get(id) as HeldDraftRow;
      });
      res.json({ success: true, draft: mapDraft(updated!) });
    } catch (error) {
      res.locals.postHogError = error;
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode) return res.status(statusCode).json({ error: (error as Error).message });
      console.error('[API] held-drafts release error:', error);
      res.status(500).json({ error: 'Could not release held order' });
    }
  },
);

router.post(
  '/:id/complete',
  writeRateLimit,
  requirePermission('held-orders.manage'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const id = String(req.params.id || '');
      const timestamp = now();
      const originalOrderId =
        Number.isSafeInteger(Number(req.body?.orderId)) && Number(req.body?.orderId) > 0
          ? Number(req.body.orderId)
          : null;
      let updated: HeldDraftRow | undefined;
      withTxn(() => {
        const current = db.prepare('SELECT * FROM held_draft_orders WHERE id = ?').get(id) as
          | HeldDraftRow
          | undefined;
        if (!current) throw Object.assign(new Error('Held order not found'), { statusCode: 404 });
        if (current.status === 'cancelled') {
          throw Object.assign(new Error('Cancelled held order cannot be completed'), {
            statusCode: 409,
          });
        }
        if (current.status !== 'completed') {
          db.prepare(
            `UPDATE held_draft_orders
             SET status = 'completed', completed_at = ?, original_order_id = COALESCE(?, original_order_id), updated_at = ?
             WHERE id = ?`,
          ).run(timestamp, originalOrderId, timestamp, id);
          recordAudit({
            action: 'held_order.deleted',
            entityId: id,
            details: {
              event: 'completed',
              reference_code: current.reference_code,
              order_id: originalOrderId,
            },
          });
        }
        updated = db
          .prepare('SELECT * FROM held_draft_orders WHERE id = ?')
          .get(id) as HeldDraftRow;
      });
      res.json({ success: true, draft: mapDraft(updated!) });
    } catch (error) {
      res.locals.postHogError = error;
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode) return res.status(statusCode).json({ error: (error as Error).message });
      console.error('[API] held-drafts complete error:', error);
      res.status(500).json({ error: 'Could not complete held order' });
    }
  },
);

router.delete(
  '/:id',
  writeRateLimit,
  requirePermission('held-orders.manage'),
  (req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const id = String(req.params.id || '');
      const actor = actorFromReq(req);
      const timestamp = now();
      let deleted = false;
      let cancelledOrderId: number | null = null;
      withTxn(() => {
        const current = db.prepare('SELECT * FROM held_draft_orders WHERE id = ?').get(id) as
          | HeldDraftRow
          | undefined;
        if (!current) return;
        if (current.status === 'completed') {
          throw Object.assign(new Error('Completed orders cannot be deleted here'), {
            statusCode: 409,
          });
        }
        // Cancel the linked kitchen order (if still unpaid/open) so it never lingers in Orders/KDS.
        if (current.original_order_id) {
          const order = db
            .prepare('SELECT id, status, table_id FROM orders WHERE id = ?')
            .get(current.original_order_id) as
            | { id: number; status: string; table_id: string | null }
            | undefined;
          if (order) {
            if (order.status === 'completed') {
              throw Object.assign(
                new Error('Linked order is already completed and cannot be deleted'),
                { statusCode: 409 },
              );
            }
            const paidBill = db
              .prepare(
                `SELECT 1 FROM bills
                 WHERE order_id = ? AND (payment_status IN ('paid','partial','refunded') OR COALESCE(paid_amount, 0) > 0)
                 LIMIT 1`,
              )
              .get(order.id);
            if (paidBill) {
              throw Object.assign(
                new Error('Linked order has payments and cannot be deleted from Held Bills'),
                { statusCode: 409 },
              );
            }
            if (order.status !== 'cancelled') {
              const activeItems = db
                .prepare(
                  `SELECT id, product_id, inventory_product_id, inventory_variant_id,
                          inventory_deducted_quantity, recipe_snapshot, updated_at
                   FROM order_items
                   WHERE order_id = ? AND status NOT IN ('cancelled', 'voided', 'void_adjustment', 'refunded')`,
                )
                .all(order.id) as Array<{
                id: number;
                product_id: string;
                inventory_product_id: string | null;
                inventory_variant_id: string | null;
                inventory_deducted_quantity: number | null;
                recipe_snapshot: string | null;
                updated_at: string;
              }>;
              for (const item of activeItems) {
                const deducted = Number(item.inventory_deducted_quantity) || 0;
                const stockProductId = item.inventory_product_id || item.product_id;
                if (deducted > 0 && stockProductId) {
                  adjustProductStock(db, {
                    productId: stockProductId,
                    variantId: item.inventory_variant_id || null,
                    quantityDelta: deducted,
                    movementType: 'cancel_restore',
                    referenceType: 'order_item',
                    referenceId: `${item.id}:${item.updated_at}`,
                    reason: 'Deleted from Held Bills',
                    actorUserId: actor.userId || '',
                  });
                }
                const recipeSnapshot = parseRecipeSnapshot(item.recipe_snapshot);
                if (recipeSnapshot) {
                  applyRecipeSnapshot(db, recipeSnapshot, {
                    direction: 'restore',
                    actorUserId: actor.userId || '',
                    referenceId: `${item.id}:${item.updated_at}`,
                  });
                }
              }
              db.prepare(
                `UPDATE order_items SET status = 'cancelled', updated_at = ?
                 WHERE order_id = ? AND status NOT IN ('cancelled', 'voided', 'void_adjustment', 'refunded')`,
              ).run(timestamp, order.id);
              db.prepare(
                `UPDATE bills SET payment_status = 'cancelled', balance = 0, updated_at = ?
                 WHERE order_id = ? AND payment_status = 'unpaid' AND COALESCE(paid_amount, 0) = 0`,
              ).run(timestamp, order.id);
              db.prepare(
                'UPDATE orders SET status = ?, cancelled_at = ?, cancellation_reason = ?, updated_at = ? WHERE id = ?',
              ).run('cancelled', timestamp, 'Deleted from Held Bills', timestamp, order.id);
              if (order.table_id) {
                releaseTableIfUnoccupied(db, order.table_id, timestamp);
              }
              recordOrderAudit(db, {
                orderId: String(order.id),
                actorUserId: actor.userId || '',
                action: 'status_changed',
                details: {
                  from: order.status,
                  to: 'cancelled',
                  reason: 'Deleted from Held Bills',
                },
              });
              cancelledOrderId = order.id;
            }
          }
        }
        if (current.status !== 'cancelled') {
          db.prepare(
            "UPDATE held_draft_orders SET status = 'cancelled', updated_at = ? WHERE id = ?",
          ).run(timestamp, id);
          deleted = true;
          recordAudit({
            action: 'held_order.deleted',
            entityId: id,
            details: {
              reference_code: current.reference_code,
              cancelled_order_id: cancelledOrderId,
            },
          });
        }
      });
      if (cancelledOrderId !== null) {
        notifyOrderUpdated();
        notifyKdsUpdate();
      }
      res.json({ success: true, deleted, cancelledOrderId });
    } catch (error) {
      res.locals.postHogError = error;
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode) return res.status(statusCode).json({ error: (error as Error).message });
      console.error('[API] held-drafts DELETE error:', error);
      res.status(500).json({ error: 'Could not delete held order' });
    }
  },
);

export const heldDraftRoutes = router;
