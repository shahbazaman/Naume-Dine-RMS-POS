'use client';

import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatInr } from '@/components/suite/SvgCharts';

interface RiskArea {
  key: string;
  title: string;
  count: number;
  exposure: number;
  severity: 'high' | 'medium' | 'low';
  noticed: string;
  whyMatters: string;
  action: string;
}

interface RiskResponse {
  range: { from: string; to: string };
  totalExposure: number;
  totalInstances: number;
  areas: RiskArea[];
  staffRisk: Array<{ staffName: string; events: number }>;
}

const SEV_STYLE: Record<RiskArea['severity'], string> = {
  high: 'bg-red-500/15 text-red-700 dark:text-red-300',
  medium: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  low: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
};

export default function RiskAnalysisPage() {
  const [preset, setPreset] = useState('30d');
  const [data, setData] = useState<RiskResponse | null>(null);
  const [selectedKey, setSelectedKey] = useState<string>('manual');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/suite/risk-analysis?preset=${preset}`);
      setData(res.data);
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

  const areas = data?.areas || [];
  const selected = areas.find((a) => a.key === selectedKey) || areas[0];
  const highCount = areas.filter((a) => a.severity === 'high').length;
  const medCount = areas.filter((a) => a.severity === 'medium').length;
  const lowCount = areas.filter((a) => a.severity === 'low').length;

  return (
    <div className="space-y-4 p-1 sm:space-y-5 sm:p-3 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold sm:text-xl">
            <ShieldAlert className="size-5 shrink-0 text-red-600" />
            Leakage Watch &amp; Risk Analysis
          </h1>
          <p className="text-sm text-muted-foreground">
            9-area operational audit across cash tenders, discounts, cancellations, reprints, and
            overrides.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={preset}
            onChange={(e) => setPreset(e.target.value)}
            className="h-9 rounded-lg border border-border bg-card px-3 text-sm"
          >
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="this_month">This Month</option>
          </select>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="pt-5">
            <p className="text-xs text-muted-foreground">Total Potential Exposure</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-red-600 sm:text-3xl">
              {formatInr(data?.totalExposure || 0)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {data?.totalInstances || 0} total events across 9 areas
            </p>
          </CardContent>
        </Card>
        <Card className="md:col-span-2">
          <CardContent className="space-y-2.5 pt-5 text-xs">
            <p className="font-semibold text-foreground">Risk Distribution</p>
            {[
              { label: 'High', count: highCount, color: 'bg-red-500' },
              { label: 'Medium', count: medCount, color: 'bg-amber-500' },
              { label: 'Low', count: lowCount, color: 'bg-emerald-500' },
            ].map((b) => (
              <div key={b.label} className="flex items-center gap-3">
                <span className="w-16 text-muted-foreground">{b.label}</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full ${b.color}`}
                    style={{ width: `${(b.count / 9) * 100}%` }}
                  />
                </div>
                <span className="w-10 text-right font-semibold tabular-nums">{b.count}/9</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:col-span-2 lg:grid-cols-3">
          {areas.map((a) => (
            <button
              key={a.key}
              type="button"
              onClick={() => setSelectedKey(a.key)}
              className={`rounded-xl border p-4 text-left transition ${
                selected?.key === a.key
                  ? 'border-blue-600 bg-blue-500/5 ring-1 ring-blue-600'
                  : 'border-border bg-card hover:bg-muted/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">{a.title}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${SEV_STYLE[a.severity]}`}
                >
                  {a.severity}
                </span>
              </div>
              <p className="mt-2 text-xl font-bold tabular-nums">{formatInr(a.exposure)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{a.count} instances</p>
            </button>
          ))}
        </div>

        <div className="space-y-4">
          {selected && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{selected.title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="rounded-lg bg-muted/60 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    What We Noticed
                  </p>
                  <p className="mt-1">{selected.noticed}</p>
                </div>
                <div className="rounded-lg bg-amber-500/10 p-3">
                  <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="size-3.5" /> Why This Matters
                  </p>
                  <p className="mt-1">{selected.whyMatters}</p>
                </div>
                <div className="rounded-lg bg-emerald-500/10 p-3">
                  <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="size-3.5" /> What You Can Do
                  </p>
                  <p className="mt-1">{selected.action}</p>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Staff Attribution</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {(data?.staffRisk || []).length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No flagged cancel/void/discount/override staff events.
                </p>
              ) : (
                data?.staffRisk.map((s) => (
                  <div
                    key={s.staffName}
                    className="flex items-center justify-between border-b border-border/60 pb-1.5 last:border-0"
                  >
                    <span>{s.staffName}</span>
                    <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs font-semibold text-red-700 dark:text-red-300">
                      {s.events} events
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
