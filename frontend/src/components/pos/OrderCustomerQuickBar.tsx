'use client';

import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Loader2, Phone, User, X } from 'lucide-react';
import api from '@/lib/api';
import { useCartStore } from '@/store/cart';
import { useAuthStore } from '@/store/auth';
import { normalizeOptionalPhone } from '@/lib/phone';
import type { Customer } from '@/lib/types';

export function OrderCustomerQuickTrigger({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      data-testid="pos-quick-customer-toggle"
      onClick={onOpen}
      title="Add customer phone & name"
      aria-label="Add customer phone and name"
      className="inline-flex h-5 shrink-0 items-center gap-1 rounded px-1 text-[11px] whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <Phone size={11} />
    </button>
  );
}

/**
 * Compact inline Customer Phone & Name bar shown inside the POS order-taking cart/modal
 * when the cashier taps "+ Phone" on the cart footer row.
 */
const DRAFT_PHONE_KEY = 'naume_draft_customer_phone';
const DRAFT_NAME_KEY = 'naume_draft_customer_name';
let inFlightAttach: Promise<Customer | null> | null = null;

export function readDraftCustomerPhone(): string {
  try {
    return typeof window !== 'undefined'
      ? window.sessionStorage.getItem(DRAFT_PHONE_KEY) || ''
      : '';
  } catch {
    return '';
  }
}

export function readDraftCustomerName(): string {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(DRAFT_NAME_KEY) || '' : '';
  } catch {
    return '';
  }
}

export function clearDraftCustomerPhone(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(DRAFT_PHONE_KEY);
      window.sessionStorage.removeItem(DRAFT_NAME_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function attachCustomerRecord(
  trimmedPhone: string,
  trimmedName: string,
  country: string,
): Promise<Customer | null> {
  if (!trimmedPhone && !trimmedName) return null;
  if (inFlightAttach) return inFlightAttach;
  inFlightAttach = (async () => {
    try {
      if (trimmedPhone) {
        const lookup = await api
          .get<{ found?: boolean; customer?: Customer | null }>('/crm/lookup', {
            params: { phone: trimmedPhone, country_code: country },
          })
          .catch(() => null);
        if (lookup?.data?.found && lookup.data.customer?.id) {
          useCartStore.getState().setCustomer(lookup.data.customer);
          clearDraftCustomerPhone();
          return lookup.data.customer;
        }
      }
      const norm = normalizeOptionalPhone(trimmedPhone, country);
      if (!norm.valid) return null;
      const { data } = await api.post<Customer>('/customers', {
        name: trimmedName || trimmedPhone || 'Guest',
        phone: norm.e164 ?? '',
        country_code: norm.countryCode ?? '',
      });
      const created = (data as unknown as { customer?: Customer }).customer || data;
      if (created?.id) {
        useCartStore.getState().setCustomer(created);
        clearDraftCustomerPhone();
        return created;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightAttach = null;
    }
  })();
  return inFlightAttach;
}

export async function ensureDraftCustomerAttached(): Promise<Customer | null> {
  const existing = useCartStore.getState().customer;
  if (existing?.id) return existing;
  if (inFlightAttach) return inFlightAttach;
  const draftPhone = readDraftCustomerPhone().trim();
  const draftName = readDraftCustomerName().trim();
  if (!draftPhone && !draftName) return null;
  const country = useAuthStore.getState().currentTenant?.country || 'IN';
  return attachCustomerRecord(draftPhone, draftName, country);
}

export function notifyMissingCustomer(customer: Pick<Customer, 'name' | 'phone'> | null): void {
  const hasDraftPhone = readDraftCustomerPhone().replace(/\D/g, '').length >= 7;
  const message =
    !customer && !hasDraftPhone
      ? 'Customer name & phone not added — add them to send WhatsApp E-Bill directly'
      : customer && !customer.phone?.trim() && !hasDraftPhone
        ? 'Customer phone not added — add a number to send WhatsApp E-Bill directly'
        : null;
  if (!message) return;
  toast.custom(
    (t) => (
      <div
        role="note"
        className={`flex max-w-sm items-center gap-2 rounded-lg border border-amber-500/40 bg-card px-3 py-2 text-xs font-medium text-foreground shadow-lg transition-opacity ${t.visible ? 'opacity-100' : 'opacity-0'}`}
      >
        <Phone size={14} className="shrink-0 text-amber-600 dark:text-amber-400" />
        <span className="flex-1">{message}</span>
        <button
          type="button"
          onClick={() => toast.dismiss(t.id)}
          aria-label="Dismiss notice"
          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X size={12} />
        </button>
      </div>
    ),
    { id: 'missing-customer-notice', duration: 4000 },
  );
}

export function withCustomerNotice(
  fn: () => void,
  customer: Pick<Customer, 'name' | 'phone'> | null,
  skip = false,
): () => void {
  return () => {
    if (skip) {
      fn();
      return;
    }
    const draftPhone = readDraftCustomerPhone().trim();
    const draftName = readDraftCustomerName().trim();
    if (!customer?.phone && (draftPhone || draftName || inFlightAttach)) {
      void ensureDraftCustomerAttached().then((attached) => {
        if (!attached) notifyMissingCustomer(useCartStore.getState().customer);
        fn();
      });
      return;
    }
    notifyMissingCustomer(customer);
    fn();
  };
}

export function OrderCustomerQuickBar({
  onClose,
  showAttached = false,
  open = false,
  onOpenChange,
}: {
  onClose?: () => void;
  showAttached?: boolean;
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
}) {
  const customer = useCartStore((s) => s.customer);
  const setCustomer = useCartStore((s) => s.setCustomer);
  const country = useAuthStore((s) => s.currentTenant?.country) || 'IN';

  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [matchedName, setMatchedName] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const closeBar = onClose ?? (onOpenChange && open ? () => onOpenChange(false) : undefined);

  useEffect(() => {
    if (customer) return;
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      api
        .get<{ found?: boolean; customer?: Customer | null }>('/crm/lookup', {
          params: { phone: phone.trim(), country_code: country },
        })
        .then(({ data }) => {
          if (data?.found && data.customer) {
            setMatchedName(data.customer.name || null);
            setName((prev) => prev || data.customer?.name || '');
          } else {
            setMatchedName(null);
          }
        })
        .catch(() => setMatchedName(null));
    }, 350);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [phone, country, customer]);

  const handleAttach = async () => {
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedName && !trimmedPhone) return;
    const norm = normalizeOptionalPhone(trimmedPhone, country);
    if (trimmedPhone && !norm.valid) {
      toast.error('Enter a valid phone number');
      return;
    }
    setSaving(true);
    try {
      const saved = await attachCustomerRecord(trimmedPhone, trimmedName, country);
      if (saved?.id) {
        setPhone('');
        setName('');
        setMatchedName(null);
        toast.success(`Customer attached: ${saved.name}`);
        closeBar?.();
      } else {
        toast.error('Could not save customer');
      }
    } finally {
      setSaving(false);
    }
  };

  if (customer) {
    if (!showAttached) return null;
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/8 px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2 text-emerald-800 dark:text-emerald-200">
          <User size={14} className="shrink-0" />
          <div className="min-w-0">
            <p className="truncate font-semibold">{customer.name}</p>
            {customer.phone && (
              <p className="truncate text-[11px] opacity-80" dir="ltr">
                {customer.phone}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCustomer(null)}
          aria-label="Remove customer"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  const handleFieldBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    const next = e.relatedTarget as Node | null;
    if (next && containerRef.current?.contains(next)) return;
    if (phone.replace(/\D/g, '').length >= 10 && !saving) void handleAttach();
  };

  return (
    <div ref={containerRef} data-testid="pos-customer-quick-bar" className="space-y-1">
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Phone
            size={12}
            className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="tel"
            value={phone}
            onChange={(e) => {
              const next = e.target.value;
              setPhone(next);
              const digits = next.replace(/\D/g, '');
              try {
                if (digits.length >= 7) window.sessionStorage.setItem(DRAFT_PHONE_KEY, next.trim());
                else window.sessionStorage.removeItem(DRAFT_PHONE_KEY);
              } catch {
                // ignore
              }
              if (digits.length < 7) setMatchedName(null);
            }}
            onBlur={handleFieldBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleAttach();
            }}
            dir="ltr"
            placeholder="Phone"
            className="h-8 [@media(max-height:620px)]:h-6 w-full rounded-md border border-border bg-muted/40 ps-6 pe-2 text-[13px] [@media(max-height:620px)]:text-xs text-foreground placeholder:text-muted-foreground focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand/30"
          />
        </div>
        <div className="relative flex-1 min-w-0">
          <User
            size={12}
            className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            value={name}
            onChange={(e) => {
              const next = e.target.value;
              setName(next);
              try {
                if (next.trim()) window.sessionStorage.setItem(DRAFT_NAME_KEY, next.trim());
                else window.sessionStorage.removeItem(DRAFT_NAME_KEY);
              } catch {
                // ignore
              }
            }}
            onBlur={handleFieldBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleAttach();
            }}
            placeholder="Customer name"
            className="h-8 [@media(max-height:620px)]:h-6 w-full rounded-md border border-border bg-muted/40 ps-6 pe-2 text-[13px] [@media(max-height:620px)]:text-xs text-foreground placeholder:text-muted-foreground focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand/30"
          />
        </div>
        <button
          type="button"
          disabled={saving || (!phone.trim() && !name.trim())}
          onClick={() => void handleAttach()}
          aria-label="Save customer"
          className="inline-flex h-8 [@media(max-height:620px)]:h-6 shrink-0 items-center justify-center rounded-md border border-border bg-card px-2.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
        </button>
        {closeBar && (
          <button
            type="button"
            onClick={closeBar}
            aria-label="Close customer fields"
            className="inline-flex h-8 shrink-0 items-center justify-center rounded-md px-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={13} />
          </button>
        )}
      </div>
      {matchedName && (
        <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
          Found: {matchedName} — tap ✓ to attach
        </p>
      )}
    </div>
  );
}
