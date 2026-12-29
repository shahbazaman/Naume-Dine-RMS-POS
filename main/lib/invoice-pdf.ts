/**
 * Pure-TypeScript RFC-valid PDF 1.4 Tax Invoice generator (zero external dependencies).
 * Works identically on Windows, macOS, Linux, and Android Termux without Chromium/native addons.
 */

export interface InvoicePdfLineItem {
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
  details?: string;
}

export interface InvoicePdfTaxRow {
  label: string;
  amount: number;
}

export interface InvoicePdfData {
  storeName: string;
  storeAddress?: string;
  storePhone?: string;
  taxId?: string;
  billNumber: string;
  orderNumber?: string;
  orderType?: string;
  tableName?: string;
  issuedAt: string;
  customerName?: string;
  customerPhone?: string;
  paymentStatus: string;
  currencyCode: string;
  items: InvoicePdfLineItem[];
  subtotal: number;
  discountAmount: number;
  chargesTotal: number;
  taxAmount: number;
  taxRows?: InvoicePdfTaxRow[];
  roundOff: number;
  total: number;
  paidAmount: number;
  balance: number;
  payments?: Array<{ method: string; amount: number }>;
  footerNote?: string;
}

function toAscii(raw: string): string {
  return String(raw || '')
    .replaceAll('₹', 'Rs.')
    .replaceAll('€', 'EUR ')
    .replaceAll('£', 'GBP ')
    .replaceAll('—', '-')
    .replaceAll('–', '-')
    .replaceAll('·', '-')
    .replaceAll('•', '*')
    .replaceAll('“', '"')
    .replaceAll('”', '"')
    .replaceAll('’', "'")
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escPdf(raw: string): string {
  return toAscii(raw).replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
}

function fmtMoney(amount: number, currencyCode: string): string {
  const prefix = currencyCode.toUpperCase() === 'INR' ? 'Rs. ' : `${currencyCode.toUpperCase()} `;
  return `${prefix}${Number(amount || 0).toFixed(2)}`;
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = toAscii(text).trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w.slice(0, maxChars);
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w.slice(0, maxChars);
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function buildInvoicePdfBuffer(data: InvoicePdfData): Buffer {
  const pageW = 595; // A4 width (pt)
  const pageH = 842; // A4 height (pt)
  const margin = 42;
  const rightX = pageW - margin;
  const contentW = rightX - margin;

  const pages: string[][] = [[]];
  let y = pageH - margin;

  const cur = () => pages[pages.length - 1];
  const push = (cmd: string) => cur().push(cmd);

  const ensureSpace = (needed: number) => {
    if (y - needed < margin + 28) {
      pages.push([]);
      y = pageH - margin;
    }
  };

  const drawText = (
    text: string,
    x: number,
    yy: number,
    opts?: { bold?: boolean; size?: number; align?: 'left' | 'right' | 'center'; gray?: number },
  ) => {
    const size = opts?.size ?? 10;
    const font = opts?.bold ? '/F2' : '/F1';
    const g = opts?.gray ?? 0.1;
    const safe = toAscii(text);
    let tx = x;
    const approxCharW = size * (opts?.bold ? 0.54 : 0.5);
    if (opts?.align === 'right') tx = x - safe.length * approxCharW;
    if (opts?.align === 'center') tx = x - (safe.length * approxCharW) / 2;
    push(
      `q ${g} ${g} ${g} rg BT ${font} ${size} Tf 1 0 0 1 ${tx.toFixed(1)} ${yy.toFixed(1)} Tm (${escPdf(safe)}) Tj ET Q`,
    );
  };

  const drawLine = (yPos: number, thickness = 0.6, gray = 0.8) => {
    push(
      `q ${thickness} w ${gray} ${gray} ${gray} RG ${margin} ${yPos.toFixed(1)} m ${rightX} ${yPos.toFixed(1)} l S Q`,
    );
  };

  const fillRect = (x: number, yPos: number, w: number, h: number, gray = 0.95) => {
    push(
      `q ${gray} ${gray} ${gray} rg ${x.toFixed(1)} ${yPos.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f Q`,
    );
  };

  // Header band
  fillRect(margin, y - 58, contentW, 64, 0.96);
  drawText(data.storeName || 'Tax Invoice', margin + 12, y - 16, { bold: true, size: 17 });
  let headerY = y - 32;
  if (data.storeAddress) {
    drawText(data.storeAddress.slice(0, 72), margin + 12, headerY, { size: 9, gray: 0.35 });
    headerY -= 12;
  }
  const metaParts = [
    data.storePhone ? `Tel: ${data.storePhone}` : '',
    data.taxId ? `Tax/GSTIN: ${data.taxId}` : '',
  ].filter(Boolean);
  if (metaParts.length > 0) {
    drawText(metaParts.join('  |  '), margin + 12, headerY, { size: 9, gray: 0.35 });
  }
  drawText('TAX INVOICE', rightX - 12, y - 18, {
    bold: true,
    size: 12,
    align: 'right',
    gray: 0.25,
  });
  const statusUpper = String(data.paymentStatus || 'unpaid').toUpperCase();
  drawText(`STATUS: ${statusUpper}`, rightX - 12, y - 36, {
    bold: true,
    size: 9,
    align: 'right',
    gray: 0.35,
  });
  y -= 78;

  // Bill & Customer info
  drawText(`Invoice No : ${data.billNumber}`, margin, y, { bold: true, size: 10 });
  drawText(`Date : ${data.issuedAt}`, rightX, y, { size: 9.5, align: 'right', gray: 0.25 });
  y -= 15;
  const orderInfo = [
    data.orderNumber ? `Order: ${data.orderNumber}` : '',
    data.orderType ? `Type: ${data.orderType}` : '',
    data.tableName ? `Table: ${data.tableName}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  if (orderInfo) {
    drawText(orderInfo, margin, y, { size: 9.5, gray: 0.3 });
    y -= 15;
  }
  if (data.customerName || data.customerPhone) {
    const cust = [data.customerName || 'Guest', data.customerPhone || '']
      .filter(Boolean)
      .join('  -  ');
    drawText(`Customer   : ${cust}`, margin, y, { size: 9.5, gray: 0.25 });
    y -= 15;
  }

  y -= 6;
  drawLine(y, 1, 0.2);
  y -= 16;

  // Table header
  const colQtyX = rightX - 155;
  const colRateX = rightX - 88;
  const colAmtX = rightX;
  fillRect(margin, y - 5, contentW, 20, 0.93);
  drawText('ITEM', margin + 6, y + 1, { bold: true, size: 9, gray: 0.2 });
  drawText('QTY', colQtyX, y + 1, { bold: true, size: 9, align: 'right', gray: 0.2 });
  drawText('RATE', colRateX, y + 1, { bold: true, size: 9, align: 'right', gray: 0.2 });
  drawText('AMOUNT', colAmtX - 4, y + 1, { bold: true, size: 9, align: 'right', gray: 0.2 });
  y -= 20;

  // Line items
  for (const item of data.items) {
    const nameLines = wrapText(item.name, 46);
    const detailLines = item.details ? wrapText(item.details, 46) : [];
    const blockH = Math.max(16, nameLines.length * 12 + detailLines.length * 10 + 6);
    ensureSpace(blockH + 10);

    drawText(nameLines[0] || item.name, margin + 6, y, { size: 9.5, bold: false });
    drawText(String(Number(item.quantity || 0)), colQtyX, y, { size: 9.5, align: 'right' });
    drawText(Number(item.unitPrice || 0).toFixed(2), colRateX, y, { size: 9.5, align: 'right' });
    drawText(Number(item.total || 0).toFixed(2), colAmtX - 4, y, {
      size: 9.5,
      align: 'right',
      bold: true,
    });
    y -= 12;

    for (let i = 1; i < nameLines.length; i += 1) {
      drawText(nameLines[i], margin + 6, y, { size: 9 });
      y -= 11;
    }
    for (const dLine of detailLines) {
      drawText(dLine, margin + 10, y, { size: 8, gray: 0.4 });
      y -= 10;
    }
    drawLine(y + 4, 0.4, 0.88);
    y -= 8;
  }

  // Totals block
  ensureSpace(150);
  y -= 4;
  drawLine(y + 6, 0.9, 0.35);
  y -= 10;

  const drawTotalRow = (label: string, value: string, bold = false, size = 9.5) => {
    drawText(label, rightX - 150, y, { bold, size, align: 'right', gray: bold ? 0.08 : 0.3 });
    drawText(value, rightX - 4, y, { bold, size, align: 'right', gray: bold ? 0.08 : 0.2 });
    y -= bold ? 18 : 14;
  };

  drawTotalRow('Subtotal', fmtMoney(data.subtotal, data.currencyCode));
  if (data.discountAmount > 0) {
    drawTotalRow('Discount', `-${fmtMoney(data.discountAmount, data.currencyCode)}`);
  }
  if (data.chargesTotal > 0) {
    drawTotalRow('Charges', fmtMoney(data.chargesTotal, data.currencyCode));
  }
  if (data.taxRows && data.taxRows.length > 0) {
    for (const tr of data.taxRows) {
      if (tr.amount > 0) drawTotalRow(tr.label, fmtMoney(tr.amount, data.currencyCode));
    }
  } else if (data.taxAmount > 0) {
    drawTotalRow('Tax / GST', fmtMoney(data.taxAmount, data.currencyCode));
  }
  if (Math.abs(data.roundOff) > 0.001) {
    drawTotalRow('Round Off', fmtMoney(data.roundOff, data.currencyCode));
  }

  fillRect(rightX - 240, y - 4, 240, 24, 0.93);
  y += 4;
  drawTotalRow('GRAND TOTAL', fmtMoney(data.total, data.currencyCode), true, 11.5);
  y -= 2;

  drawTotalRow('Paid Amount', fmtMoney(data.paidAmount, data.currencyCode));
  if (data.balance > 0.009) {
    drawTotalRow('Balance Due', fmtMoney(data.balance, data.currencyCode), true, 10);
  }

  if (data.payments && data.payments.length > 0) {
    y -= 6;
    drawText('Payment Breakdown:', margin, y, { bold: true, size: 9, gray: 0.25 });
    y -= 13;
    for (const p of data.payments) {
      drawText(`- ${p.method}: ${fmtMoney(p.amount, data.currencyCode)}`, margin + 8, y, {
        size: 9,
        gray: 0.3,
      });
      y -= 12;
    }
  }

  // Footer
  y = Math.min(y - 24, 80);
  if (y < margin + 12) y = margin + 12;
  drawLine(y + 18, 0.5, 0.8);
  drawText(
    data.footerNote || 'Thank you for dining with us! Powered by Naume RMS and POS.',
    pageW / 2,
    y + 4,
    { size: 8.5, align: 'center', gray: 0.45 },
  );

  // Assemble PDF 1.4 objects
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const fontRegId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pageIds: number[] = [];
  const pagesPlaceholderId = addObj(''); // filled below

  for (const pageCmds of pages) {
    const stream = pageCmds.join('\n');
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesPlaceholderId} 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 ${fontRegId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[pagesPlaceholderId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesPlaceholderId} 0 R >>`);

  let out = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n`;
  out += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(out, 'latin1');
}
