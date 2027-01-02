'use client';

import { useEffect, useState } from 'react';
import { MapPin, Plus, Search, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface ZoneRow {
  id: string;
  zone_name: string;
  pincodes: string;
  min_km: number;
  max_km: number;
  delivery_fee: number;
  min_order: number;
  eta_mins: number;
}

export function DeliveryZonesCard() {
  const [expanded, setExpanded] = useState(false);
  const [rows, setRows] = useState<ZoneRow[]>([]);
  const [form, setForm] = useState({
    zone_name: '',
    pincodes: '',
    max_km: '5',
    delivery_fee: '30',
    min_order: '100',
    eta_mins: '30',
  });
  const [lookupPin, setLookupPin] = useState('');
  const [quoteMsg, setQuoteMsg] = useState<string | null>(null);

  const reload = async () => {
    try {
      const res = await api.get('/suite/ops-intel/delivery-zones');
      setRows(Array.isArray(res.data) ? res.data : []);
    } catch {
      // Optional card
    }
  };

  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    api
      .get('/suite/ops-intel/delivery-zones')
      .then((res) => {
        if (!cancelled) setRows(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [expanded]);

  if (!expanded) {
    return (
      <div className="rounded-xl border bg-card p-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="size-4 text-primary" />
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Delivery Zones & Zone-Based Charges
            </h3>
            <p className="text-xs text-muted-foreground">
              Configure distance/pincode delivery fees, minimum order, and ETA for your own riders.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
        >
          Manage Zones
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="size-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">
            Delivery Zones & Zone-Based Charges
          </h3>
        </div>
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="rounded border px-2 py-0.5"
        >
          Hide
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
        <input
          value={form.zone_name}
          onChange={(e) => setForm((f) => ({ ...f, zone_name: e.target.value }))}
          placeholder="Zone name"
          className="rounded border bg-background px-2 py-1"
        />
        <input
          value={form.pincodes}
          onChange={(e) => setForm((f) => ({ ...f, pincodes: e.target.value }))}
          placeholder="Pincodes (comma)"
          className="rounded border bg-background px-2 py-1"
        />
        <input
          type="number"
          value={form.max_km}
          onChange={(e) => setForm((f) => ({ ...f, max_km: e.target.value }))}
          placeholder="Max km"
          className="rounded border bg-background px-2 py-1"
        />
        <input
          type="number"
          value={form.delivery_fee}
          onChange={(e) => setForm((f) => ({ ...f, delivery_fee: e.target.value }))}
          placeholder="Fee"
          className="rounded border bg-background px-2 py-1"
        />
        <input
          type="number"
          value={form.min_order}
          onChange={(e) => setForm((f) => ({ ...f, min_order: e.target.value }))}
          placeholder="Min order"
          className="rounded border bg-background px-2 py-1"
        />
        <button
          type="button"
          onClick={async () => {
            if (!form.zone_name.trim()) return toast.error('Enter zone name');
            await api.post('/suite/ops-intel/delivery-zones', {
              zone_name: form.zone_name.trim(),
              pincodes: form.pincodes,
              max_km: Number(form.max_km || 5),
              delivery_fee: Number(form.delivery_fee || 0),
              min_order: Number(form.min_order || 0),
              eta_mins: Number(form.eta_mins || 30),
            });
            setForm((f) => ({ ...f, zone_name: '', pincodes: '' }));
            toast.success('Delivery zone added');
            void reload();
          }}
          className="inline-flex items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-primary-foreground"
        >
          <Plus className="size-3.5" /> Add
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={lookupPin}
          onChange={(e) => setLookupPin(e.target.value)}
          placeholder="Test pincode..."
          className="w-36 rounded border bg-background px-2 py-1"
        />
        <button
          type="button"
          onClick={async () => {
            const res = await api.get(
              `/suite/ops-intel/delivery-zones/quote?pincode=${encodeURIComponent(lookupPin)}`,
            );
            setQuoteMsg(
              res.data?.matched
                ? `${res.data.zone.zone_name}: fee ${res.data.zone.delivery_fee}, min ${res.data.zone.min_order}, ~${res.data.zone.eta_mins}m`
                : 'No matching zone found',
            );
          }}
          className="inline-flex items-center gap-1 rounded border px-2.5 py-1 hover:bg-muted"
        >
          <Search className="size-3" /> Check Fee
        </button>
        {quoteMsg && <span className="font-medium text-foreground">{quoteMsg}</span>}
      </div>
      {rows.length > 0 && (
        <div className="divide-y rounded border">
          {rows.map((z) => (
            <div key={z.id} className="flex flex-wrap justify-between gap-2 px-3 py-1.5">
              <span>
                <strong>{z.zone_name}</strong> ({z.max_km} km · {z.pincodes || 'any pincode'})
              </span>
              <span className="flex items-center gap-2">
                Fee <strong>{z.delivery_fee}</strong> · Min {z.min_order} · ~{z.eta_mins}m
                <button
                  type="button"
                  onClick={async () => {
                    await api.delete(`/suite/ops-intel/delivery-zones/${z.id}`);
                    void reload();
                  }}
                >
                  <Trash2 className="size-3.5 text-muted-foreground" />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
