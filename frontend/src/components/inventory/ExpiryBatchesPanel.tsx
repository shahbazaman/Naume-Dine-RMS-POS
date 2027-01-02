'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface BatchRow {
  id: string;
  supply_name: string;
  batch_code: string | null;
  quantity: number;
  unit: string;
  expiry_date: string;
  status: string;
  alert: 'expired' | 'expiring_soon' | 'ok' | 'closed';
}

export function ExpiryBatchesPanel() {
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [name, setName] = useState('');
  const [batchCode, setBatchCode] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit] = useState('pcs');
  const [expiryDate, setExpiryDate] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/suite/growth/batches');
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch {
      // Optional panel
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/suite/growth/batches')
      .then((res) => {
        if (!cancelled) setRows(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const add = async () => {
    if (!name.trim() || !expiryDate) {
      toast.error('Enter item name and expiry date');
      return;
    }
    try {
      await api.post('/suite/growth/batches', {
        supply_name: name.trim(),
        batch_code: batchCode.trim() || undefined,
        quantity: Number(quantity || 1),
        unit: unit.trim() || 'pcs',
        expiry_date: expiryDate,
      });
      setName('');
      setBatchCode('');
      setExpiryDate('');
      toast.success('Batch added');
      void load();
    } catch {
      toast.error('Failed to add batch');
    }
  };

  const setStatus = async (id: string, status: 'used' | 'discarded') => {
    try {
      await api.patch(`/suite/growth/batches/${id}`, { status });
      void load();
    } catch {
      toast.error('Update failed');
    }
  };

  const remove = async (id: string) => {
    try {
      await api.delete(`/suite/growth/batches/${id}`);
      void load();
    } catch {
      toast.error('Delete failed');
    }
  };

  const urgent = rows.filter((r) => r.alert === 'expired' || r.alert === 'expiring_soon').length;

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarClock className="size-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">
            Perishable Expiry & Batch Tracker
          </h3>
        </div>
        {urgent > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
            <AlertTriangle className="size-3.5" />
            {urgent} expiring / expired
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Item (e.g. Milk)"
          className="col-span-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <input
          value={batchCode}
          onChange={(e) => setBatchCode(e.target.value)}
          placeholder="Lot/Batch"
          className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <input
          type="number"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          placeholder="Qty"
          className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <input
          type="date"
          value={expiryDate}
          onChange={(e) => setExpiryDate(e.target.value)}
          className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <button
          type="button"
          onClick={add}
          className="inline-flex items-center justify-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
        >
          <Plus className="size-3.5" />
          Add
        </button>
      </div>
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-1.5 pr-2">Item</th>
                <th className="py-1.5 pr-2">Batch</th>
                <th className="py-1.5 pr-2">Qty</th>
                <th className="py-1.5 pr-2">Expiry</th>
                <th className="py-1.5 pr-2">Status</th>
                <th className="py-1.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 20).map((r) => (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="py-1.5 pr-2 font-medium">{r.supply_name}</td>
                  <td className="py-1.5 pr-2 text-muted-foreground">{r.batch_code || '—'}</td>
                  <td className="py-1.5 pr-2">
                    {r.quantity} {r.unit}
                  </td>
                  <td className="py-1.5 pr-2">{r.expiry_date}</td>
                  <td className="py-1.5 pr-2">
                    <span
                      className={
                        r.alert === 'expired'
                          ? 'text-destructive font-semibold'
                          : r.alert === 'expiring_soon'
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : 'text-muted-foreground'
                      }
                    >
                      {r.alert === 'expired'
                        ? 'Expired'
                        : r.alert === 'expiring_soon'
                          ? 'Expiring soon'
                          : r.status}
                    </span>
                  </td>
                  <td className="py-1.5 text-right space-x-1">
                    {r.status === 'active' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setStatus(r.id, 'used')}
                          className="rounded border px-1.5 py-0.5 hover:bg-muted"
                        >
                          Used
                        </button>
                        <button
                          type="button"
                          onClick={() => setStatus(r.id, 'discarded')}
                          className="rounded border px-1.5 py-0.5 hover:bg-muted"
                        >
                          Discard
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => remove(r.id)}
                      aria-label="Delete batch"
                      className="rounded p-0.5 hover:bg-muted align-middle"
                    >
                      <Trash2 className="size-3.5 text-muted-foreground" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
