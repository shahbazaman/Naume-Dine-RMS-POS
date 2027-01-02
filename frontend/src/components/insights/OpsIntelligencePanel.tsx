'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  Bell,
  IndianRupee,
  Target,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

type Tab = 'targets' | 'trends' | 'forecast' | 'payouts' | 'cancels';

interface TargetData {
  config: {
    daily_target: number;
    monthly_target: number;
    alert_enabled: boolean;
    alert_after_hour: number;
  };
  actual: {
    today_revenue: number;
    month_revenue: number;
    today_orders: number;
    month_orders: number;
  };
}

interface TrendRow {
  name: string;
  unit: string;
  first: number;
  latest: number;
  deltaPct: number;
  samples: number;
}

interface ForecastData {
  target_date: string;
  sample_days: number;
  predicted_orders: number;
  predicted_revenue: number;
  prep_items: Array<{ name: string; avg_daily_qty: number; suggested_prep: number }>;
}

interface PayoutRow {
  id: string;
  provider: string;
  period_from: string;
  period_to: string;
  gross_sales: number;
  commission_amount: number;
  gst_tds_amount: number;
  discounts_ads_amount: number;
  net_expected: number;
  actual_received: number;
}

interface CancelData {
  totals: { count: number; amount: number };
  byReason: Array<{ reason: string; count: number; amount: number }>;
  byStaff: Array<{ staff: string; count: number; amount: number }>;
  byHour: Array<{ hour: string; count: number }>;
}

export function OpsIntelligencePanel() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('targets');
  const [target, setTarget] = useState<TargetData | null>(null);
  const [dailyInput, setDailyInput] = useState('');
  const [monthlyInput, setMonthlyInput] = useState('');
  const [trends, setTrends] = useState<TrendRow[]>([]);
  const [costItem, setCostItem] = useState('');
  const [costVal, setCostVal] = useState('');
  const [forecast, setForecast] = useState<ForecastData | null>(null);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [pf, setPf] = useState({
    provider: 'zomato',
    gross: '',
    commPct: '22',
    gst: '',
    ads: '',
    received: '',
  });
  const [cancels, setCancels] = useState<CancelData | null>(null);

  const loadTab = async (next: Tab) => {
    setTab(next);
    try {
      if (next === 'targets') {
        const res = await api.get('/suite/ops-intel/sales-target');
        setTarget(res.data);
        setDailyInput(String(res.data.config.daily_target || ''));
        setMonthlyInput(String(res.data.config.monthly_target || ''));
      } else if (next === 'trends') {
        const res = await api.get('/suite/ops-intel/price-trends');
        setTrends(res.data?.trends || []);
      } else if (next === 'forecast') {
        const res = await api.get('/suite/ops-intel/demand-forecast');
        setForecast(res.data);
      } else if (next === 'payouts') {
        const res = await api.get('/suite/ops-intel/aggregator-payouts');
        setPayouts(Array.isArray(res.data) ? res.data : []);
      } else if (next === 'cancels') {
        const res = await api.get('/suite/ops-intel/cancellation-analytics');
        setCancels(res.data);
      }
    } catch {
      toast.error('Could not load analytics panel');
    }
  };

  if (!open) {
    return (
      <div className="rounded-xl border bg-card p-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart2 className="size-4 text-primary" />
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Operations Intelligence (Targets, Price Trends, Forecast, Payouts & Cancellations)
            </h3>
            <p className="text-xs text-muted-foreground">
              Daily sales goals, pilferage alerts, tomorrow&apos;s prep forecast, Swiggy/Zomato
              payout checks, and void/cancellation breakdowns.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            void loadTab('targets');
          }}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
        >
          Open
        </button>
      </div>
    );
  }

  const tabs: Array<[Tab, string]> = [
    ['targets', 'Sales Targets'],
    ['trends', 'Price Trends & Pilferage'],
    ['forecast', 'Prep Forecast'],
    ['payouts', 'Aggregator Payouts'],
    ['cancels', 'Cancellations'],
  ];

  const pct =
    target && target.config.daily_target > 0
      ? Math.min(100, Math.round((target.actual.today_revenue / target.config.daily_target) * 100))
      : 0;

  return (
    <div className="rounded-xl border bg-card p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => void loadTab(id)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                tab === id ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded border px-2 py-0.5 text-xs"
        >
          Hide
        </button>
      </div>

      {tab === 'targets' && target && (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border p-3 space-y-1">
              <div className="flex items-center gap-1 text-muted-foreground">
                <Target className="size-3.5" /> Today vs Target
              </div>
              <div className="text-lg font-bold">
                {target.actual.today_revenue.toFixed(2)} / {target.config.daily_target.toFixed(2)} (
                {pct}%)
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
              </div>
            </div>
            <div className="rounded-lg border p-3 space-y-1">
              <div className="text-muted-foreground">This Month</div>
              <div className="text-lg font-bold">
                {target.actual.month_revenue.toFixed(2)} / {target.config.monthly_target.toFixed(2)}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="number"
              value={dailyInput}
              onChange={(e) => setDailyInput(e.target.value)}
              placeholder="Daily target"
              className="w-36 rounded border bg-background px-2.5 py-1.5"
            />
            <input
              type="number"
              value={monthlyInput}
              onChange={(e) => setMonthlyInput(e.target.value)}
              placeholder="Monthly target"
              className="w-36 rounded border bg-background px-2.5 py-1.5"
            />
            <button
              type="button"
              onClick={async () => {
                await api.put('/suite/ops-intel/sales-target', {
                  daily_target: Number(dailyInput || 0),
                  monthly_target: Number(monthlyInput || 0),
                  alert_enabled: true,
                });
                toast.success('Sales targets saved');
                void loadTab('targets');
              }}
              className="rounded bg-primary px-3 py-1.5 text-primary-foreground"
            >
              Save Targets
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await api.post('/suite/ops-intel/sales-target/check-alert', {});
                toast.success(
                  res.data?.sent ? 'Low-sales WhatsApp alert sent' : res.data?.reason || 'OK',
                );
              }}
              className="inline-flex items-center gap-1 rounded border px-3 py-1.5 hover:bg-muted"
            >
              <Bell className="size-3.5" /> Check & Alert WhatsApp
            </button>
          </div>
        </div>
      )}

      {tab === 'trends' && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-2">
            <input
              value={costItem}
              onChange={(e) => setCostItem(e.target.value)}
              placeholder="Raw material (e.g. Milk)"
              className="rounded border bg-background px-2.5 py-1.5"
            />
            <input
              type="number"
              value={costVal}
              onChange={(e) => setCostVal(e.target.value)}
              placeholder="Unit cost"
              className="w-28 rounded border bg-background px-2.5 py-1.5"
            />
            <button
              type="button"
              onClick={async () => {
                if (!costItem.trim() || !costVal) return;
                await api.post('/suite/ops-intel/price-trends', {
                  supply_name: costItem.trim(),
                  unit_cost: Number(costVal),
                });
                setCostItem('');
                setCostVal('');
                toast.success('Price recorded');
                void loadTab('trends');
              }}
              className="rounded bg-primary px-3 py-1.5 text-primary-foreground"
            >
              Log Price
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await api.post('/suite/ops-intel/pilferage-check', {
                  threshold_pct: 5,
                });
                toast.success(
                  res.data?.alerted
                    ? `Pilferage alert sent (${res.data.pct}% wastage)`
                    : `Healthy (${res.data.pct}% wastage)`,
                );
              }}
              className="inline-flex items-center gap-1 rounded border px-3 py-1.5 hover:bg-muted"
            >
              <AlertTriangle className="size-3.5" /> Run Pilferage Check
            </button>
          </div>
          {trends.length > 0 && (
            <div className="divide-y rounded-lg border">
              {trends.map((r) => (
                <div key={r.name} className="flex justify-between px-3 py-2">
                  <span>
                    <TrendingUp className="inline size-3.5 mr-1 text-primary" />
                    <strong>{r.name}</strong> ({r.samples} entries)
                  </span>
                  <span>
                    {r.first} → <strong>{r.latest}</strong>{' '}
                    <span
                      className={
                        r.deltaPct > 0 ? 'text-destructive font-semibold' : 'text-emerald-600'
                      }
                    >
                      ({r.deltaPct > 0 ? '+' : ''}
                      {r.deltaPct}%)
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'forecast' && forecast && (
        <div className="space-y-3 text-xs">
          <div className="rounded-lg border p-3 flex flex-wrap justify-between gap-2">
            <span>
              <strong>Tomorrow ({forecast.target_date})</strong> · Based on {forecast.sample_days}{' '}
              similar days
            </span>
            <span>
              Est. Orders: <strong>{forecast.predicted_orders}</strong> · Est. Sales:{' '}
              <strong>{forecast.predicted_revenue.toFixed(2)}</strong>
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {forecast.prep_items.map((p) => (
              <div key={p.name} className="flex justify-between rounded border px-3 py-1.5">
                <span>{p.name}</span>
                <span className="font-semibold">Prep ~{p.suggested_prep}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'payouts' && (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
            <select
              value={pf.provider}
              onChange={(e) => setPf((s) => ({ ...s, provider: e.target.value }))}
              className="rounded border bg-background px-2 py-1"
            >
              <option value="zomato">Zomato</option>
              <option value="swiggy">Swiggy</option>
              <option value="ubereats">Uber Eats</option>
              <option value="doordash">DoorDash</option>
            </select>
            <input
              type="number"
              placeholder="Gross"
              value={pf.gross}
              onChange={(e) => setPf((s) => ({ ...s, gross: e.target.value }))}
              className="rounded border bg-background px-2 py-1"
            />
            <input
              type="number"
              placeholder="Comm %"
              value={pf.commPct}
              onChange={(e) => setPf((s) => ({ ...s, commPct: e.target.value }))}
              className="rounded border bg-background px-2 py-1"
            />
            <input
              type="number"
              placeholder="GST/TDS"
              value={pf.gst}
              onChange={(e) => setPf((s) => ({ ...s, gst: e.target.value }))}
              className="rounded border bg-background px-2 py-1"
            />
            <input
              type="number"
              placeholder="Ads/Disc"
              value={pf.ads}
              onChange={(e) => setPf((s) => ({ ...s, ads: e.target.value }))}
              className="rounded border bg-background px-2 py-1"
            />
            <input
              type="number"
              placeholder="Received"
              value={pf.received}
              onChange={(e) => setPf((s) => ({ ...s, received: e.target.value }))}
              className="rounded border bg-background px-2 py-1"
            />
            <button
              type="button"
              onClick={async () => {
                await api.post('/suite/ops-intel/aggregator-payouts', {
                  provider: pf.provider,
                  gross_sales: Number(pf.gross || 0),
                  commission_pct: Number(pf.commPct || 0),
                  gst_tds_amount: Number(pf.gst || 0),
                  discounts_ads_amount: Number(pf.ads || 0),
                  actual_received: Number(pf.received || 0),
                });
                toast.success('Payout entry saved');
                void loadTab('payouts');
              }}
              className="inline-flex items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-primary-foreground"
            >
              <IndianRupee className="size-3" /> Save
            </button>
          </div>
          {payouts.length > 0 && (
            <div className="divide-y rounded-lg border">
              {payouts.map((p) => {
                const diff = Number((p.actual_received - p.net_expected).toFixed(2));
                return (
                  <div key={p.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                    <span className="uppercase font-semibold">{p.provider}</span>
                    <span>
                      Gross {p.gross_sales} → Exp <strong>{p.net_expected}</strong> · Got{' '}
                      <strong>{p.actual_received}</strong>{' '}
                      <span
                        className={diff < 0 ? 'text-destructive font-semibold' : 'text-emerald-600'}
                      >
                        ({diff >= 0 ? '+' : ''}
                        {diff})
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'cancels' && cancels && (
        <div className="space-y-3 text-xs">
          <div className="rounded-lg border p-3 font-semibold flex items-center gap-2">
            <XCircle className="size-4 text-destructive" />
            Total Cancelled / Voided: {cancels.totals.count} orders (
            {cancels.totals.amount.toFixed(2)})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg border p-3 space-y-1">
              <div className="font-semibold">By Reason</div>
              {cancels.byReason.map((r) => (
                <div key={r.reason} className="flex justify-between">
                  <span className="truncate">{r.reason}</span>
                  <span>
                    {r.count} ({Number(r.amount).toFixed(2)})
                  </span>
                </div>
              ))}
            </div>
            <div className="rounded-lg border p-3 space-y-1">
              <div className="font-semibold">By Staff</div>
              {cancels.byStaff.map((s) => (
                <div key={s.staff} className="flex justify-between">
                  <span>{s.staff}</span>
                  <span>
                    {s.count} ({Number(s.amount).toFixed(2)})
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
