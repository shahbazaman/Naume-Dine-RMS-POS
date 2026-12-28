'use client';

import { useCallback, useEffect, useState } from 'react';
import { Banknote, HandCoins, ArrowLeftRight, Layers } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatInr } from '@/components/suite/SvgCharts';

const DENOMS = [500, 200, 100, 50, 20, 10, 5, 2, 1];

export default function FinanceOpsPage() {
  const [dues, setDues] = useState<Array<Record<string, unknown>>>([]);
  const [transfers, setTransfers] = useState<Array<Record<string, unknown>>>([]);
  const [subOrders, setSubOrders] = useState<Array<Record<string, unknown>>>([]);
  const [denoms, setDenoms] = useState<Array<Record<string, unknown>>>([]);

  const [dueName, setDueName] = useState('');
  const [dueAmt, setDueAmt] = useState('');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [opening, setOpening] = useState('0');
  const [cashBills, setCashBills] = useState('0');
  const [txType, setTxType] = useState<'withdrawal' | 'top_up'>('withdrawal');
  const [txCategory, setTxCategory] = useState('Owner Withdrawal');
  const [txAmount, setTxAmount] = useState('');
  const [sotName, setSotName] = useState('');

  const load = useCallback(async () => {
    const [dRes, tRes, sRes, nRes] = await Promise.all([
      api.get('/suite/finance-ops/due-payments'),
      api.get('/suite/finance-ops/cash-transfers'),
      api.get('/suite/finance-ops/sub-order-types'),
      api.get('/suite/finance-ops/denominations'),
    ]);
    setDues(dRes.data);
    setTransfers(tRes.data);
    setSubOrders(sRes.data);
    setDenoms(nRes.data);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const countedTotal = DENOMS.reduce((sum, d) => sum + d * Number(counts[String(d)] || 0), 0);
  const expectedClosing = Number(opening || 0) + Number(cashBills || 0);
  const missingAmount = expectedClosing - countedTotal;

  const saveDenom = async () => {
    const numericCounts = Object.fromEntries(
      DENOMS.map((d) => [String(d), Number(counts[String(d)] || 0)]),
    );
    await api.post('/suite/finance-ops/denominations', {
      opening_amount: Number(opening || 0),
      cash_bills_amount: Number(cashBills || 0),
      counts: numericCounts,
    });
    setCounts({});
    void load();
  };

  return (
    <div className="space-y-4 p-1 sm:space-y-5 sm:p-3 md:p-5">
      <div>
        <h1 className="text-lg font-semibold sm:text-xl">
          Due Payments, Cash Denominations &amp; Sub-Orders
        </h1>
        <p className="text-sm text-muted-foreground">
          Party credit ledger, note/coin drawer calculator, cash withdrawals/top-ups, and sub-order
          types.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Banknote className="size-4 text-blue-600" /> Cash Denomination Calculator
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-muted-foreground">Opening Float (₹)</label>
                <Input type="number" value={opening} onChange={(e) => setOpening(e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Cash Bills (₹)</label>
                <Input
                  type="number"
                  value={cashBills}
                  onChange={(e) => setCashBills(e.target.value)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {DENOMS.map((d) => (
                <div
                  key={d}
                  className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs"
                >
                  <span className="w-10 font-mono font-semibold">₹{d}</span>
                  <Input
                    type="number"
                    min="0"
                    value={counts[String(d)] || ''}
                    onChange={(e) => setCounts((p) => ({ ...p, [String(d)]: e.target.value }))}
                    className="h-7 px-2"
                    placeholder="0"
                  />
                </div>
              ))}
            </div>
            <div className="rounded-lg bg-muted/50 p-3 text-sm">
              <div className="flex justify-between">
                <span>Expected Closing</span>
                <span className="font-semibold tabular-nums">{formatInr(expectedClosing)}</span>
              </div>
              <div className="flex justify-between">
                <span>Counted Cash</span>
                <span className="font-semibold tabular-nums">{formatInr(countedTotal)}</span>
              </div>
              <div className="mt-1 flex justify-between border-t border-border pt-1 font-bold">
                <span>Missing Amount</span>
                <span
                  className={`tabular-nums ${missingAmount > 0 ? 'text-red-600' : 'text-emerald-600'}`}
                >
                  {formatInr(missingAmount)}
                </span>
              </div>
            </div>
            <Button
              size="sm"
              className="w-full bg-blue-600 text-white"
              onClick={() => void saveDenom()}
            >
              Save Denomination Log
            </Button>
            {denoms.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Last saved: {String(denoms[0].business_date)} · Counted{' '}
                {formatInr(Number(denoms[0].counted_total))}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <HandCoins className="size-4 text-blue-600" /> Due Payment Ledger
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={dueName}
                onChange={(e) => setDueName(e.target.value)}
                placeholder="Customer / Party name"
                className="min-w-0 flex-1"
              />
              <div className="flex gap-2">
                <Input
                  type="number"
                  value={dueAmt}
                  onChange={(e) => setDueAmt(e.target.value)}
                  placeholder="Amount ₹"
                  className="min-w-0 flex-1 sm:w-28 sm:flex-none"
                />
                <Button
                  size="sm"
                  className="shrink-0"
                  onClick={() =>
                    void api
                      .post('/suite/finance-ops/due-payments', {
                        customer_name: dueName,
                        total_due: Number(dueAmt),
                      })
                      .then(() => {
                        setDueName('');
                        setDueAmt('');
                        void load();
                      })
                  }
                >
                  Add
                </Button>
              </div>
            </div>
            <div className="divide-y divide-border text-sm">
              {dues.map((d) => (
                <div
                  key={String(d.id)}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div>
                    <p className="font-medium">{String(d.customer_name)}</p>
                    <p className="text-xs text-muted-foreground">
                      Balance: {formatInr(Number(d.balance))} · {String(d.status)}
                    </p>
                  </div>
                  {Number(d.balance) > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void api
                          .post(`/suite/finance-ops/due-payments/${d.id}/settle`, {
                            amount: Number(d.balance),
                            method: 'cash',
                          })
                          .then(load)
                      }
                    >
                      Settle
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ArrowLeftRight className="size-4 text-blue-600" /> Withdrawals &amp; Cash Top-Ups
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <select
                value={txType}
                onChange={(e) => setTxType(e.target.value as 'withdrawal' | 'top_up')}
                className="h-9 w-full rounded-lg border border-border bg-card px-2 text-sm sm:w-auto"
              >
                <option value="withdrawal">Withdrawal</option>
                <option value="top_up">Cash Top-Up</option>
              </select>
              <Input
                value={txCategory}
                onChange={(e) => setTxCategory(e.target.value)}
                placeholder="Category"
                className="min-w-0 flex-1 sm:min-w-[140px]"
              />
              <div className="flex gap-2">
                <Input
                  type="number"
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  placeholder="₹"
                  className="min-w-0 flex-1 sm:w-24 sm:flex-none"
                />
                <Button
                  size="sm"
                  className="shrink-0"
                  onClick={() =>
                    void api
                      .post('/suite/finance-ops/cash-transfers', {
                        transfer_type: txType,
                        category: txCategory,
                        amount: Number(txAmount),
                      })
                      .then(() => {
                        setTxAmount('');
                        void load();
                      })
                  }
                >
                  Save
                </Button>
              </div>
            </div>
            <div className="divide-y divide-border text-sm">
              {transfers.map((t) => (
                <div key={String(t.id)} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>
                    {String(t.category)}{' '}
                    <span className="text-xs text-muted-foreground">
                      ({String(t.transfer_type)})
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">{formatInr(Number(t.amount))}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="size-4 text-blue-600" /> Sub-Order Types
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={sotName}
                onChange={(e) => setSotName(e.target.value)}
                placeholder="e.g. AC Hall, Garden, Bar"
                className="min-w-0 flex-1"
              />
              <Button
                size="sm"
                className="shrink-0"
                onClick={() =>
                  void api
                    .post('/suite/finance-ops/sub-order-types', {
                      name: sotName,
                      parent_type: 'dine_in',
                    })
                    .then(() => {
                      setSotName('');
                      void load();
                    })
                }
              >
                Add
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              {subOrders.map((s) => (
                <button
                  key={String(s.id)}
                  type="button"
                  onClick={() =>
                    void api.patch(`/suite/finance-ops/sub-order-types/${s.id}/toggle`).then(load)
                  }
                  className={`rounded-full border px-3 py-1 text-xs ${s.is_active ? 'border-blue-600 bg-blue-500/10 text-blue-600' : 'border-border text-muted-foreground line-through'}`}
                >
                  {String(s.name)}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
