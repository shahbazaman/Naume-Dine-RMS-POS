'use client';

import { Ltr } from '@/components/layout/Ltr';
import {
  formatCustomNumberPattern,
  INVOICE_PATTERN_PRESETS,
  NUMBER_PATTERN_PRESETS,
  validateNumberPattern,
  type NumberPatternPreset,
} from '@shared/order-numbering';

export function OrderNumberPatternBlock({
  value,
  isAdmin,
  onChange,
}: {
  value: string;
  isAdmin: boolean;
  onChange: (val: string) => void;
}) {
  return (
    <div className="mt-4">
      <NumberPatternInput
        label="Custom Order Number Pattern (optional)"
        value={value}
        placeholder="{PREFIX}-{YYYY}{MM}{DD}-{SEQ:4} (leave blank for default)"
        presets={NUMBER_PATTERN_PRESETS}
        isAdmin={isAdmin}
        showTokens
        onChange={onChange}
      />
    </div>
  );
}

export function InvoiceNumberPatternBlock({
  value,
  isAdmin,
  onChange,
}: {
  value: string;
  isAdmin: boolean;
  onChange: (val: string) => void;
}) {
  return (
    <div className="md:col-span-2">
      <NumberPatternInput
        label="Custom Invoice Number Pattern (optional)"
        value={value}
        placeholder="{PREFIX}-{FY}-{SEQ:4} (leave blank for default)"
        presets={INVOICE_PATTERN_PRESETS}
        isAdmin={isAdmin}
        onChange={onChange}
      />
    </div>
  );
}

interface OrderPreviewProps {
  label: string;
  prefix: string;
  pattern: string;
  includeDate: boolean;
  resetDaily: boolean;
  sampleOrderDate: string;
  timezone?: string;
  fyStartMonth: number;
  fyStartDay: number;
  countryCode?: string;
}

export interface OrderPatternProps {
  prefix: string;
  orderPattern: string;
  invoicePattern: string;
  includeDate: boolean;
  resetDaily: boolean;
  sampleOrderDate: string;
  timezone?: string;
  fyStartMonth: number;
  fyStartDay: number;
  countryCode?: string;
  isAdmin: boolean;
  label: string;
  onOrderPattern: (value: string) => void;
  onInvoicePattern: (value: string) => void;
}

export function OrderNumberPreview(p: OrderPreviewProps) {
  const err = p.pattern.trim() ? validateNumberPattern(p.pattern) : null;
  const text =
    p.pattern.trim() && !err
      ? formatCustomNumberPattern(p.pattern, {
          prefix: p.prefix || 'ORD',
          seq: 1,
          timezone: p.timezone,
          fyStartMonth: p.fyStartMonth,
          fyStartDay: p.fyStartDay,
          countryCode: p.countryCode,
        })
      : [p.prefix, p.includeDate || p.resetDaily ? p.sampleOrderDate : '', '0001']
          .filter(Boolean)
          .join('-');
  return (
    <div>
      <label className="block text-sm text-muted-foreground mb-1">{p.label}</label>
      <p className="font-mono font-medium text-foreground px-3 py-2 bg-muted rounded-lg border border-border">
        <Ltr>{text}</Ltr>
      </p>
      {err && <p className="mt-1 text-xs text-destructive">{err}</p>}
    </div>
  );
}

interface NumberPatternInputProps {
  label: string;
  value: string;
  placeholder: string;
  presets: readonly NumberPatternPreset[];
  isAdmin: boolean;
  showTokens?: boolean;
  onChange: (value: string) => void;
}

export function NumberPatternInput({
  label,
  value,
  placeholder,
  presets,
  isAdmin,
  showTokens,
  onChange,
}: NumberPatternInputProps) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
      <label className="block text-xs font-medium text-foreground">{label}</label>
      <input
        type="text"
        value={value}
        disabled={!isAdmin}
        maxLength={64}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-1.5 font-mono text-xs border border-border rounded-lg outline-none focus:ring-2 focus:ring-brand bg-background disabled:opacity-60"
      />
      {isAdmin && (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChange(preset.pattern)}
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors ${
                value === preset.pattern
                  ? 'border-brand bg-brand/10 text-brand'
                  : 'border-border bg-card text-muted-foreground hover:border-brand/50'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}
      {showTokens && (
        <p className="text-[11px] text-muted-foreground">
          Tokens: <code>{'{PREFIX}'}</code> <code>{'{YYYY}'}</code> <code>{'{YY}'}</code>{' '}
          <code>{'{MM}'}</code> <code>{'{MON}'}</code> <code>{'{DD}'}</code> <code>{'{DAY}'}</code>{' '}
          <code>{'{HH}'}</code> <code>{'{hh}'}</code> <code>{'{mm}'}</code> <code>{'{AMPM}'}</code>{' '}
          <code>{'{FY}'}</code> <code>{'{SEQ:3}'}</code> <code>{'{SEQ:4}'}</code>
        </p>
      )}
    </div>
  );
}
