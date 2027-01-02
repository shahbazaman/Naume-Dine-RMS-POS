'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { OpsIntelligencePanel } from '@/components/insights/OpsIntelligencePanel';
import {
  BarChart3,
  LineChart,
  TrendingUp,
  RefreshCw,
  ShieldAlert,
  ArrowRight,
  Wallet,
} from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  SalesChannelChart,
  StackedTenderBar,
  formatInr,
  type ChartMode,
  type ChannelPoint,
} from '@/components/suite/SvgCharts';
import { ClientBrandHeader } from '@/components/suite/ClientBrandHeader';

interface InsightsData {
  range: { from: string; to: string };
  totalSales: number;
  totalOrders: number;
  counts: { successful: number; complimentary: number; cancelled: number };
  channels: { dineIn: number; pickUp: number; delivery: number; online: number };
  tenders: Record<string, number>;
  series: ChannelPoint[];
  topItems: Array<{ name: string; qty: number; revenue: number }>;
  lowItems: Array<{ name: string; qty: number; revenue: number }>;
  cashFormula: {
    opening: number;
    cashBills: number;
    closing: number;
    missingAmount: number;
    businessDate: string;
  };
}

interface RiskSummary {
  totalExposure: number;
  totalInstances: number;
}

const PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
];

export default function InsightsPage() {
  const [preset, setPreset] = useState('today');
  const [chartMode, setChartMode] = useState<ChartMode>('line');
  const [itemTab, setItemTab] = useState<'top' | 'low'>('top');
  const [data, setData] = useState<InsightsData | null>(null);
  const [risk, setRisk] = useState<RiskSummary | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [insRes, riskRes] = await Promise.all([
        api.get(`/suite/insights?preset=${preset}`),
        api.get(`/suite/risk-analysis?preset=${preset}`),
      ]);
      setData(insRes.data);
      setRisk({
        totalExposure: riskRes.data.totalExposure,
        totalInstances: riskRes.data.totalInstances,
      });
    } catch {
      // Keep previous snapshot visible on transient error
    } finally {
      setLoading(false);
    }
  }, [preset]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const itemsList = itemTab === 'top' ? data?.topItems || [] : data?.lowItems || [];

  return (
    <div className="space-y-4 p-1 sm:space-y-5 sm:p-3 md:p-5">
      <ClientBrandHeader showEditLink />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold sm:text-xl">Sales Insights &amp; Risk Radar</h1>
          <p className="text-sm text-muted-foreground">
            Channel trends, tender mix, cash reconciliation formula, and revenue leakage snapshot.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={preset}
            onChange={(e) => setPreset(e.target.value)}
            className="h-9 rounded-lg border border-border bg-card px-3 text-sm"
            aria-label="Date range preset"
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <CardTitle className="text-base">Sales Statistics</CardTitle>
            <p className="text-xs text-muted-foreground">
              {data
                ? `${data.range.from} to ${data.range.to} · 4-hour buckets by channel`
                : 'Loading...'}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
            {(
              [
                { id: 'column', label: 'Column', Icon: BarChart3 },
                { id: 'area', label: 'Area', Icon: TrendingUp },
                { id: 'line', label: 'Line', Icon: LineChart },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setChartMode(id)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  chartMode === id
                    ? 'bg-card text-blue-600 shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="size-3.5" />
                {label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-xl border border-border bg-muted/30 p-4">
            <p className="text-xs font-medium text-muted-foreground">Total Sales</p>
            <div className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">
              {formatInr(data?.totalSales || 0)}
            </div>
            <p className="mb-4 text-xs text-muted-foreground">{data?.totalOrders || 0} orders</p>
            <StackedTenderBar tenders={data?.tenders || {}} />
            <p className="mt-3 text-xs text-muted-foreground">
              Online platforms: {formatInr(data?.channels.online || 0)}
            </p>
          </div>

          <div className="flex flex-col justify-between lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-700 dark:text-emerald-300">
                {data?.counts.successful || 0} Successful
              </span>
              <span className="rounded-full bg-muted px-2.5 py-1 font-medium text-muted-foreground">
                {data?.counts.complimentary || 0} Complimentary
              </span>
              <span className="rounded-full bg-red-500/15 px-2.5 py-1 font-medium text-red-700 dark:text-red-300">
                {data?.counts.cancelled || 0} Cancelled
              </span>
            </div>

            <SalesChannelChart data={data?.series || []} mode={chartMode} />

            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
              {[
                { label: 'Dine In', val: data?.channels.dineIn || 0 },
                { label: 'Pick Up', val: data?.channels.pickUp || 0 },
                { label: 'Delivery', val: data?.channels.delivery || 0 },
              ].map((ch) => (
                <div key={ch.label} className="rounded-lg border border-border p-3">
                  <p className="text-xs text-muted-foreground">{ch.label}</p>
                  <p className="mt-1 font-semibold tabular-nums">{formatInr(ch.val)}</p>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Wallet className="size-4 text-blue-600" />
              Missing Cash Formula
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Opening Float</span>
              <span className="tabular-nums">{formatInr(data?.cashFormula.opening || 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">+ Cash Bills</span>
              <span className="tabular-nums">{formatInr(data?.cashFormula.cashBills || 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">− Counted Closing</span>
              <span className="tabular-nums">{formatInr(data?.cashFormula.closing || 0)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 font-semibold">
              <span>Missing Amount</span>
              <span
                className={`tabular-nums ${(data?.cashFormula.missingAmount || 0) > 0 ? 'text-red-600' : 'text-emerald-600'}`}
              >
                {formatInr(data?.cashFormula.missingAmount || 0)}
              </span>
            </div>
            <Button asChild variant="outline" size="sm" className="mt-2 w-full">
              <Link href="/finance-ops">Open Denomination Calculator</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base">Item Performance</CardTitle>
            <div className="flex gap-1 rounded-md bg-muted p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setItemTab('top')}
                className={`rounded px-2 py-1 ${itemTab === 'top' ? 'bg-card font-medium text-blue-600' : 'text-muted-foreground'}`}
              >
                Top
              </button>
              <button
                type="button"
                onClick={() => setItemTab('low')}
                className={`rounded px-2 py-1 ${itemTab === 'low' ? 'bg-card font-medium text-blue-600' : 'text-muted-foreground'}`}
              >
                Low
              </button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {itemsList.length === 0 ? (
              <p className="py-6 text-center text-muted-foreground">
                No items sold in this period.
              </p>
            ) : (
              itemsList.map((it) => (
                <div
                  key={it.name}
                  className="flex items-center justify-between border-b border-border/60 pb-2 last:border-0"
                >
                  <div>
                    <p className="font-medium">{it.name}</p>
                    <p className="text-xs text-muted-foreground">{it.qty} sold</p>
                  </div>
                  <span className="font-semibold tabular-nums">{formatInr(it.revenue)}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="border-red-500/30">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="size-4 text-red-600" />
              Risk Radar
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <p className="text-xs text-muted-foreground">Potential Exposure (9 leakage areas)</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-red-600 sm:text-3xl">
                {formatInr(risk?.totalExposure || 0)}
              </p>
              <p className="text-xs text-muted-foreground">
                {risk?.totalInstances || 0} flagged instances
              </p>
            </div>
            <Button asChild className="w-full bg-blue-600 text-white hover:bg-blue-700">
              <Link href="/risk-analysis">
                Explore Risk Analysis <ArrowRight className="size-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
      <div className="mt-6">
        <OpsIntelligencePanel />
      </div>
    </div>
  );
}
