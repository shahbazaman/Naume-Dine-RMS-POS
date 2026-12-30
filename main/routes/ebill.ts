import { createHmac, timingSafeEqual } from 'node:crypto';
import { Router, Request, Response } from 'express';
import expressRateLimit from 'express-rate-limit';
import { getDatabase, getSettingValue } from '../db';
import { buildInvoicePdfBuffer, type InvoicePdfData } from '../lib/invoice-pdf';
import { parsePhoneE164 } from '../lib/phone';
import { asyncHandler } from '../middleware/async-handler';
import { getJWTSecret } from '../security/jwt-secret';
import { requirePermission } from '../services/authorization';
import * as whatsapp from '../services/whatsapp';
import {
  DEFAULT_WHATSAPP_TEMPLATES,
  renderWhatsAppTemplate,
} from '../../shared/whatsapp-automation';

export const ebillRoutes = Router();

const SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const publicRateLimit = expressRateLimit({
  windowMs: 60 * 1000,
  limit: 90,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});

function readBranding(key: string): string {
  try {
    const row = getDatabase()
      .prepare('SELECT value FROM pp_inventory_settings WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row?.value || '';
  } catch {
    return '';
  }
}

function signEbillToken(billId: number, expiresAtMs = Date.now() + SHARE_TTL_MS): string {
  const payload = Buffer.from(JSON.stringify({ b: billId, e: expiresAtMs }), 'utf8').toString(
    'base64url',
  );
  const sig = createHmac('sha256', getJWTSecret())
    .update(`ebill-v1:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyEbillToken(token: string): number | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = createHmac('sha256', getJWTSecret())
    .update(`ebill-v1:${payload}`)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      b?: number;
      e?: number;
    };
    if (!Number.isInteger(parsed.b) || (parsed.b as number) <= 0) return null;
    if (!Number.isFinite(parsed.e) || Date.now() > (parsed.e as number)) return null;
    return parsed.b as number;
  } catch {
    return null;
  }
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return true;
  return h.endsWith('.local');
}

function resolvePublicBaseUrl(req: Request, rawOverride?: unknown): string {
  const saved = String(
    getSettingValue('ebill_public_base_url') || process.env.PUBLIC_BASE_URL || '',
  ).trim();
  const candidates = [rawOverride, saved];
  for (const cand of candidates) {
    if (typeof cand !== 'string' || !cand.trim()) continue;
    try {
      const u = new URL(cand.trim());
      if (
        (u.protocol === 'http:' || u.protocol === 'https:') &&
        !isPrivateOrLocalHost(u.hostname)
      ) {
        return u.origin;
      }
    } catch {
      // Ignore invalid override
    }
  }
  const protoHeader = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim();
  const proto = protoHeader === 'https' || protoHeader === 'http' ? protoHeader : req.protocol;
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3001')
    .split(',')[0]
    .trim();
  if (saved) {
    try {
      return new URL(saved).origin;
    } catch {
      // Ignore
    }
  }
  return `${proto}://${host}`;
}

function safeFileName(billNumber: string): string {
  return `Invoice-${String(billNumber || 'bill').replace(/[^a-zA-Z0-9_-]+/g, '-')}.pdf`;
}

function loadBillForEbill(
  billId: number,
): (InvoicePdfData & { logoDataUrl: string | null }) | null {
  const db = getDatabase();
  const bill = db
    .prepare(
      `SELECT b.*, o.order_number, o.type AS order_type, t.number AS table_name,
              COALESCE(c.name, oc.name) AS customer_name,
              COALESCE(c.phone, oc.phone) AS customer_phone
       FROM bills b
       LEFT JOIN orders o ON o.id = b.order_id
       LEFT JOIN tables t ON t.id = o.table_id
       LEFT JOIN customers c ON c.id = b.customer_id
       LEFT JOIN customers oc ON oc.id = o.customer_id
       WHERE b.id = ?`,
    )
    .get(billId) as Record<string, unknown> | undefined;

  if (!bill) return null;

  const billItems = db
    .prepare(
      `SELECT bi.quantity AS bill_qty, oi.product_name, oi.unit_price, oi.quantity AS order_qty,
              oi.total, oi.variant_selection, oi.special_instructions
       FROM bill_items bi
       JOIN order_items oi ON oi.id = bi.order_item_id
       WHERE bi.bill_id = ?`,
    )
    .all(billId) as Array<Record<string, unknown>>;

  let items = billItems.map((row) => {
    const qty = Number(row.bill_qty || row.order_qty || 1);
    const rate = Number(row.unit_price || 0);
    const orderQty = Number(row.order_qty || qty);
    const total =
      orderQty > 0 ? (Number(row.total || rate * orderQty) * qty) / orderQty : rate * qty;
    const details = [row.variant_selection, row.special_instructions]
      .filter((v) => typeof v === 'string' && v.trim() && v.trim() !== '{}' && v.trim() !== '[]')
      .map((v) => String(v).trim())
      .join(' | ');
    return {
      name: String(row.product_name || 'Item'),
      quantity: qty,
      unitPrice: Number(rate.toFixed(2)),
      total: Number(total.toFixed(2)),
      details: details && details.length <= 80 ? details : undefined,
    };
  });

  if (items.length === 0 && bill.order_id) {
    const orderItems = db
      .prepare(
        `SELECT product_name, unit_price, quantity, total
         FROM order_items
         WHERE order_id = ? AND status NOT IN ('cancelled','voided')`,
      )
      .all(bill.order_id) as Array<Record<string, unknown>>;
    items = orderItems.map((row) => ({
      name: String(row.product_name || 'Item'),
      quantity: Number(row.quantity || 1),
      unitPrice: Number(row.unit_price || 0),
      total: Number(row.total || 0),
      details: undefined,
    }));
  }

  let taxRows: Array<{ label: string; amount: number }> = [];
  if (typeof bill.tax_breakdown === 'string' && bill.tax_breakdown.trim()) {
    try {
      const parsed = JSON.parse(bill.tax_breakdown);
      if (Array.isArray(parsed)) {
        taxRows = parsed
          .filter((r) => r && typeof r === 'object')
          .map((r) => ({
            label: String(
              (r as { name?: unknown; label?: unknown }).name ||
                (r as { label?: unknown }).label ||
                'Tax',
            ),
            amount: Number((r as { amount?: unknown }).amount || 0),
          }))
          .filter((r) => Number.isFinite(r.amount) && r.amount > 0);
      }
    } catch {
      // Ignore malformed legacy breakdown JSON
    }
  }

  let payments: Array<{ method: string; amount: number }> = [];
  if (typeof bill.payment_details === 'string' && bill.payment_details.trim()) {
    try {
      const parsed = JSON.parse(bill.payment_details);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      payments = list
        .filter((p) => p && typeof p === 'object')
        .map((p) => ({
          method: String((p as { method?: unknown }).method || 'Payment'),
          amount: Number((p as { amount?: unknown }).amount || 0),
        }))
        .filter((p) => Number.isFinite(p.amount) && p.amount > 0);
    } catch {
      // Ignore malformed legacy payment details
    }
  }

  const storeName =
    readBranding('branding_client_name') ||
    getSettingValue('business_name') ||
    getSettingValue('store_name') ||
    'Restaurant';
  const rawLogo = readBranding('branding_client_logo') || getSettingValue('receipt_logo') || '';
  const logoDataUrl = rawLogo.startsWith('data:image/') ? rawLogo : null;
  const chargesTotal =
    Number(bill.delivery_charge || 0) +
    Number(bill.packaging_charge || 0) +
    Number(bill.service_charge || 0);

  return {
    storeName,
    logoDataUrl,
    storeAddress: getSettingValue('business_address') || getSettingValue('store_address') || '',
    storePhone: getSettingValue('business_phone') || getSettingValue('store_phone') || '',
    taxId: getSettingValue('gstin') || getSettingValue('tax_id') || '',
    billNumber: String(bill.bill_number || `#${billId}`),
    orderNumber: bill.order_number ? String(bill.order_number) : undefined,
    orderType: bill.order_type ? String(bill.order_type).replace(/_/g, ' ') : undefined,
    tableName: bill.table_name ? String(bill.table_name) : undefined,
    issuedAt: String(bill.created_at || new Date().toISOString())
      .slice(0, 19)
      .replace('T', ' '),
    customerName: bill.customer_name ? String(bill.customer_name) : undefined,
    customerPhone: bill.customer_phone ? String(bill.customer_phone) : undefined,
    paymentStatus: String(bill.payment_status || 'unpaid'),
    currencyCode: getSettingValue('currency') || 'INR',
    items,
    subtotal: Number(bill.subtotal || 0),
    discountAmount: Number(bill.discount_amount || 0),
    chargesTotal: Number(chargesTotal.toFixed(2)),
    taxAmount: Number(bill.tax_amount || 0),
    taxRows,
    roundOff: Number(bill.round_off || 0),
    total: Number(bill.total || 0),
    paidAmount: Number(bill.paid_amount || 0),
    balance: Number(bill.balance || 0),
    payments,
    footerNote: getSettingValue('receipt_footer') || undefined,
  };
}

function buildShareUrls(baseUrl: string, token: string) {
  const clean = baseUrl.replace(/\/+$/, '');
  return {
    viewUrl: `${clean}/ebill/?t=${encodeURIComponent(token)}`,
    pdfUrl: `${clean}/api/ebill/public/${encodeURIComponent(token)}/pdf`,
    downloadUrl: `${clean}/api/ebill/public/${encodeURIComponent(token)}/pdf?download=1`,
  };
}

// ── Public endpoints (exempt from JWT auth in main/server.ts by exact regex) ──

ebillRoutes.get('/public/:token', publicRateLimit, (req: Request, res: Response) => {
  const billId = verifyEbillToken(String(req.params.token || ''));
  if (!billId) {
    res.status(404).json({ error: 'E-Bill link is invalid or expired.' });
    return;
  }
  const invoice = loadBillForEbill(billId);
  if (!invoice) {
    res.status(404).json({ error: 'Invoice not found.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json(invoice);
});

ebillRoutes.get('/public/:token/pdf', publicRateLimit, (req: Request, res: Response) => {
  const billId = verifyEbillToken(String(req.params.token || ''));
  if (!billId) {
    res.status(404).json({ error: 'E-Bill link is invalid or expired.' });
    return;
  }
  const invoice = loadBillForEbill(billId);
  if (!invoice) {
    res.status(404).json({ error: 'Invoice not found.' });
    return;
  }
  const pdf = buildInvoicePdfBuffer(invoice);
  const fileName = safeFileName(invoice.billNumber);
  const disp = req.query.download === '1' ? 'attachment' : 'inline';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${disp}; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
});

// ── Authenticated endpoints ──

ebillRoutes.get('/config', requirePermission('settings.view'), (_req: Request, res: Response) => {
  res.json({
    publicBaseUrl: String(
      getSettingValue('ebill_public_base_url') || process.env.PUBLIC_BASE_URL || '',
    ),
  });
});

ebillRoutes.put('/config', requirePermission('settings.manage'), (req: Request, res: Response) => {
  const raw = String(req.body?.publicBaseUrl || '')
    .trim()
    .replace(/\/+$/, '');
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        res.status(400).json({ error: 'Enter a valid http:// or https:// URL' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Enter a valid http:// or https:// URL' });
      return;
    }
  }
  getDatabase()
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES ('ebill_public_base_url', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(raw, new Date().toISOString());
  res.json({ publicBaseUrl: raw });
});

ebillRoutes.post(
  '/:billId/link',
  requirePermission('bills.read'),
  (req: Request, res: Response) => {
    const billId = Number(req.params.billId);
    if (!Number.isInteger(billId) || billId <= 0) {
      res.status(400).json({ error: 'Invalid bill ID' });
      return;
    }
    const invoice = loadBillForEbill(billId);
    if (!invoice) {
      res.status(404).json({ error: 'Bill not found' });
      return;
    }
    const expiresAtMs = Date.now() + SHARE_TTL_MS;
    const token = signEbillToken(billId, expiresAtMs);
    const baseUrl = resolvePublicBaseUrl(req, req.body?.baseUrl);
    const urls = buildShareUrls(baseUrl, token);
    res.json({
      token,
      billNumber: invoice.billNumber,
      expiresAt: new Date(expiresAtMs).toISOString(),
      ...urls,
    });
  },
);

ebillRoutes.get('/:billId/pdf', requirePermission('bills.read'), (req: Request, res: Response) => {
  const billId = Number(req.params.billId);
  if (!Number.isInteger(billId) || billId <= 0) {
    res.status(400).json({ error: 'Invalid bill ID' });
    return;
  }
  const invoice = loadBillForEbill(billId);
  if (!invoice) {
    res.status(404).json({ error: 'Bill not found' });
    return;
  }
  const pdf = buildInvoicePdfBuffer(invoice);
  const fileName = safeFileName(invoice.billNumber);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.send(pdf);
});

function buildReceiptTemplateCaption(opts: {
  billId: number;
  customerId?: string | number | null;
  pointsEarned?: number;
  urls: { viewUrl: string; pdfUrl: string; downloadUrl: string };
  invoice: InvoicePdfData;
}): string {
  const { billId, customerId, pointsEarned, urls, invoice } = opts;
  const config = whatsapp.getAutomationConfig();
  const afterPaymentRule = config.rules.find((r) => r.trigger === 'after_payment');
  const tpl =
    (afterPaymentRule
      ? config.templates.find((t) => t.id === afterPaymentRule.templateId)
      : undefined) ??
    config.templates.find((t) => t.id === 'receipt') ??
    DEFAULT_WHATSAPP_TEMPLATES.find((t) => t.id === 'receipt');

  const context = whatsapp.buildWhatsAppTemplateContext({
    billId,
    customerId: customerId ?? null,
    pointsEarned,
  });
  context.ebill_link = urls.viewUrl;
  context.ebill_pdf_link = urls.downloadUrl;

  let caption = tpl ? renderWhatsAppTemplate(tpl.body, context) : '';
  if (!caption) {
    const currencyPrefix =
      invoice.currencyCode.toUpperCase() === 'INR' ? '₹' : `${invoice.currencyCode} `;
    caption = [
      `Thank you for ordering from *${invoice.storeName}*!`,
      '',
      `Bill No: *${invoice.billNumber}*`,
      `Total: *${currencyPrefix}${invoice.total.toFixed(2)}* (${invoice.paymentStatus.toUpperCase()})`,
    ].join('\n');
  }

  // Always include working E-Bill & PDF links even if a saved template omits the placeholders.
  const missingLinks: string[] = [];
  if (!caption.includes(urls.viewUrl)) missingLinks.push(`View E-Bill: ${urls.viewUrl}`);
  if (!caption.includes(urls.downloadUrl)) missingLinks.push(`Download PDF: ${urls.downloadUrl}`);
  if (missingLinks.length > 0) {
    caption = `${caption}\n\n${missingLinks.join('\n')}`;
  }
  return caption;
}

ebillRoutes.post(
  '/:billId/whatsapp-pdf',
  requirePermission('whatsapp.use'),
  asyncHandler(async (req: Request, res: Response) => {
    const billId = Number(req.params.billId);
    if (!Number.isInteger(billId) || billId <= 0) {
      res.status(400).json({ error: 'Invalid bill ID' });
      return;
    }
    const invoice = loadBillForEbill(billId);
    if (!invoice) {
      res.status(404).json({ error: 'Bill not found' });
      return;
    }

    const token = signEbillToken(billId);
    const baseUrl = resolvePublicBaseUrl(req, req.body?.baseUrl);
    const urls = buildShareUrls(baseUrl, token);
    const customerId =
      req.body?.customerId !== undefined && req.body?.customerId !== null
        ? String(req.body.customerId)
        : null;
    const rawPoints = req.body?.pointsEarned;
    const pointsEarned =
      rawPoints !== undefined && rawPoints !== null && Number.isFinite(Number(rawPoints))
        ? Number(rawPoints)
        : undefined;
    const caption = buildReceiptTemplateCaption({
      billId,
      customerId,
      pointsEarned,
      urls,
      invoice,
    });

    const rawPhone = String(req.body?.phone_e164 || invoice.customerPhone || '').trim();
    const tenantCountry = getSettingValue('country') || 'IN';
    const parsedPhone = rawPhone ? parsePhoneE164(rawPhone, tenantCountry) : null;
    let digitsForWa = parsedPhone
      ? parsedPhone.e164.replace(/\D/g, '')
      : rawPhone.replace(/\D/g, '');
    if (digitsForWa.length === 10 && tenantCountry.toUpperCase() === 'IN') {
      digitsForWa = `91${digitsForWa}`;
    }
    const fallbackUrl = digitsForWa
      ? `https://wa.me/${digitsForWa}?text=${encodeURIComponent(caption)}`
      : `https://wa.me/?text=${encodeURIComponent(caption)}`;

    if (!parsedPhone) {
      res.json({
        ok: false,
        mode: 'fallback',
        reason: 'phone_required',
        fallbackUrl,
        caption,
        ...urls,
      });
      return;
    }

    const pdfBuffer = buildInvoicePdfBuffer(invoice);
    const fileName = safeFileName(invoice.billNumber);
    const userId = String((req as Request & { user?: { userId?: string } }).user?.userId || '');

    const result = await whatsapp.sendMessage({
      phoneE164: parsedPhone.e164,
      body: caption,
      billId,
      customerId,
      kind: 'bill_receipt',
      userId: userId || null,
      document: {
        buffer: pdfBuffer,
        mimetype: 'application/pdf',
        fileName,
      },
    });

    if (!result.ok) {
      res.json({
        ok: false,
        mode: 'fallback',
        reason: result.reason,
        error: result.error,
        fallbackUrl,
        caption,
        ...urls,
      });
      return;
    }

    res.json({
      ok: true,
      mode: 'sent_pdf',
      messageId: result.messageId,
      fileName,
      ...urls,
    });
  }),
);
