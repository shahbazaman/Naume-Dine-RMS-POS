'use client';

import { useEffect, useState } from 'react';
import { FilePlus2, MessageCircle, PackageCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface LowStockRow {
  id: string;
  name: string;
  base_unit: string;
  stock_quantity: number;
  low_stock_threshold: number;
}

export function LowStockPoCard({ onPoCreated }: { onPoCreated?: () => void }) {
  const [rows, setRows] = useState<LowStockRow[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/suite/growth/low-stock')
      .then((res) => {
        if (!cancelled) setRows(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const draftPo = async () => {
    setBusy(true);
    try {
      const res = await api.post('/suite/growth/low-stock/draft-po', {});
      toast.success(`Draft PO ${res.data.po_number} created (${res.data.item_count} items)`);
      onPoCreated?.();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Could not draft PO');
    } finally {
      setBusy(false);
    }
  };

  const alertWhatsApp = async () => {
    setBusy(true);
    try {
      const res = await api.post('/suite/growth/low-stock/whatsapp-alert', {});
      if (res.data?.sent)
        toast.success(`Sent WhatsApp alert for ${res.data.count} low-stock item(s)`);
      else toast.success('No low-stock items right now');
    } catch {
      toast.error('Failed to send WhatsApp alert');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border bg-card p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PackageCheck className="size-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">
            Low-Stock Reorder Automation ({rows.length})
          </h3>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || rows.length === 0}
            onClick={draftPo}
            className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50"
          >
            <FilePlus2 className="size-3.5" />
            1-Click Draft PO
          </button>
          <button
            type="button"
            disabled={busy || rows.length === 0}
            onClick={alertWhatsApp}
            className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
          >
            <MessageCircle className="size-3.5" />
            Alert WhatsApp
          </button>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          All tracked supplies are above their reorder point.
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {rows.slice(0, 10).map((s) => (
            <span
              key={s.id}
              className="rounded-md bg-amber-500/10 px-2 py-0.5 text-amber-700 dark:text-amber-300"
            >
              {s.name}: {s.stock_quantity}/{s.low_stock_threshold} {s.base_unit}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
