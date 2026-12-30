'use client';

import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FileDown, LoaderCircle, Send } from 'lucide-react';
import { useTranslations } from 'use-intl';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { readDraftCustomerPhone } from '@/components/pos/OrderCustomerQuickBar';

interface EbillWhatsAppActionsProps {
  billId: number;
  billNumber?: string | null;
  customerPhone?: string | null;
  customerCountryCode?: string | null;
  customerId?: string | number | null;
  pointsEarned?: number;
}

function combinePhone(phone?: string | null, countryCode?: string | null): string {
  const p = String(phone || '').trim();
  if (!p) return '';
  if (p.startsWith('+')) return p;
  const cc = String(countryCode || '').trim();
  return cc ? `${cc}${p}` : p;
}

export function EbillWhatsAppActions({
  billId,
  billNumber,
  customerPhone,
  customerCountryCode,
  customerId,
  pointsEarned,
}: EbillWhatsAppActionsProps) {
  const tCommon = useTranslations('common');
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [manualPhone, setManualPhone] = useState(() => readDraftCustomerPhone());
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const attachedPhone = combinePhone(customerPhone, customerCountryCode);

  const handleShareWhatsApp = async () => {
    if (sending) return;
    const targetPhone = (attachedPhone || manualPhone || readDraftCustomerPhone()).trim();
    if (!targetPhone.replace(/\D/g, '')) {
      toast.error('Enter customer WhatsApp phone number to open their chat directly');
      phoneInputRef.current?.focus();
      return;
    }
    // Open synchronously inside the click gesture so mobile browsers allow redirecting to wa.me.
    const popup = typeof window !== 'undefined' ? window.open('', '_blank') : null;
    if (popup) popup.opener = null;
    setSending(true);
    try {
      const { data } = await api.post<{
        ok: boolean;
        mode?: string;
        fallbackUrl?: string;
        viewUrl?: string;
        downloadUrl?: string;
      }>(`/ebill/${billId}/whatsapp-pdf`, {
        phone_e164: targetPhone,
        baseUrl: window.location.origin,
        ...(customerId != null ? { customerId } : {}),
        ...(pointsEarned !== undefined ? { pointsEarned } : {}),
      });

      if (data.ok && data.mode === 'sent_pdf') {
        if (popup && !popup.closed && typeof popup.close === 'function') popup.close();
        toast.success('E-Bill receipt sent via WhatsApp!');
        return;
      }

      if (data.fallbackUrl) {
        if (popup) {
          popup.location.href = data.fallbackUrl;
        } else {
          window.open(data.fallbackUrl, '_blank', 'noopener,noreferrer');
        }
        if (data.viewUrl) {
          void navigator.clipboard?.writeText(data.viewUrl).catch(() => {});
        }
        toast.success('Opened WhatsApp with receipt & E-Bill link');
      } else {
        if (popup && !popup.closed && typeof popup.close === 'function') popup.close();
        toast.error('Could not prepare WhatsApp receipt link');
      }
    } catch {
      if (popup && !popup.closed && typeof popup.close === 'function') popup.close();
      toast.error('Could not send E-Bill receipt via WhatsApp');
    } finally {
      setSending(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const res = await api.get(`/ebill/${billId}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice-${String(billNumber || billId).replace(/[^a-zA-Z0-9_-]+/g, '-')}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Could not download Invoice PDF');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-2">
      {!attachedPhone && (
        <input
          ref={phoneInputRef}
          type="tel"
          dir="ltr"
          value={manualPhone}
          onChange={(e) => setManualPhone(e.target.value)}
          placeholder="Customer WhatsApp phone (e.g. 9876543210)"
          className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-emerald-500 focus:outline-none"
        />
      )}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={sending}
          onClick={() => void handleShareWhatsApp()}
          className="min-h-11 flex-1 rounded-xl border-emerald-500/35 bg-emerald-500/8 text-sm font-semibold text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
        >
          {sending ? (
            <LoaderCircle size={16} className="me-2 animate-spin" />
          ) : (
            <Send size={16} className="me-2" />
          )}
          {tCommon('shareViaWhatsApp')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={downloading}
          onClick={() => void handleDownloadPdf()}
          aria-label="Download PDF"
          title="Download PDF"
          className="min-h-11 shrink-0 rounded-xl px-3.5 text-xs font-semibold"
        >
          {downloading ? (
            <LoaderCircle size={15} className="me-1.5 animate-spin" />
          ) : (
            <FileDown size={15} className="me-1.5" />
          )}
          PDF
        </Button>
      </div>
    </div>
  );
}
