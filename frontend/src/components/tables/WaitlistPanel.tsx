'use client';

import { useCallback, useEffect, useState } from 'react';
import { Clock, MessageCircle, Plus, Trash2, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface WaitlistRow {
  id: string;
  guest_name: string;
  guest_phone: string | null;
  pax: number;
  quoted_wait_mins: number;
  status: 'waiting' | 'notified' | 'seated' | 'cancelled';
  created_at: string;
}

export function WaitlistPanel() {
  const [rows, setRows] = useState<WaitlistRow[]>([]);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [pax, setPax] = useState('2');
  const [waitMins, setWaitMins] = useState('15');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/suite/growth/waitlist');
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch {
      // Optional panel
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/suite/growth/waitlist')
      .then((res) => {
        if (!cancelled) setRows(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const add = async () => {
    if (!guestName.trim()) {
      toast.error('Enter guest name');
      return;
    }
    try {
      await api.post('/suite/growth/waitlist', {
        guest_name: guestName.trim(),
        guest_phone: guestPhone.trim() || undefined,
        pax: Number(pax || 2),
        quoted_wait_mins: Number(waitMins || 15),
      });
      setGuestName('');
      setGuestPhone('');
      toast.success('Added to waitlist');
      void load();
    } catch {
      toast.error('Could not add guest');
    }
  };

  const setStatus = async (id: string, status: WaitlistRow['status']) => {
    try {
      await api.patch(`/suite/growth/waitlist/${id}`, { status });
      void load();
    } catch {
      toast.error('Status update failed');
    }
  };

  const notify = async (id: string) => {
    try {
      await api.post(`/suite/growth/waitlist/${id}/notify`, {});
      toast.success('WhatsApp table-ready ping sent');
      void load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Could not send WhatsApp alert');
    }
  };

  const remove = async (id: string) => {
    try {
      await api.delete(`/suite/growth/waitlist/${id}`);
      void load();
    } catch {
      toast.error('Delete failed');
    }
  };

  const activeCount = rows.filter((r) => r.status === 'waiting' || r.status === 'notified').length;

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="size-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">
            Walk-In Waitlist Queue ({activeCount} waiting)
          </h3>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
        <input
          value={guestName}
          onChange={(e) => setGuestName(e.target.value)}
          placeholder="Guest name"
          className="col-span-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <input
          value={guestPhone}
          onChange={(e) => setGuestPhone(e.target.value)}
          placeholder="Phone (WhatsApp)"
          className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <input
          type="number"
          min={1}
          value={pax}
          onChange={(e) => setPax(e.target.value)}
          placeholder="Pax"
          className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <input
          type="number"
          min={1}
          value={waitMins}
          onChange={(e) => setWaitMins(e.target.value)}
          placeholder="Wait min"
          className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
        />
        <button
          type="button"
          onClick={add}
          className="inline-flex items-center justify-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
        >
          <Plus className="size-3.5" />
          Queue
        </button>
      </div>
      {rows.length > 0 && (
        <div className="space-y-1.5">
          {rows.slice(0, 15).map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
            >
              <div>
                <span className="font-semibold text-foreground">{r.guest_name}</span>{' '}
                <span className="text-muted-foreground">
                  · {r.pax} pax · <Clock className="inline size-3" /> {r.quoted_wait_mins}m
                  {r.guest_phone ? ` · ${r.guest_phone}` : ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-muted px-1.5 py-0.5 uppercase text-[10px]">
                  {r.status}
                </span>
                {(r.status === 'waiting' || r.status === 'notified') && (
                  <>
                    {r.guest_phone && (
                      <button
                        type="button"
                        onClick={() => notify(r.id)}
                        className="inline-flex items-center gap-1 rounded border px-2 py-0.5 hover:bg-muted"
                      >
                        <MessageCircle className="size-3" />
                        Ready
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setStatus(r.id, 'seated')}
                      className="rounded bg-primary px-2 py-0.5 text-primary-foreground"
                    >
                      Seat
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatus(r.id, 'cancelled')}
                      className="rounded border px-2 py-0.5 hover:bg-muted"
                    >
                      Cancel
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => remove(r.id)}
                  aria-label="Remove waitlist entry"
                  className="p-0.5 hover:bg-muted rounded"
                >
                  <Trash2 className="size-3.5 text-muted-foreground" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
