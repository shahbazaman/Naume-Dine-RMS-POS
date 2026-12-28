'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Star, Search, FileSpreadsheet, ExternalLink } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatInr } from '@/components/suite/SvgCharts';

interface ReportCard {
  key: string;
  category: string;
  title: string;
  description: string;
  href?: string;
}

const CATALOG: ReportCard[] = [
  {
    key: 'kot-history',
    category: 'Operations',
    title: 'KOT History & Prep Duration',
    description: 'Tracks every order, bill linkage, and kitchen prep minutes.',
  },
  {
    key: 'hsn-summary',
    category: 'GST & Tax',
    title: 'HSN / SAC Summary (GSTR-1)',
    description: 'Taxable value, CGST, SGST, and IGST grouped by HSN/SAC code.',
  },
  {
    key: 'fcr',
    category: 'Inventory & Cost',
    title: 'Food Costing Report (FCR)',
    description: 'Theoretical recipe cost vs. sales value and margin % per item.',
  },
  {
    key: 'reprint-audit',
    category: 'Security',
    title: 'Bill Reprint Audit',
    description: 'Anti-theft log of every print/reprint action by staff.',
  },
  {
    key: 'ext-dashboard',
    category: 'Sales',
    title: 'Executive Sales Dashboard',
    description: 'Open existing FloCafe sales summary and CSV/XLSX exports.',
    href: '/dashboard',
  },
  {
    key: 'ext-my-reports',
    category: 'Sales',
    title: 'Shift & Staff Z-Reports',
    description: 'Open existing shift close and staff report views.',
    href: '/my-reports',
  },
  {
    key: 'ext-variance',
    category: 'Security',
    title: 'Cash Variance Review',
    description: 'Open existing register variance review workflow.',
    href: '/variance-review',
  },
  {
    key: 'ext-trial',
    category: 'Accounting',
    title: 'Trial Balance & P&L',
    description: 'Open double-entry statements and Tally XML export.',
    href: '/accounting',
  },
];

type LiveReportKey = 'kot-history' | 'hsn-summary' | 'fcr' | 'reprint-audit';

export default function ReportsHubPage() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [preset, setPreset] = useState('30d');
  const [favorites, setFavorites] = useState<string[]>([]);
  const [activeReport, setActiveReport] = useState<LiveReportKey>('kot-history');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const reportRef = useRef<HTMLDivElement>(null);

  const loadFavorites = useCallback(async () => {
    try {
      const res = await api.get('/suite/reports/favorites');
      setFavorites(res.data.favorites || []);
    } catch {
      // ignore
    }
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.get(`/suite/reports/${activeReport}?preset=${preset}`);
      setRows(res.data.rows || []);
    } catch {
      setRows([]);
      setLoadError('Could not load this report. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [activeReport, preset]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadFavorites();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadFavorites]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadReport();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadReport]);

  const toggleFav = async (key: string) => {
    await api.put('/suite/reports/favorites', { report_key: key });
    void loadFavorites();
  };

  const categories = [
    'All',
    'Favorites',
    'Operations',
    'GST & Tax',
    'Inventory & Cost',
    'Security',
    'Sales',
    'Accounting',
  ];
  const filtered = CATALOG.filter((c) => {
    if (category === 'Favorites' && !favorites.includes(c.key)) return false;
    if (category !== 'All' && category !== 'Favorites' && c.category !== category) return false;
    if (search && !`${c.title} ${c.description}`.toLowerCase().includes(search.toLowerCase()))
      return false;
    return true;
  });

  const exportCsv = () => {
    if (rows.length === 0) return;
    const cols = Object.keys(rows[0]);
    const csv = [
      cols.join(','),
      ...rows.map((r) =>
        cols.map((k) => `"${String(r[k] ?? '').replaceAll('"', '""')}"`).join(','),
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeReport}-${preset}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 p-1 sm:space-y-5 sm:p-3 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold sm:text-xl">Report Hub</h1>
          <p className="text-sm text-muted-foreground">
            Star-favorite catalog plus KOT duration, GSTR-1 HSN summary, FCR, and reprint audits.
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
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={rows.length === 0}>
            <FileSpreadsheet className="size-4" /> Export CSV
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-4">
        <Card className="h-fit">
          <CardContent className="space-y-2 pt-4">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search reports..."
                className="pl-8"
              />
            </div>
            <div className="flex gap-1 overflow-x-auto pb-1 pt-2 lg:flex-col lg:overflow-visible lg:pb-0">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-left text-sm whitespace-nowrap ${category === cat ? 'bg-blue-500/10 font-medium text-blue-600' : 'text-muted-foreground hover:bg-muted'}`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4 lg:col-span-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {filtered.map((card) => {
              const fav = favorites.includes(card.key);
              const isSelected = !card.href && activeReport === card.key;
              return (
                <div
                  key={card.key}
                  className={`rounded-xl border p-4 transition ${isSelected ? 'border-blue-600 bg-blue-500/5' : 'border-border bg-card'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-medium text-muted-foreground">
                        {card.category}
                      </span>
                      <h3 className="font-semibold">{card.title}</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleFav(card.key)}
                      aria-label="Toggle favorite"
                    >
                      <Star
                        className={`size-4 ${fav ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground'}`}
                      />
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{card.description}</p>
                  <div className="mt-3">
                    {card.href ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={card.href}>
                          Open <ExternalLink className="size-3.5" />
                        </Link>
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant={isSelected ? 'default' : 'outline'}
                        onClick={() => {
                          setActiveReport(card.key as LiveReportKey);
                          reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                      >
                        {isSelected ? 'Viewing' : 'View Report'}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div ref={reportRef} className="scroll-mt-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  {CATALOG.find((c) => c.key === activeReport)?.title}
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {loading ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    Loading report...
                  </p>
                ) : loadError ? (
                  <p className="py-6 text-center text-sm text-destructive">{loadError}</p>
                ) : rows.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    No records found for this date range.
                  </p>
                ) : (
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <thead className="border-b border-border bg-muted/50 text-xs uppercase text-muted-foreground">
                      <tr>
                        {activeReport === 'kot-history' && (
                          <>
                            <th className="p-2.5">Order</th>
                            <th className="p-2.5">Type</th>
                            <th className="p-2.5">Items</th>
                            <th className="p-2.5">Bill</th>
                            <th className="p-2.5">Duration</th>
                            <th className="p-2.5">Status</th>
                          </>
                        )}
                        {activeReport === 'hsn-summary' && (
                          <>
                            <th className="p-2.5">HSN/SAC</th>
                            <th className="p-2.5">Qty</th>
                            <th className="p-2.5">Taxable</th>
                            <th className="p-2.5">CGST</th>
                            <th className="p-2.5">SGST</th>
                            <th className="p-2.5">Invoice Total</th>
                          </>
                        )}
                        {activeReport === 'fcr' && (
                          <>
                            <th className="p-2.5">Item</th>
                            <th className="p-2.5">Qty</th>
                            <th className="p-2.5">Sales</th>
                            <th className="p-2.5">Recipe Cost</th>
                            <th className="p-2.5">Margin</th>
                            <th className="p-2.5">FCR %</th>
                          </>
                        )}
                        {activeReport === 'reprint-audit' && (
                          <>
                            <th className="p-2.5">Order ID</th>
                            <th className="p-2.5">Action</th>
                            <th className="p-2.5">Staff</th>
                            <th className="p-2.5">Timestamp</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((r, i) => (
                        <tr key={String(r.id || r.hsnCode || r.itemName || i)}>
                          {activeReport === 'kot-history' && (
                            <>
                              <td className="p-2.5 font-medium">{String(r.orderNumber || r.id)}</td>
                              <td className="p-2.5 capitalize">{String(r.type || '')}</td>
                              <td className="max-w-[240px] truncate p-2.5 text-xs">
                                {String(r.itemsSummary || '-')}
                              </td>
                              <td className="p-2.5">
                                {r.billNumber ? String(r.billNumber) : 'Unbilled'}
                              </td>
                              <td className="p-2.5">
                                {r.durationMin != null ? `${r.durationMin} min` : '—'}
                              </td>
                              <td className="p-2.5 capitalize">{String(r.status || '')}</td>
                            </>
                          )}
                          {activeReport === 'hsn-summary' && (
                            <>
                              <td className="p-2.5 font-mono font-medium">{String(r.hsnCode)}</td>
                              <td className="p-2.5 tabular-nums">{String(r.totalQty)}</td>
                              <td className="p-2.5 tabular-nums">
                                {formatInr(Number(r.taxableValue))}
                              </td>
                              <td className="p-2.5 tabular-nums">{formatInr(Number(r.cgst))}</td>
                              <td className="p-2.5 tabular-nums">{formatInr(Number(r.sgst))}</td>
                              <td className="p-2.5 font-semibold tabular-nums">
                                {formatInr(Number(r.invoiceValue))}
                              </td>
                            </>
                          )}
                          {activeReport === 'fcr' && (
                            <>
                              <td className="p-2.5 font-medium">{String(r.itemName)}</td>
                              <td className="p-2.5 tabular-nums">{String(r.qtySold)}</td>
                              <td className="p-2.5 tabular-nums">
                                {formatInr(Number(r.salesValue))}
                              </td>
                              <td className="p-2.5 tabular-nums">
                                {formatInr(Number(r.theoreticalCost))}
                              </td>
                              <td className="p-2.5 tabular-nums">{formatInr(Number(r.margin))}</td>
                              <td className="p-2.5 font-semibold tabular-nums">
                                {String(r.foodCostPct)}%
                              </td>
                            </>
                          )}
                          {activeReport === 'reprint-audit' && (
                            <>
                              <td className="p-2.5 font-mono text-xs">{String(r.orderId || '')}</td>
                              <td className="p-2.5">{String(r.action || '')}</td>
                              <td className="p-2.5">{String(r.actorName || '')}</td>
                              <td className="p-2.5 text-xs">{String(r.createdAt || '')}</td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
