'use client';

import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Download, RefreshCw } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatInr } from '@/components/suite/SvgCharts';

interface Account {
  id: string;
  code: string;
  name: string;
  account_type: string;
  group_name: string;
}

export default function AccountingPage() {
  const [tab, setTab] = useState<'tb' | 'pnl' | 'bs' | 'journal' | 'coa'>('tb');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [journals, setJournals] = useState<Array<Record<string, unknown>>>([]);
  const [tb, setTb] = useState<{
    rows: Array<Record<string, unknown>>;
    totalDebit: number;
    totalCredit: number;
    balanced: boolean;
  } | null>(null);
  const [stmts, setStmts] = useState<{
    pnl: Record<string, unknown>;
    balanceSheet: Record<string, unknown>;
  } | null>(null);
  const [narration, setNarration] = useState('');
  const [debitAcct, setDebitAcct] = useState('acct-5400');
  const [creditAcct, setCreditAcct] = useState('acct-1000');
  const [amount, setAmount] = useState('');
  const [syncMsg, setSyncMsg] = useState('');

  const load = useCallback(async () => {
    const [aRes, jRes, tRes, sRes] = await Promise.all([
      api.get('/suite/accounting/accounts'),
      api.get('/suite/accounting/journals'),
      api.get('/suite/accounting/trial-balance'),
      api.get('/suite/accounting/statements'),
    ]);
    setAccounts(aRes.data);
    setJournals(jRes.data);
    setTb(tRes.data);
    setStmts(sRes.data);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const postJournal = async () => {
    const amt = Number(amount || 0);
    if (!narration.trim() || amt <= 0) return;
    await api.post('/suite/accounting/journals', {
      narration: narration.trim(),
      lines: [
        { account_id: debitAcct, debit: amt, credit: 0 },
        { account_id: creditAcct, debit: 0, credit: amt },
      ],
    });
    setNarration('');
    setAmount('');
    void load();
  };

  const syncToday = async () => {
    const res = await api.post('/suite/accounting/sync-pos-sales', {});
    setSyncMsg(
      res.data?.synced
        ? `Posted ${res.data.entry_number} (${formatInr(res.data.amount)})`
        : res.data?.message || 'Up to date',
    );
    void load();
  };

  const downloadTally = async () => {
    const res = await api.get('/suite/accounting/tally-xml', { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tally-vouchers.xml';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadGstr1 = async (format: 'json' | 'csv') => {
    const res = await api.get(`/suite/accounting/gstr1?format=${format}`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gstr1-summary.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 p-1 sm:space-y-5 sm:p-3 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold sm:text-xl">
            <BookOpen className="size-5 shrink-0 text-blue-600" /> Double-Entry Accounting &amp;
            Tally XML
          </h1>
          <p className="text-sm text-muted-foreground">
            Balanced journal ledger, Trial Balance, P&amp;L, Balance Sheet, and Tally Prime XML
            export.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void syncToday()}>
            <RefreshCw className="size-4" /> Sync Today&apos;s POS Sales
          </Button>
          <Button size="sm" className="bg-blue-600 text-white" onClick={() => void downloadTally()}>
            <Download className="size-4" /> Export Tally XML
          </Button>
          <Button variant="outline" size="sm" onClick={() => void downloadGstr1('json')}>
            <Download className="size-4" /> GSTR-1 JSON
          </Button>
          <Button variant="outline" size="sm" onClick={() => void downloadGstr1('csv')}>
            <Download className="size-4" /> GSTR-1 CSV
          </Button>
        </div>
      </div>
      {syncMsg && (
        <p className="rounded-lg bg-blue-500/10 px-3 py-2 text-xs text-blue-700 dark:text-blue-300">
          {syncMsg}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['tb', 'Trial Balance'],
            ['pnl', 'Profit & Loss'],
            ['bs', 'Balance Sheet'],
            ['journal', 'Journal Entry'],
            ['coa', 'Chart of Accounts'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${tab === id ? 'border-blue-600 bg-blue-500/10 text-blue-600' : 'border-border bg-card'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'tb' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base">
              <span>Trial Balance</span>
              <span className={`text-xs ${tb?.balanced ? 'text-emerald-600' : 'text-red-600'}`}>
                {tb?.balanced ? 'Balanced' : 'Unbalanced'}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-2">Code</th>
                  <th className="p-2">Account</th>
                  <th className="p-2">Debit</th>
                  <th className="p-2">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(tb?.rows || []).map((r) => (
                  <tr key={String(r.id)}>
                    <td className="p-2 font-mono">{String(r.code)}</td>
                    <td className="p-2">{String(r.name)}</td>
                    <td className="p-2 tabular-nums">{formatInr(Number(r.debit))}</td>
                    <td className="p-2 tabular-nums">{formatInr(Number(r.credit))}</td>
                  </tr>
                ))}
                <tr className="bg-muted/30 font-bold">
                  <td className="p-2" colSpan={2}>
                    Total
                  </td>
                  <td className="p-2 tabular-nums">{formatInr(tb?.totalDebit || 0)}</td>
                  <td className="p-2 tabular-nums">{formatInr(tb?.totalCredit || 0)}</td>
                </tr>
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {tab === 'pnl' && (
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Total Income</p>
              <p className="text-2xl font-bold tabular-nums text-emerald-600">
                {formatInr(Number(stmts?.pnl?.totalIncome || 0))}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Total Expenses</p>
              <p className="text-2xl font-bold tabular-nums text-red-600">
                {formatInr(Number(stmts?.pnl?.totalExpense || 0))}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Net Profit / Loss</p>
              <p className="text-2xl font-bold tabular-nums">
                {formatInr(Number(stmts?.pnl?.netProfit || 0))}
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'bs' && (
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Total Assets</p>
              <p className="text-2xl font-bold tabular-nums">
                {formatInr(Number(stmts?.balanceSheet?.totalAssets || 0))}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Total Liabilities</p>
              <p className="text-2xl font-bold tabular-nums">
                {formatInr(Number(stmts?.balanceSheet?.totalLiabilities || 0))}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <p className="text-xs text-muted-foreground">Total Equity (incl. P&amp;L)</p>
              <p className="text-2xl font-bold tabular-nums">
                {formatInr(Number(stmts?.balanceSheet?.totalEquity || 0))}
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'journal' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Post Balanced Journal Voucher</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-4">
              <Input
                value={narration}
                onChange={(e) => setNarration(e.target.value)}
                placeholder="Narration (e.g. LPG cylinder refill)"
                className="sm:col-span-2"
              />
              <Input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Amount ₹"
              />
              <Button className="bg-blue-600 text-white" onClick={() => void postJournal()}>
                Post Voucher
              </Button>
              <select
                value={debitAcct}
                onChange={(e) => setDebitAcct(e.target.value)}
                className="h-9 rounded-lg border border-border bg-card px-2 text-sm sm:col-span-2"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Dr: {a.code} — {a.name}
                  </option>
                ))}
              </select>
              <select
                value={creditAcct}
                onChange={(e) => setCreditAcct(e.target.value)}
                className="h-9 rounded-lg border border-border bg-card px-2 text-sm sm:col-span-2"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Cr: {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="divide-y divide-border text-sm">
              {journals.map((j) => (
                <div
                  key={String(j.id)}
                  className="flex flex-wrap items-start justify-between gap-2 py-2"
                >
                  <div>
                    <p className="font-medium">
                      {String(j.entry_number)} — {String(j.narration)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {String(j.entry_date)} · {String(j.source_type)}
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums">
                    {formatInr(Number(j.total_debit))}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'coa' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Chart of Accounts ({accounts.length})</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border text-sm">
            {accounts.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-1 py-2">
                <span>
                  <span className="mr-2 font-mono text-xs text-muted-foreground">{a.code}</span>
                  {a.name}
                </span>
                <span className="text-xs capitalize text-muted-foreground">
                  {a.account_type} · {a.group_name}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
