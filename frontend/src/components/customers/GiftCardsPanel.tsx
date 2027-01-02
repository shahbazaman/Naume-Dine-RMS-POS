'use client';

import { useCallback, useEffect, useState } from 'react';
import { Gift, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface GiftCardRow {
  id: string;
  code: string;
  recipient_name: string | null;
  recipient_phone: string | null;
  initial_balance: number;
  balance: number;
  status: string;
}

export function GiftCardsPanel() {
  const [rows, setRows] = useState<GiftCardRow[]>([]);
  const [amount, setAmount] = useState('500');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/suite/growth/gift-cards');
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch {
      // Optional panel
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/suite/growth/gift-cards')
      .then((res) => {
        if (!cancelled) setRows(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const issue = async () => {
    const val = Number(amount || 0);
    if (val <= 0) {
      toast.error('Enter a valid amount');
      return;
    }
    try {
      const res = await api.post('/suite/growth/gift-cards', {
        initial_balance: val,
        recipient_name: name.trim() || undefined,
        recipient_phone: phone.trim() || undefined,
      });
      setName('');
      setPhone('');
      toast.success(`Issued gift card ${res.data.code}`);
      void load();
    } catch {
      toast.error('Could not issue gift card');
    }
  };

  const adjust = async (id: string, kind: 'topup' | 'redeem' | 'disable') => {
    if (kind === 'disable') {
      await api.post(`/suite/growth/gift-cards/${id}/adjust`, { kind: 'disable' });
      void load();
      return;
    }
    const raw = window.prompt(kind === 'topup' ? 'Top-up amount:' : 'Redeem amount:');
    const val = Number(raw || 0);
    if (!Number.isFinite(val) || val <= 0) return;
    try {
      await api.post(`/suite/growth/gift-cards/${id}/adjust`, { kind, amount: val });
      toast.success(kind === 'topup' ? 'Balance topped up' : 'Balance redeemed');
      void load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Adjustment failed');
    }
  };

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Gift className="size-4 text-primary" />
        <h3 className="text-sm font-semibold text-foreground">Digital Gift Cards & Store Credit</h3>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Recipient name"
          className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Phone (optional)"
          className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <input
          type="number"
          min={1}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Amount"
          className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <button
          type="button"
          onClick={issue}
          className="inline-flex items-center justify-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
        >
          <Plus className="size-3.5" />
          Issue Card
        </button>
      </div>
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-1.5 pr-2">Code</th>
                <th className="py-1.5 pr-2">Recipient</th>
                <th className="py-1.5 pr-2">Balance</th>
                <th className="py-1.5 pr-2">Status</th>
                <th className="py-1.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 20).map((r) => (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="py-1.5 pr-2 font-mono font-semibold">{r.code}</td>
                  <td className="py-1.5 pr-2">{r.recipient_name || r.recipient_phone || '—'}</td>
                  <td className="py-1.5 pr-2 font-semibold">{r.balance.toFixed(2)}</td>
                  <td className="py-1.5 pr-2 text-muted-foreground">{r.status}</td>
                  <td className="py-1.5 text-right space-x-1">
                    {r.status === 'active' && (
                      <>
                        <button
                          type="button"
                          onClick={() => adjust(r.id, 'topup')}
                          className="rounded border px-1.5 py-0.5 hover:bg-muted"
                        >
                          + Top-up
                        </button>
                        <button
                          type="button"
                          onClick={() => adjust(r.id, 'redeem')}
                          className="rounded border px-1.5 py-0.5 hover:bg-muted"
                        >
                          Redeem
                        </button>
                        <button
                          type="button"
                          onClick={() => adjust(r.id, 'disable')}
                          className="rounded border px-1.5 py-0.5 text-destructive hover:bg-muted"
                        >
                          Disable
                        </button>
                      </>
                    )}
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
