import type { CartItem, Customer } from '@/lib/types';
import { cartLineUnitPrice } from '@/lib/cart-price';

export function printDraftCart(opts: {
  storeName: string;
  orderType: string;
  tableId: string | null;
  customer: Partial<Customer> | null;
  items: CartItem[];
  subtotal: number;
  chargesTotal: number;
  total: number;
  referenceCode?: string | null;
  currencySymbol?: string;
}): boolean {
  const win = window.open('', '_blank', 'width=360,height=600');
  if (!win) return false;
  const sym = opts.currencySymbol || '₹';
  const esc = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const rows = opts.items
    .map((item) => {
      const unit = cartLineUnitPrice(item, opts.orderType === 'online');
      const lineTotal = unit * item.quantity;
      return `<tr><td>${esc(item.quantity)}× ${esc(item.product?.name || 'Item')}${item.special_instructions ? `<div style="font-size:10px;color:dimgray">${esc(item.special_instructions)}</div>` : ''}</td><td style="text-align:right;white-space:nowrap">${esc(sym)}${lineTotal.toFixed(2)}</td></tr>`;
    })
    .join('');
  win.document.write(`<!doctype html><html><head><title>Draft Bill</title><style>
    body{font-family:monospace;font-size:12px;width:280px;margin:0 auto;padding:12px;color:black}
    h2{text-align:center;margin:0 0 4px;font-size:15px}
    .meta{text-align:center;font-size:11px;margin-bottom:8px;border-bottom:1px dashed black;padding-bottom:6px}
    table{width:100%;border-collapse:collapse}
    td{padding:3px 0;vertical-align:top}
    .tot{border-top:1px dashed black;margin-top:6px;padding-top:6px;font-weight:bold;font-size:14px;display:flex;justify-content:space-between}
    .stamp{text-align:center;margin-top:10px;padding:4px;border:1px solid black;font-weight:bold;font-size:11px}
    @media print{@page{margin:4mm}}
  </style></head><body>
    <h2>${esc(opts.storeName || 'Chaaya Co')}</h2>
    <div class="meta">DRAFT BILL${opts.referenceCode ? ` · ${esc(opts.referenceCode)}` : ''}<br/>
    ${esc(new Date().toLocaleString())}<br/>
    ${esc(opts.orderType.replace('_', ' ').toUpperCase())}${opts.tableId ? ` · ${esc(opts.tableId)}` : ''}${opts.customer?.name || opts.customer?.phone ? `<br/>${esc(opts.customer.name || '')} ${esc(opts.customer.phone || '')}` : ''}</div>
    <table>${rows}</table>
    ${opts.chargesTotal > 0 ? `<div style="display:flex;justify-content:space-between;font-size:11px;margin-top:4px"><span>Charges</span><span>${esc(sym)}${opts.chargesTotal.toFixed(2)}</span></div>` : ''}
    <div class="tot"><span>TOTAL</span><span>${esc(sym)}${opts.total.toFixed(2)}</span></div>
    <div class="stamp">DRAFT — NOT PAID</div>
  </body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => {
    try {
      win.print();
    } catch {
      // ignore print cancel
    }
  }, 150);
  return true;
}
