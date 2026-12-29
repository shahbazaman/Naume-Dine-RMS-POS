'use client';

import { useEffect, useState } from 'react';
import { Download, Printer, Share2, CheckCircle2, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface EbillItem {
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
  details?: string;
}

interface EbillData {
  storeName: string;
  logoDataUrl: string | null;
  storeAddress?: string;
  storePhone?: string;
  taxId?: string;
  billNumber: string;
  orderNumber?: string;
  orderType?: string;
  tableName?: string;
  issuedAt: string;
  customerName?: string;
  paymentStatus: string;
  currencyCode: string;
  items: EbillItem[];
  subtotal: number;
  discountAmount: number;
  chargesTotal: number;
  taxAmount: number;
  taxRows?: Array<{ label: string; amount: number }>;
  roundOff: number;
  total: number;
  paidAmount: number;
  balance: number;
  payments?: Array<{ method: string; amount: number }>;
  footerNote?: string;
}

function money(val: number, code: string): string {
  const sym = code.toUpperCase() === 'INR' ? '₹' : `${code.toUpperCase()} `;
  return `${sym}${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function PublicEbillPage() {
  const [token, setToken] = useState('');
  const [bill, setBill] = useState<EbillData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = (new URLSearchParams(window.location.search).get('t') || '').trim();
    if (!t) {
      const timer = window.setTimeout(() => {
        setError('Missing invoice token.');
        setLoading(false);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    fetch(`/api/ebill/public/${encodeURIComponent(t)}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('This invoice link is invalid or has expired.');
        return (await res.json()) as EbillData;
      })
      .then((data) => {
        setToken(t);
        setBill(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Could not load invoice.');
        setLoading(false);
      });
  }, []);

  const downloadPdfUrl = token
    ? `/api/ebill/public/${encodeURIComponent(token)}/pdf?download=1`
    : '#';
  const viewPdfUrl = token ? `/api/ebill/public/${encodeURIComponent(token)}/pdf` : '#';

  const handleShare = async () => {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({
          title: bill ? `Invoice ${bill.billNumber} - ${bill.storeName}` : 'E-Bill Invoice',
          url,
        });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6 text-sm text-muted-foreground">
        Loading invoice...
      </div>
    );
  }

  if (error || !bill) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6 text-center">
        <div className="max-w-sm rounded-2xl border border-border bg-card p-6 shadow-sm">
          <h1 className="text-base font-semibold">Invoice Unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">{error || 'Link expired.'}</p>
        </div>
      </div>
    );
  }

  const isPaid = bill.paymentStatus.toLowerCase() === 'paid';

  return (
    <div className="min-h-screen bg-muted/30 px-3 py-6 text-foreground sm:px-6">
      <div className="mx-auto max-w-lg space-y-4">
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button asChild className="flex-1">
            <a href={downloadPdfUrl} download>
              <Download className="size-4" /> Download Invoice PDF
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href={viewPdfUrl} target="_blank" rel="noopener noreferrer">
              Open PDF
            </a>
          </Button>
          <Button variant="outline" size="icon" onClick={() => window.print()} aria-label="Print">
            <Printer className="size-4" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => void handleShare()}
            aria-label="Share"
          >
            <Share2 className="size-4" />
          </Button>
        </div>

        <article className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <header className="border-b border-border bg-muted/40 p-5 text-center">
            {bill.logoDataUrl && (
              <img
                src={bill.logoDataUrl}
                alt={bill.storeName}
                className="mx-auto mb-2.5 size-14 rounded-xl border border-border bg-background object-contain p-1"
              />
            )}
            <h1 className="text-xl font-bold">{bill.storeName}</h1>
            {bill.storeAddress && (
              <p className="mt-1 text-xs text-muted-foreground">{bill.storeAddress}</p>
            )}
            {(bill.storePhone || bill.taxId) && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {[
                  bill.storePhone && `Tel: ${bill.storePhone}`,
                  bill.taxId && `GSTIN: ${bill.taxId}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold">
              {isPaid ? (
                <CheckCircle2 className="size-3.5 text-emerald-600" />
              ) : (
                <Clock className="size-3.5 text-amber-600" />
              )}
              <span
                className={
                  isPaid
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-amber-700 dark:text-amber-300'
                }
              >
                {bill.paymentStatus.toUpperCase()}
              </span>
            </div>
          </header>

          <div className="space-y-4 p-5">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <p className="text-muted-foreground">Invoice No</p>
                <p className="font-semibold">{bill.billNumber}</p>
              </div>
              <div className="text-right">
                <p className="text-muted-foreground">Date</p>
                <p className="font-medium">{bill.issuedAt}</p>
              </div>
              {(bill.orderType || bill.tableName) && (
                <div>
                  <p className="text-muted-foreground">Service</p>
                  <p className="capitalize font-medium">
                    {[bill.orderType, bill.tableName && `Table ${bill.tableName}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              )}
              {bill.customerName && (
                <div className="text-right">
                  <p className="text-muted-foreground">Customer</p>
                  <p className="font-medium">{bill.customerName}</p>
                </div>
              )}
            </div>

            <div className="border-t border-border pt-3">
              <div className="grid grid-cols-12 pb-2 text-[11px] font-semibold uppercase text-muted-foreground">
                <span className="col-span-6">Item</span>
                <span className="col-span-2 text-right">Qty</span>
                <span className="col-span-4 text-right">Amount</span>
              </div>
              <div className="divide-y divide-border/60">
                {bill.items.map((item, idx) => (
                  <div
                    key={`${item.name}-${idx}`}
                    className="grid grid-cols-12 items-start py-2 text-sm"
                  >
                    <div className="col-span-6 pr-2">
                      <p className="font-medium leading-snug">{item.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        @ {money(item.unitPrice, bill.currencyCode)}
                      </p>
                    </div>
                    <span className="col-span-2 text-right tabular-nums">{item.quantity}</span>
                    <span className="col-span-4 text-right font-semibold tabular-nums">
                      {money(item.total, bill.currencyCode)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 border-t border-border pt-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="tabular-nums">{money(bill.subtotal, bill.currencyCode)}</span>
              </div>
              {bill.discountAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Discount</span>
                  <span className="tabular-nums">
                    -{money(bill.discountAmount, bill.currencyCode)}
                  </span>
                </div>
              )}
              {bill.chargesTotal > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Charges</span>
                  <span className="tabular-nums">
                    {money(bill.chargesTotal, bill.currencyCode)}
                  </span>
                </div>
              )}
              {bill.taxRows && bill.taxRows.length > 0 ? (
                bill.taxRows.map((tr) => (
                  <div key={tr.label} className="flex justify-between">
                    <span className="text-muted-foreground">{tr.label}</span>
                    <span className="tabular-nums">{money(tr.amount, bill.currencyCode)}</span>
                  </div>
                ))
              ) : bill.taxAmount > 0 ? (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Tax / GST</span>
                  <span className="tabular-nums">{money(bill.taxAmount, bill.currencyCode)}</span>
                </div>
              ) : null}
              {Math.abs(bill.roundOff) > 0.001 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Round Off</span>
                  <span className="tabular-nums">{money(bill.roundOff, bill.currencyCode)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-border pt-2 text-base font-bold">
                <span>Grand Total</span>
                <span className="tabular-nums">{money(bill.total, bill.currencyCode)}</span>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Paid</span>
                <span className="tabular-nums">{money(bill.paidAmount, bill.currencyCode)}</span>
              </div>
              {bill.balance > 0.009 && (
                <div className="flex justify-between text-xs font-semibold text-destructive">
                  <span>Balance Due</span>
                  <span className="tabular-nums">{money(bill.balance, bill.currencyCode)}</span>
                </div>
              )}
            </div>

            {bill.payments && bill.payments.length > 0 && (
              <div className="rounded-lg bg-muted/40 p-3 text-xs">
                <p className="font-semibold">Payment Details</p>
                {bill.payments.map((p, idx) => (
                  <div
                    key={`${p.method}-${idx}`}
                    className="mt-1 flex justify-between text-muted-foreground"
                  >
                    <span>{p.method}</span>
                    <span className="tabular-nums">{money(p.amount, bill.currencyCode)}</span>
                  </div>
                ))}
              </div>
            )}

            <p className="pt-2 text-center text-xs text-muted-foreground">
              {bill.footerNote || 'Thank you for dining with us! Powered by Naume RMS and POS.'}
            </p>
          </div>
        </article>
      </div>
    </div>
  );
}
