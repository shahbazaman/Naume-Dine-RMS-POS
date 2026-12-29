'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  RefreshCw,
  Download,
  Plus,
  Trash2,
  KeyRound,
  Copy,
  CheckCircle2,
  AlertCircle,
  PlugZap,
  ShieldCheck,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { tenantCan } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ClientBrandHeader } from '@/components/suite/ClientBrandHeader';

interface BranchSnapshot {
  branchName: string;
  orders: {
    total: number;
    successful: number;
    cancelled: number;
    complimentary: number;
    aov: number;
  };
  sales: { gross: number; net: number; tax: number; discount: number };
  payments: { cash: number; card: number; upi: number; other: number; due: number; unpaid: number };
  channels: { dineIn: number; takeaway: number; delivery: number; online: number };
  expenses: number;
  netEstimate: number;
  topItems: Array<{ name: string; qty: number; revenue: number }>;
  currencySymbol: string;
  generatedAt: string;
}

interface BranchEntry {
  id: string;
  label: string;
  url: string | null;
  status: 'local' | 'online' | 'offline';
  error?: string;
  snapshot: BranchSnapshot | null;
}

interface CombinedPayload {
  range: { from: string; to: string; preset: string };
  combined: {
    orders: BranchSnapshot['orders'];
    sales: BranchSnapshot['sales'];
    payments: BranchSnapshot['payments'];
    channels: BranchSnapshot['channels'];
    expenses: number;
    netEstimate: number;
    topItems: BranchSnapshot['topItems'];
    onlineCount: number;
    totalCount: number;
    currencySymbol: string;
  };
  branches: BranchEntry[];
  generatedAt: string;
}

interface LinkedBranchMeta {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  hasKey: boolean;
  keyHint: string;
  addedAt: string;
}

interface BranchConfig {
  localBranchName: string;
  hasReportKey: boolean;
  keyHint: string;
  branches: LinkedBranchMeta[];
}

const PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom' },
];

function money(val: number, symbol = '₹'): string {
  return `${symbol} ${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function BranchSalesBarChart({ branches, symbol }: { branches: BranchEntry[]; symbol: string }) {
  const active = branches.filter((b) => b.snapshot);
  const maxSales = Math.max(100, ...active.map((b) => b.snapshot?.sales.gross || 0));
  if (active.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No branch data available for this range.</p>
    );
  }
  return (
    <div className="space-y-3">
      {active.map((b) => {
        const gross = b.snapshot?.sales.gross || 0;
        const pct = Math.max(2, Math.round((gross / maxSales) * 100));
        return (
          <div key={b.id} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">{b.label}</span>
              <span className="text-muted-foreground">
                {money(gross, symbol)} ({b.snapshot?.orders.successful || 0} orders)
              </span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={
                  b.status === 'local'
                    ? 'h-full rounded-full bg-blue-600'
                    : 'h-full rounded-full bg-emerald-600'
                }
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function BranchesPage() {
  const currentTenant = useAuthStore((s) => s.currentTenant);
  const canManage = tenantCan(currentTenant, 'settings.manage');

  const [tab, setTab] = useState<'reports' | 'manage'>('reports');
  const [preset, setPreset] = useState('today');
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [data, setData] = useState<CombinedPayload | null>(null);
  const [config, setConfig] = useState<BranchConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [localNameInput, setLocalNameInput] = useState('');
  const [freshReportKey, setFreshReportKey] = useState('');
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newKey, setNewKey] = useState('');
  const [testState, setTestState] = useState<Record<string, string>>({});

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string> = { preset };
      if (preset === 'custom') {
        params.from = fromDate;
        params.to = toDate;
      }
      const res = await api.get('/suite/branches/combined', { params });
      setData(res.data as CombinedPayload);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Failed to load combined branch reports.');
    } finally {
      setLoading(false);
    }
  }, [preset, fromDate, toDate]);

  const loadConfig = useCallback(async () => {
    try {
      const res = await api.get('/suite/branches/config');
      const cfg = res.data as BranchConfig;
      setConfig(cfg);
      setLocalNameInput(cfg.localBranchName || '');
    } catch {
      // Non-fatal; report view handles errors clearly
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadReports();
      void loadConfig();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadReports, loadConfig]);

  const sym = data?.combined.currencySymbol || '₹';

  const exportCsv = () => {
    if (!data) return;
    const header = [
      'Branch',
      'Status',
      'Orders',
      'Gross Sales',
      'Net Sales',
      'Tax',
      'Discount',
      'Expenses',
      'Net Estimate',
      'Cash',
      'Card',
      'UPI',
      'Due',
      'Unpaid',
    ];
    const rows = data.branches.map((b) => {
      const s = b.snapshot;
      return [
        b.label,
        b.status,
        s?.orders.successful ?? 0,
        s?.sales.gross ?? 0,
        s?.sales.net ?? 0,
        s?.sales.tax ?? 0,
        s?.sales.discount ?? 0,
        s?.expenses ?? 0,
        s?.netEstimate ?? 0,
        s?.payments.cash ?? 0,
        s?.payments.card ?? 0,
        s?.payments.upi ?? 0,
        s?.payments.due ?? 0,
        s?.payments.unpaid ?? 0,
      ];
    });
    rows.push([
      'COMBINED TOTAL',
      `${data.combined.onlineCount}/${data.combined.totalCount} online`,
      data.combined.orders.successful,
      data.combined.sales.gross,
      data.combined.sales.net,
      data.combined.sales.tax,
      data.combined.sales.discount,
      data.combined.expenses,
      data.combined.netEstimate,
      data.combined.payments.cash,
      data.combined.payments.card,
      data.combined.payments.upi,
      data.combined.payments.due,
      data.combined.payments.unpaid,
    ]);
    const csv = [header, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `branch-report-${data.range.from}-to-${data.range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveLocalName = async () => {
    setNotice('');
    setError('');
    try {
      await api.put('/suite/branches/local-name', { name: localNameInput.trim() });
      setNotice('This branch name was saved.');
      void loadConfig();
      void loadReports();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
          'Could not save branch name.',
      );
    }
  };

  const handleRotateKey = async () => {
    setNotice('');
    setError('');
    try {
      const res = await api.post('/suite/branches/key/rotate');
      setFreshReportKey(String(res.data?.reportKey || ''));
      setNotice('New read-only Report Key generated. Copy it now — it is shown only once.');
      void loadConfig();
    } catch {
      setError('Could not generate Report Key.');
    }
  };

  const handleRevokeKey = async () => {
    setNotice('');
    setError('');
    try {
      await api.delete('/suite/branches/key');
      setFreshReportKey('');
      setNotice(
        'Branch Report Key revoked. Remote dashboards can no longer pull from this branch.',
      );
      void loadConfig();
    } catch {
      setError('Could not revoke Report Key.');
    }
  };

  const handleAddBranch = async () => {
    setNotice('');
    setError('');
    try {
      await api.post('/suite/branches', {
        name: newName.trim(),
        url: newUrl.trim(),
        apiKey: newKey.trim(),
      });
      setNewName('');
      setNewUrl('');
      setNewKey('');
      setNotice('Remote branch linked.');
      void loadConfig();
      void loadReports();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
          'Could not add branch.',
      );
    }
  };

  const handleDeleteBranch = async (id: string) => {
    try {
      await api.delete(`/suite/branches/${id}`);
      void loadConfig();
      void loadReports();
    } catch {
      setError('Could not remove branch.');
    }
  };

  const handleToggleBranch = async (b: LinkedBranchMeta) => {
    try {
      await api.patch(`/suite/branches/${b.id}`, { enabled: !b.enabled });
      void loadConfig();
      void loadReports();
    } catch {
      setError('Could not update branch.');
    }
  };

  const handleTestBranch = async (id: string) => {
    setTestState((prev) => ({ ...prev, [id]: 'Testing...' }));
    try {
      const res = await api.post(`/suite/branches/${id}/test`);
      if (res.data?.ok) {
        setTestState((prev) => ({
          ...prev,
          [id]: `Connected: ${res.data.branchName} (${res.data.latencyMs}ms)`,
        }));
      } else {
        setTestState((prev) => ({ ...prev, [id]: `Failed: ${res.data?.error || 'Unreachable'}` }));
      }
    } catch {
      setTestState((prev) => ({ ...prev, [id]: 'Failed to reach branch.' }));
    }
  };

  return (
    <div className="space-y-4 p-1 sm:space-y-5 sm:p-3 md:p-5">
      <ClientBrandHeader />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold sm:text-xl">
            <Building2 className="size-5 shrink-0 text-blue-600" />
            Multi-Branch Admin Reports
          </h1>
          <p className="text-sm text-muted-foreground">
            Compare separate branch locations side by side with combined sales, tax, payments, and
            expenses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={tab === 'reports' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setTab('reports')}
          >
            Combined Reports
          </Button>
          <Button
            variant={tab === 'manage' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setTab('manage')}
          >
            <ShieldCheck className="size-4" />
            Manage Branches &amp; Key
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {tab === 'reports' && (
        <div className="space-y-5">
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {PRESETS.map((p) => (
                  <Button
                    key={p.id}
                    size="sm"
                    variant={preset === p.id ? 'default' : 'outline'}
                    onClick={() => setPreset(p.id)}
                  >
                    {p.label}
                  </Button>
                ))}
                {preset === 'custom' && (
                  <div className="flex w-full flex-wrap items-center gap-2 pt-1 sm:w-auto sm:pl-2 sm:pt-0">
                    <Input
                      type="date"
                      value={fromDate}
                      onChange={(e) => setFromDate(e.target.value)}
                      className="h-9 min-w-0 flex-1 sm:w-36 sm:flex-none"
                    />
                    <span className="text-xs text-muted-foreground">to</span>
                    <Input
                      type="date"
                      value={toDate}
                      onChange={(e) => setToDate(e.target.value)}
                      className="h-9 min-w-0 flex-1 sm:w-36 sm:flex-none"
                    />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void loadReports()}
                  disabled={loading}
                >
                  <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </Button>
                <Button variant="outline" size="sm" onClick={exportCsv} disabled={!data}>
                  <Download className="size-4" />
                  Export CSV
                </Button>
              </div>
            </CardContent>
          </Card>

          {data && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Combined Gross Sales
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-2xl font-bold">{money(data.combined.sales.gross, sym)}</p>
                    <p className="text-xs text-muted-foreground">
                      {data.combined.onlineCount} of {data.combined.totalCount} branch(es) reporting
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Orders &amp; Avg Bill
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-2xl font-bold">{data.combined.orders.successful}</p>
                    <p className="text-xs text-muted-foreground">
                      AOV {money(data.combined.orders.aov, sym)} · {data.combined.orders.cancelled}{' '}
                      cancelled
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Tax &amp; Discounts
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-2xl font-bold">{money(data.combined.sales.tax, sym)}</p>
                    <p className="text-xs text-muted-foreground">
                      Discounts: {money(data.combined.sales.discount, sym)}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Net Estimate (After Exp.)
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-2xl font-bold">{money(data.combined.netEstimate, sym)}</p>
                    <p className="text-xs text-muted-foreground">
                      Expenses: {money(data.combined.expenses, sym)}
                    </p>
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Branch Sales Comparison</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <BranchSalesBarChart branches={data.branches} symbol={sym} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Combined Payment &amp; Channel Split
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 sm:gap-3">
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold uppercase text-muted-foreground">
                        Payments
                      </p>
                      <div className="flex justify-between">
                        <span>Cash</span>
                        <span className="font-medium">
                          {money(data.combined.payments.cash, sym)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Card</span>
                        <span className="font-medium">
                          {money(data.combined.payments.card, sym)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>UPI</span>
                        <span className="font-medium">
                          {money(data.combined.payments.upi, sym)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Other</span>
                        <span className="font-medium">
                          {money(data.combined.payments.other, sym)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Due / Unpaid</span>
                        <span className="font-medium">
                          {money(data.combined.payments.due + data.combined.payments.unpaid, sym)}
                        </span>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold uppercase text-muted-foreground">
                        Channels
                      </p>
                      <div className="flex justify-between">
                        <span>Dine In</span>
                        <span className="font-medium">
                          {money(data.combined.channels.dineIn, sym)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Takeaway</span>
                        <span className="font-medium">
                          {money(data.combined.channels.takeaway, sym)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Delivery</span>
                        <span className="font-medium">
                          {money(data.combined.channels.delivery, sym)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Online</span>
                        <span className="font-medium">
                          {money(data.combined.channels.online, sym)}
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Side-by-Side Branch Breakdown</CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-sm">
                    <thead className="border-b text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3">Branch</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3 text-right">Orders</th>
                        <th className="py-2 pr-3 text-right">Gross Sales</th>
                        <th className="py-2 pr-3 text-right">Tax</th>
                        <th className="py-2 pr-3 text-right">Expenses</th>
                        <th className="py-2 pr-3 text-right">Cash</th>
                        <th className="py-2 pr-3 text-right">Card</th>
                        <th className="py-2 text-right">UPI</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.branches.map((b) => (
                        <tr key={b.id} className="border-b last:border-0">
                          <td className="py-2.5 pr-3 font-medium">
                            {b.label}
                            {b.error && (
                              <p className="text-xs font-normal text-destructive">{b.error}</p>
                            )}
                          </td>
                          <td className="py-2.5 pr-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${b.status === 'offline' ? 'bg-destructive/15 text-destructive' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'}`}
                            >
                              {b.status === 'local'
                                ? 'Local HQ'
                                : b.status === 'online'
                                  ? 'Online'
                                  : 'Offline'}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {b.snapshot ? b.snapshot.orders.successful : '—'}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-medium">
                            {b.snapshot ? money(b.snapshot.sales.gross, sym) : '—'}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {b.snapshot ? money(b.snapshot.sales.tax, sym) : '—'}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {b.snapshot ? money(b.snapshot.expenses, sym) : '—'}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {b.snapshot ? money(b.snapshot.payments.cash, sym) : '—'}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {b.snapshot ? money(b.snapshot.payments.card, sym) : '—'}
                          </td>
                          <td className="py-2.5 text-right">
                            {b.snapshot ? money(b.snapshot.payments.upi, sym) : '—'}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-muted/50 font-semibold">
                        <td className="py-2.5 pr-3">Combined Total</td>
                        <td className="py-2.5 pr-3">
                          {data.combined.onlineCount}/{data.combined.totalCount}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {data.combined.orders.successful}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {money(data.combined.sales.gross, sym)}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {money(data.combined.sales.tax, sym)}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {money(data.combined.expenses, sym)}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {money(data.combined.payments.cash, sym)}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {money(data.combined.payments.card, sym)}
                        </td>
                        <td className="py-2.5 text-right">
                          {money(data.combined.payments.upi, sym)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    Top Selling Items (All Branches Combined)
                  </CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  {data.combined.topItems.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No items sold in this period yet.
                    </p>
                  ) : (
                    <table className="w-full text-sm">
                      <thead className="border-b text-left text-xs text-muted-foreground">
                        <tr>
                          <th className="py-2 pr-3">Item</th>
                          <th className="py-2 pr-3 text-right">Qty</th>
                          <th className="py-2 text-right">Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.combined.topItems.map((item) => (
                          <tr key={item.name} className="border-b last:border-0">
                            <td className="py-2 pr-3 font-medium">{item.name}</td>
                            <td className="py-2 pr-3 text-right">{item.qty}</td>
                            <td className="py-2 text-right">{money(item.revenue, sym)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {tab === 'manage' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                This Branch Identity &amp; Read-Only Share Key
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="text-xs font-medium">This Branch Label</label>
                <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                  <Input
                    value={localNameInput}
                    onChange={(e) => setLocalNameInput(e.target.value)}
                    placeholder="e.g. Branch 1 - MG Road"
                    disabled={!canManage}
                  />
                  <Button
                    size="sm"
                    className="shrink-0"
                    onClick={() => void handleSaveLocalName()}
                    disabled={!canManage}
                  >
                    Save
                  </Button>
                </div>
              </div>

              <div className="space-y-2 rounded-md border p-3">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <KeyRound className="size-4 text-blue-600" />
                  Read-Only Report Key
                </div>
                <p className="text-xs text-muted-foreground">
                  Generate a key on <strong>Branch 2</strong>, then paste Branch 2&apos;s{' '}
                  <strong>free Tailscale Funnel HTTPS URL</strong> (e.g.{' '}
                  <code>https://branch2.tailxxxx.ts.net</code>) and key into{' '}
                  <strong>Branch 1</strong> to view combined reports from one dashboard (₹0/mo, no
                  domain needed). Zero customer phone numbers or passwords are ever shared.
                </p>
                <p className="text-xs">
                  Status:{' '}
                  <strong>
                    {config?.hasReportKey ? `Active (${config.keyHint})` : 'Disabled'}
                  </strong>
                </p>
                {freshReportKey && (
                  <div className="flex items-center gap-2 rounded bg-muted p-2 font-mono text-xs">
                    <span className="truncate">{freshReportKey}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void navigator.clipboard.writeText(freshReportKey)}
                    >
                      <Copy className="size-3.5" />
                      Copy
                    </Button>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => void handleRotateKey()} disabled={!canManage}>
                    {config?.hasReportKey ? 'Rotate Key' : 'Generate Key'}
                  </Button>
                  {config?.hasReportKey && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleRevokeKey()}
                      disabled={!canManage}
                    >
                      Revoke Key
                    </Button>
                  )}
                </div>
              </div>

              <div className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
                <p className="font-semibold text-foreground">Quick 2-Branch Setup Steps</p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>
                    Open <strong>Branch 2</strong> → <strong>Multi-Branch Reports</strong> →{' '}
                    <strong>Manage Branches &amp; Key</strong>.
                  </li>
                  <li>
                    Rename Branch 2 (e.g. &quot;Indiranagar Branch&quot;) and click{' '}
                    <strong>Generate Key</strong>.
                  </li>
                  <li>
                    Come back to <strong>Branch 1</strong> and add Branch 2&apos;s HTTPS URL + that
                    key on the right.
                  </li>
                  <li>
                    Click <strong>Test</strong> to confirm green, then open{' '}
                    <strong>Combined Reports</strong>.
                  </li>
                </ol>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Linked Remote Branches</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2.5 rounded-md border p-3">
                <p className="text-xs font-semibold">Add Branch</p>
                <Input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Branch Name (e.g. Branch 2 - Airport Road)"
                  disabled={!canManage}
                />
                <Input
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="Tailscale URL (PC: https://b2.tailxxxx.ts.net | Android: http://100.x.y.z:3001)"
                  disabled={!canManage}
                />
                <Input
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="Read-Only Report Key from Branch 2"
                  type="password"
                  disabled={!canManage}
                />
                <Button
                  size="sm"
                  onClick={() => void handleAddBranch()}
                  disabled={!canManage || !newName.trim() || !newUrl.trim() || !newKey.trim()}
                >
                  <Plus className="size-4" />
                  Link Branch
                </Button>
              </div>

              <div className="space-y-2">
                {(config?.branches || []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No remote branches linked yet. Showing local branch only.
                  </p>
                ) : (
                  (config?.branches || []).map((b) => (
                    <div key={b.id} className="space-y-2 rounded-md border p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium">{b.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {b.url} · Key {b.keyHint}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleTestBranch(b.id)}
                          >
                            <PlugZap className="size-3.5" />
                            Test
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleToggleBranch(b)}
                            disabled={!canManage}
                          >
                            {b.enabled ? 'Disable' : 'Enable'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleDeleteBranch(b.id)}
                            disabled={!canManage}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                      {testState[b.id] && (
                        <p className="text-xs text-muted-foreground">{testState[b.id]}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
