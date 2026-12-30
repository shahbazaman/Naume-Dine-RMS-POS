'use client';

import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FileDown, FileText, LoaderCircle } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { readDraftCustomerPhone } from '@/components/pos/OrderCustomerQuickBar';

interface EbillWhatsAppActionsProps {
  billId: number;
  billNumber?: string | null;
  customerPhone?: string | null;
}

export function EbillWhatsAppActions({
  billId,
  billNumber,
  customerPhone,
}: EbillWhatsAppActionsProps) {
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [manualPhone, setManualPhone] = useState(() => readDraftCustomerPhone());
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  const handleSendPdf = async () => {
    if (sending) return;
    const targetPhone = (manualPhone || customerPhone || readDraftCustomerPhone()).trim();
    if (!targetPhone.replace(/\D/g, '')) {
      toast.error('Enter customer WhatsApp phone number to open their chat directly');
      phoneInputRef.current?.focus();
      return;
    }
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
      });

      if (data.ok && data.mode === 'sent_pdf') {
        toast.success('E-Bill PDF & link sent via WhatsApp!');
        return;
      }

      if (data.fallbackUrl) {
        if (data.viewUrl) {
          try {
            await navigator.clipboard.writeText(data.viewUrl);
          } catch {
            // ignore clipboard failure
          }
        }
        window.open(data.fallbackUrl, '_blank', 'noopener,noreferrer');
        toast.success('Opened WhatsApp with E-Bill PDF & download link');
      } else {
        toast.error('Could not prepare WhatsApp E-Bill link');
      }
    } catch {
      toast.error('Could not send E-Bill PDF via WhatsApp');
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
    <div className="space-y-1.5">
      {!customerPhone && (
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
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={sending}
          onClick={() => void handleSendPdf()}
          className="min-h-11 w-full rounded-xl border-emerald-500/35 bg-emerald-500/8 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
        >
          {sending ? (
            <LoaderCircle size={15} className="me-1.5 animate-spin" />
          ) : (
            <FileText size={15} className="me-1.5" />
          )}
          WhatsApp PDF + Link
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={downloading}
          onClick={() => void handleDownloadPdf()}
          className="min-h-11 w-full rounded-xl text-xs font-semibold"
        >
          {downloading ? (
            <LoaderCircle size={15} className="me-1.5 animate-spin" />
          ) : (
            <FileDown size={15} className="me-1.5" />
          )}
          Download PDF
        </Button>
      </div>
    </div>
  );
}
