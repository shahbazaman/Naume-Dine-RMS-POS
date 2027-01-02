'use client';

import { useState } from 'react';
import { Barcode, Clock, Printer, Tags, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

type ToolTab = 'channel' | 'schedule' | 'barcode';

interface SimpleItem {
  id: string;
  name: string;
  price?: number;
}

interface ChannelOverride {
  id: string;
  product_id: string;
  channel: string;
  price: number;
}

interface ScheduleRow {
  category_id: string;
  category_name: string;
  start_time: string;
  end_time: string;
  enabled: number;
}

// Simple deterministic Code-39-style bar pattern rendered as crisp vector SVG bars (no extra dependency).
function buildBarPattern(value: string): boolean[] {
  const clean = (value || 'ITEM').toUpperCase();
  const bars: boolean[] = [true, false, true, false];
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    for (let bit = 6; bit >= 0; bit -= 1) {
      bars.push(((code >> bit) & 1) === 1);
    }
    bars.push(false);
  }
  bars.push(true, false, true);
  return bars;
}

export function CatalogToolsPanel() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ToolTab>('channel');
  const [products, setProducts] = useState<SimpleItem[]>([]);
  const [channels, setChannels] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<ChannelOverride[]>([]);
  const [categories, setCategories] = useState<SimpleItem[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [cpProd, setCpProd] = useState('');
  const [cpChan, setCpChan] = useState('zomato');
  const [cpPrice, setCpPrice] = useState('');
  const [scCat, setScCat] = useState('');
  const [scStart, setScStart] = useState('07:00');
  const [scEnd, setScEnd] = useState('11:30');
  const [lblName, setLblName] = useState('Signature Tea Pack');
  const [lblCode, setLblCode] = useState('CHA-1001');
  const [lblPrice, setLblPrice] = useState('180');
  const [lblCount, setLblCount] = useState('6');

  const loadTab = async (next: ToolTab) => {
    setTab(next);
    try {
      if (next === 'channel') {
        const res = await api.get('/suite/ops-intel/channel-prices');
        setChannels(res.data?.channels || []);
        setProducts(res.data?.products || []);
        setOverrides(res.data?.overrides || []);
      } else if (next === 'schedule') {
        const res = await api.get('/suite/ops-intel/menu-schedules');
        setCategories(res.data?.categories || []);
        setSchedules(res.data?.schedules || []);
      }
    } catch {
      toast.error('Failed to load catalog tool');
    }
  };

  if (!open) {
    return (
      <div className="rounded-xl border bg-card p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <Barcode className="size-4 text-primary" />
          <span>
            <strong>Catalog Extras:</strong> Channel-Specific Pricing, Time-of-Day Menu Schedule &
            Barcode Label Sticker Designer
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            void loadTab('channel');
          }}
          className="rounded-md bg-primary px-3 py-1 font-medium text-primary-foreground"
        >
          Open Tools
        </button>
      </div>
    );
  }

  const bars = buildBarPattern(lblCode);
  const labelQty = Math.max(1, Math.min(24, Math.round(Number(lblCount || 6))));
  const productName = (id: string) => products.find((p) => p.id === id)?.name || id;

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => void loadTab('channel')}
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 ${tab === 'channel' ? 'bg-primary text-primary-foreground border-primary' : ''}`}
          >
            <Tags className="size-3.5" /> Channel Pricing
          </button>
          <button
            type="button"
            onClick={() => void loadTab('schedule')}
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 ${tab === 'schedule' ? 'bg-primary text-primary-foreground border-primary' : ''}`}
          >
            <Clock className="size-3.5" /> Menu Schedule
          </button>
          <button
            type="button"
            onClick={() => setTab('barcode')}
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 ${tab === 'barcode' ? 'bg-primary text-primary-foreground border-primary' : ''}`}
          >
            <Barcode className="size-3.5" /> Barcode Labels
          </button>
        </div>
        <button type="button" onClick={() => setOpen(false)} className="rounded border px-2 py-0.5">
          Hide
        </button>
      </div>

      {tab === 'channel' && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <select
              value={cpProd}
              onChange={(e) => setCpProd(e.target.value)}
              className="rounded border bg-background px-2 py-1"
            >
              <option value="">Select product...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.price})
                </option>
              ))}
            </select>
            <select
              value={cpChan}
              onChange={(e) => setCpChan(e.target.value)}
              className="rounded border bg-background px-2 py-1"
            >
              {(channels.length
                ? channels
                : ['dine_in', 'takeaway', 'delivery', 'zomato', 'swiggy']
              ).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="number"
              placeholder="Channel price"
              value={cpPrice}
              onChange={(e) => setCpPrice(e.target.value)}
              className="w-28 rounded border bg-background px-2 py-1"
            />
            <button
              type="button"
              onClick={async () => {
                if (!cpProd || !cpPrice) return;
                await api.put('/suite/ops-intel/channel-prices', {
                  product_id: cpProd,
                  channel: cpChan,
                  price: Number(cpPrice),
                });
                toast.success('Channel price saved');
                void loadTab('channel');
              }}
              className="rounded bg-primary px-3 py-1 text-primary-foreground"
            >
              Save
            </button>
          </div>
          {overrides.length > 0 && (
            <div className="divide-y rounded border">
              {overrides.map((o) => (
                <div key={o.id} className="flex justify-between px-3 py-1.5">
                  <span>
                    <strong>{productName(o.product_id)}</strong> ·{' '}
                    <span className="uppercase">{o.channel}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <strong>{Number(o.price).toFixed(2)}</strong>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.delete(`/suite/ops-intel/channel-prices/${o.id}`);
                        void loadTab('channel');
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
      )}

      {tab === 'schedule' && (
        <div className="space-y-2">
          <p className="text-muted-foreground">
            Categories with an active schedule only show on the public QR Menu during their time
            window.
          </p>
          <div className="flex flex-wrap gap-2">
            <select
              value={scCat}
              onChange={(e) => setScCat(e.target.value)}
              className="rounded border bg-background px-2 py-1"
            >
              <option value="">Select category...</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="time"
              value={scStart}
              onChange={(e) => setScStart(e.target.value)}
              className="rounded border bg-background px-2 py-1"
            />
            <input
              type="time"
              value={scEnd}
              onChange={(e) => setScEnd(e.target.value)}
              className="rounded border bg-background px-2 py-1"
            />
            <button
              type="button"
              onClick={async () => {
                if (!scCat) return;
                const found = categories.find((c) => c.id === scCat);
                await api.put('/suite/ops-intel/menu-schedules', {
                  category_id: scCat,
                  category_name: found?.name || scCat,
                  start_time: scStart,
                  end_time: scEnd,
                  enabled: true,
                });
                toast.success('Menu schedule saved');
                void loadTab('schedule');
              }}
              className="rounded bg-primary px-3 py-1 text-primary-foreground"
            >
              Save Schedule
            </button>
          </div>
          {schedules.length > 0 && (
            <div className="divide-y rounded border">
              {schedules.map((s) => (
                <div key={s.category_id} className="flex justify-between px-3 py-1.5">
                  <span>
                    <strong>{s.category_name}</strong>: {s.start_time} – {s.end_time}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.delete(`/suite/ops-intel/menu-schedules/${s.category_id}`);
                      void loadTab('schedule');
                    }}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'barcode' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <input
              value={lblName}
              onChange={(e) => setLblName(e.target.value)}
              placeholder="Product name"
              className="col-span-2 rounded border bg-background px-2 py-1"
            />
            <input
              value={lblCode}
              onChange={(e) => setLblCode(e.target.value)}
              placeholder="SKU / Barcode"
              className="rounded border bg-background px-2 py-1 font-mono"
            />
            <input
              type="number"
              value={lblPrice}
              onChange={(e) => setLblPrice(e.target.value)}
              placeholder="MRP"
              className="rounded border bg-background px-2 py-1"
            />
            <div className="flex gap-1">
              <input
                type="number"
                min={1}
                max={24}
                value={lblCount}
                onChange={(e) => setLblCount(e.target.value)}
                className="w-16 rounded border bg-background px-2 py-1"
              />
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-primary-foreground"
              >
                <Printer className="size-3.5" /> Print
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {Array.from({ length: labelQty }).map((_, idx) => (
              <div
                key={idx}
                className="rounded border border-dashed bg-background p-2.5 text-center space-y-1"
              >
                <div className="font-bold text-foreground truncate">{lblName}</div>
                <svg viewBox={`0 0 ${bars.length * 2} 36`} className="mx-auto h-9 w-full max-w-44">
                  {bars.map((on, bIdx) =>
                    on ? (
                      <rect
                        key={bIdx}
                        x={bIdx * 2}
                        y={0}
                        width={2}
                        height={36}
                        fill="currentColor"
                      />
                    ) : null,
                  )}
                </svg>
                <div className="font-mono text-[10px]">{lblCode}</div>
                <div className="font-semibold">MRP ₹{Number(lblPrice || 0).toFixed(2)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
