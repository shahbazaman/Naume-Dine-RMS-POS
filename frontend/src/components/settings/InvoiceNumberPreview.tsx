'use client';

import { Ltr } from '@/components/layout/Ltr';
import { formatInvoicePreviewSegment } from '@shared/order-numbering';

/** Renders the live invoice number preview with India GST Rule 46 16-character validation. */
export function InvoiceNumberPreview({
  label,
  prefix,
  includePeriod,
  resetPeriod,
  fyStartMonth,
  fyStartDay,
  timezone,
  countryCode,
}: {
  label: string;
  prefix: string;
  includePeriod: boolean;
  resetPeriod: 'daily' | 'monthly' | 'financial_year' | 'never';
  fyStartMonth: number;
  fyStartDay: number;
  timezone?: string;
  countryCode?: string;
}) {
  const preview = [
    prefix,
    includePeriod || resetPeriod !== 'never'
      ? formatInvoicePreviewSegment(resetPeriod, fyStartMonth, fyStartDay, timezone, countryCode)
      : '',
    '0001',
  ]
    .filter(Boolean)
    .join('-');
  const isIndia = countryCode === 'IN';
  const exceedsRule46 = isIndia && preview.length > 16;

  return (
    <div>
      <label className="block text-sm text-muted-foreground mb-1">{label}</label>
      <p className="font-mono font-medium text-foreground px-3 py-2 bg-muted rounded-lg border border-border">
        <Ltr>{preview}</Ltr>
      </p>
      {isIndia && (
        <p
          className={`mt-1 text-xs ${
            exceedsRule46
              ? 'text-amber-600 dark:text-amber-400 font-medium'
              : 'text-emerald-600 dark:text-emerald-400'
          }`}
        >
          {preview.length} / 16 chars
          {exceedsRule46
            ? ' — exceeds India GST Rule 46 limit (switch Reset series to Financial year)'
            : ' — India GST Rule 46 compliant'}
        </p>
      )}
    </div>
  );
}
