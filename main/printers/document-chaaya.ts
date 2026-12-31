/**
 * Custom Chaaya Co thermal receipt layout (activated via bill_template = {"source":"core","id":"chaaya"}).
 * Keeps classic/compact golden receipts untouched while matching the exact requested store layout.
 */
import {
  displayCellWidth,
  padToDisplayCells,
  truncateToDisplayCells,
} from '../../shared/print/width';
import type { ThermalPrinterCapabilities } from '../../shared/print/thermal-capabilities';
import { buildEscPos, resolveCurrencyPrefix, type PrintWarning } from './formatting-helpers';
import type { PrinterCutMode } from './profiles';

function money(value: unknown, prefix: string): string {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  return `${prefix.trim()}${safe.toFixed(2)}`;
}

function twoCol(left: string, right: string, cols: number): string {
  const r = String(right || '');
  const rWidth = displayCellWidth(r);
  const availLeft = Math.max(1, cols - rWidth - 1);
  const l = truncateToDisplayCells(String(left || ''), availLeft);
  const gap = Math.max(1, cols - displayCellWidth(l) - rWidth);
  return `${l}${' '.repeat(gap)}${r}`;
}

function formatDateTime(raw: unknown, timezone?: string): string {
  const str = String(raw || '').trim();
  const date = str ? new Date(str.includes('T') ? str : `${str.replace(' ', 'T')}Z`) : new Date();
  if (Number.isNaN(date.getTime())) return str || '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function parsePayments(raw: unknown): Array<{
  method: string;
  amount: number;
  tendered?: number;
  change?: number;
}> {
  if (!raw) return [];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list
      .filter((p) => p && typeof p === 'object')
      .map((p) => {
        const rec = p as Record<string, unknown>;
        return {
          method: String(rec.method || 'Cash'),
          amount: Number(rec.amount) || 0,
          tendered:
            rec.tendered !== undefined && rec.tendered !== null ? Number(rec.tendered) : undefined,
          change: rec.change !== undefined && rec.change !== null ? Number(rec.change) : undefined,
        };
      })
      .filter((p) => p.amount > 0);
  } catch {
    return [];
  }
}

function methodLabel(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower === 'cash') return 'Cash';
  if (lower === 'upi') return 'UPI';
  if (lower === 'card') return 'Card';
  if (lower === 'wallet' || lower === 'loyalty') return 'Loyalty';
  return raw.trim() || 'Payment';
}

export function isChaayaTemplate(template?: string): boolean {
  if (!template) return false;
  if (template === 'chaaya') return true;
  try {
    const parsed = JSON.parse(template) as { source?: string; id?: string };
    return parsed?.source === 'core' && parsed?.id === 'chaaya';
  } catch {
    return false;
  }
}

export function renderChaayaReceipt(
  order: Record<string, any>,
  bill: Record<string, any>,
  biz: Record<string, any>,
  opts: {
    columns: number;
    useUnicode: boolean;
    isReprint: boolean;
    cutMode: PrinterCutMode;
    warnings?: PrintWarning[];
    arabicShaping: boolean;
    language: string;
    capabilities?: ThermalPrinterCapabilities;
  },
): Buffer {
  const cols = Math.max(24, Math.floor(opts.columns || 42));
  const dash = '-'.repeat(cols);
  const currencySymbol = String(biz?.currency_symbol || biz?.currency || 'INR');
  const prefix = resolveCurrencyPrefix(
    currencySymbol,
    opts.useUnicode,
    opts.capabilities,
    false,
    String(biz?.currency || 'INR'),
  );
  const storeName = String(biz?.name || 'Chaaya Co').trim();
  const storePhone = String(biz?.phone || '').trim();
  const orderNumber = String(order?.order_number || '').trim();
  const billNumber = String(bill?.bill_number || '').trim();
  const isDraft =
    billNumber.toUpperCase() === 'DRAFT' ||
    String(biz?.footer_note || '')
      .toUpperCase()
      .includes('DRAFT');
  const dateStr = formatDateTime(
    order?.created_at || bill?.created_at,
    biz?.timezone || 'Asia/Kolkata',
  );
  const customerName = String(biz?.customer_name || '').trim();
  const customerPhone = String(biz?.customer_phone || '').trim();
  const tableName = String(order?.table?.name || '').trim();

  const lines: string[] = ['{INIT}'];
  // 1. Header: big bold brand name + branch phone directly below (no address / no instagram)
  lines.push(`{CENTER}{BOLD}{DOUBLE_HEIGHT}${storeName}{/DOUBLE_HEIGHT}{/BOLD}{/CENTER}`);
  if (storePhone && biz?.show_phone !== false) {
    lines.push(`{CENTER}${storePhone}{/CENTER}`);
  }
  lines.push(dash);

  // 2. Order # (bold) & Invoice # (same line if fits, else two clean lines)
  const ordLabel = orderNumber ? `Order #: ${orderNumber}` : '';
  const invLabel = billNumber && billNumber !== orderNumber ? `Invoice #: ${billNumber}` : '';
  if (ordLabel && invLabel) {
    if (displayCellWidth(ordLabel) + 2 + displayCellWidth(invLabel) <= cols) {
      lines.push(`{BOLD}${ordLabel}{/BOLD}  ${invLabel}`);
    } else {
      lines.push(`{BOLD}${ordLabel}{/BOLD}`);
      lines.push(invLabel);
    }
  } else if (ordLabel) {
    lines.push(`{BOLD}${ordLabel}{/BOLD}`);
  } else if (invLabel) {
    lines.push(invLabel);
  }
  if (opts.isReprint) lines.push('{BOLD}REPRINT{/BOLD}');

  // 3. Date & time, then labeled Customer / Phone / Table directly underneath
  if (dateStr) lines.push(`Date: ${dateStr}`);
  if (customerName && biz?.show_customer_name !== false) {
    lines.push(`Customer: ${customerName}`);
  }
  if (customerPhone && biz?.show_customer_phone !== false) {
    lines.push(`Phone: ${customerPhone}`);
  }
  if (tableName && biz?.show_table_number !== false) {
    lines.push(`Table: ${tableName}`);
  }
  lines.push(dash);

  // 4. Bold item header: Item / Qty / Amount
  const qtyWidth = 4;
  const amtWidth = 10;
  const nameWidth = Math.max(8, cols - qtyWidth - amtWidth - 2);
  const headerLine = `${padToDisplayCells('Item', nameWidth, 'left')} ${padToDisplayCells('Qty', qtyWidth, 'right')} ${padToDisplayCells('Amount', amtWidth, 'right')}`;
  lines.push(`{BOLD}${headerLine}{/BOLD}`);
  lines.push(dash);

  // 5. Item rows
  const items = Array.isArray(order?.items)
    ? order.items.filter((it: any) => it?.status !== 'cancelled' && it?.status !== 'voided')
    : [];
  for (const item of items) {
    const qty = Number(item?.quantity) || 0;
    const qtyText = Number.isInteger(qty) ? String(qty) : qty.toFixed(2);
    const amtText = money(item?.total, prefix);
    const prodName = String(item?.product_name || 'Item').trim();
    const rowName = truncateToDisplayCells(prodName, nameWidth);
    const row = `${padToDisplayCells(rowName, nameWidth, 'left')} ${padToDisplayCells(qtyText, qtyWidth, 'right')} ${padToDisplayCells(amtText, amtWidth, 'right')}`;
    lines.push(`{FINANCIAL}${row}{/FINANCIAL}`);
    if (displayCellWidth(prodName) > nameWidth) {
      lines.push(`  ${truncateToDisplayCells(prodName.slice(rowName.length).trim(), cols - 2)}`);
    }
    const addons = Array.isArray(item?.addons) ? item.addons : [];
    for (const addon of addons) {
      if (addon?.name) lines.push(`  + ${truncateToDisplayCells(String(addon.name), cols - 4)}`);
    }
    if (item?.special_instructions) {
      lines.push(`  (${truncateToDisplayCells(String(item.special_instructions), cols - 4)})`);
    }
  }
  lines.push(dash);

  // 6. Subtotal, optional discount/tax/charges, and BIG bold TOTAL
  lines.push(`{FINANCIAL}${twoCol('Subtotal', money(bill?.subtotal, prefix), cols)}{/FINANCIAL}`);
  const discount = Number(bill?.discount_amount) || 0;
  if (discount > 0) {
    lines.push(`{FINANCIAL}${twoCol('Discount', `-${money(discount, prefix)}`, cols)}{/FINANCIAL}`);
  }
  const tax = Number(bill?.tax_amount) || 0;
  if (tax > 0) {
    lines.push(`{FINANCIAL}${twoCol('Tax', money(tax, prefix), cols)}{/FINANCIAL}`);
  }
  const charges =
    (Number(bill?.service_charge) || 0) +
    (Number(bill?.delivery_charge) || 0) +
    (Number(bill?.packaging_charge) || 0);
  if (charges > 0) {
    lines.push(`{FINANCIAL}${twoCol('Charges', money(charges, prefix), cols)}{/FINANCIAL}`);
  }
  lines.push(
    `{BOLD}{DOUBLE_HEIGHT}{FINANCIAL}${twoCol('TOTAL', money(bill?.total, prefix), cols)}{/FINANCIAL}{/DOUBLE_HEIGHT}{/BOLD}`,
  );

  // 7. Payments + dashed partition between Cash and Cash Received / Change
  const payments = parsePayments(bill?.payment_details);
  if (payments.length > 0) {
    lines.push(dash);
    let cashTendered = 0;
    let cashChange = 0;
    for (const p of payments) {
      lines.push(
        `{FINANCIAL}${twoCol(methodLabel(p.method), money(p.amount, prefix), cols)}{/FINANCIAL}`,
      );
      if (p.method.trim().toLowerCase() === 'cash') {
        if (p.tendered && p.tendered > 0) cashTendered += p.tendered;
        if (p.change && p.change > 0) cashChange += p.change;
      }
    }
    if (cashTendered > 0 || cashChange > 0) {
      const receivedAmt =
        cashTendered > 0 ? cashTendered : (Number(bill?.paid_amount) || 0) + cashChange;
      lines.push(dash);
      lines.push(
        `{FINANCIAL}${twoCol('Cash Received', money(receivedAmt, prefix), cols)}{/FINANCIAL}`,
      );
      lines.push(`{FINANCIAL}${twoCol('Change', money(cashChange, prefix), cols)}{/FINANCIAL}`);
    }
  }

  // 8. Loyalty points earned & balance
  const pointsEarned = Number(biz?.points_earned) || 0;
  const hasBalance = biz?.points_balance !== null && biz?.points_balance !== undefined;
  const pointsBalance = hasBalance ? Number(biz.points_balance) || 0 : 0;
  if (pointsEarned > 0 || (hasBalance && pointsBalance > 0)) {
    lines.push(dash);
    const left = `Points Earned: ${pointsEarned}`;
    const right = `Points Balance: ${pointsBalance}`;
    if (displayCellWidth(left) + 2 + displayCellWidth(right) <= cols) {
      lines.push(twoCol(left, right, cols));
    } else {
      lines.push(left);
      if (hasBalance) lines.push(right);
    }
  }

  // 9. Clean footer only (no address, no bottom phone, no instagram)
  lines.push(dash);
  lines.push('{CENTER}Thank you!{/CENTER}');
  if (isDraft) {
    lines.push('{CENTER}{BOLD}DRAFT - NOT PAID{/BOLD}{/CENTER}');
  }
  // Separate '{CUT}' entry so buildEscPos emits ESC d 5 + GS V (flushes buffer cleanly & cuts).
  lines.push('{CUT}');

  return buildEscPos(
    lines,
    opts.useUnicode,
    {
      cutMode: opts.cutMode,
      arabicShaping: opts.arabicShaping,
      columns: cols,
      language: opts.language,
      capabilities: opts.capabilities,
    },
    opts.warnings ?? [],
  );
}
