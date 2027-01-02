'use client';

import { useCallback, useEffect, useState } from 'react';
import { Truck, CalendarCheck, Settings2 } from 'lucide-react';
import api from '@/lib/api';
import { LowStockPoCard } from '@/components/procurement/LowStockPoCard';
import { ExpiryBatchesPanel } from '@/components/inventory/ExpiryBatchesPanel';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatInr } from '@/components/suite/SvgCharts';

type Tab = 'closing' | 'vendors' | 'pos' | 'bills' | 'wastage' | 'settings';

export default function ProcurementPage() {
  const [tab, setTab] = useState<Tab>('closing');
  const [closing, setClosing] = useState<{
    month: string;
    accuracyPct: number;
    updatedDays: number[];
    daysElapsed: number;
    entries: Array<Record<string, unknown>>;
  } | null>(null);
  const [vendors, setVendors] = useState<Array<Record<string, unknown>>>([]);
  const [pos, setPos] = useState<Array<Record<string, unknown>>>([]);
  const [bills, setBills] = useState<Array<Record<string, unknown>>>([]);
  const [wastage, setWastage] = useState<Array<Record<string, unknown>>>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});

  // Compact forms
  const [closingItem, setClosingItem] = useState('');
  const [closingQty, setClosingQty] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [vendorGstin, setVendorGstin] = useState('');
  const [billNo, setBillNo] = useState('');
  const [billVendor, setBillVendor] = useState('');
  const [billItem, setBillItem] = useState('');
  const [billQty, setBillQty] = useState('1');
  const [billPrice, setBillPrice] = useState('0');
  const [billCgst, setBillCgst] = useState('2.5');
  const [billSgst, setBillSgst] = useState('2.5');
  const [billIgst, setBillIgst] = useState('0');
  const [wasteItem, setWasteItem] = useState('');
  const [wasteQty, setWasteQty] = useState('1');
  const [wasteReason, setWasteReason] = useState('Spoilage');

  const loadAll = useCallback(async () => {
    const [cRes, vRes, pRes, bRes, wRes, sRes] = await Promise.all([
      api.get('/suite/procurement/daily-closings'),
      api.get('/suite/procurement/vendors'),
      api.get('/suite/procurement/purchase-orders'),
      api.get('/suite/procurement/purchase-bills'),
      api.get('/suite/procurement/wastage'),
      api.get('/suite/procurement/settings'),
    ]);
    setClosing(cRes.data);
    setVendors(vRes.data);
    setPos(pRes.data);
    setBills(bRes.data);
    setWastage(wRes.data);
    setSettings(sRes.data);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  const addClosing = async () => {
    if (!closingItem.trim()) return;
    await api.post('/suite/procurement/daily-closings', {
      item_name: closingItem.trim(),
      closing_qty: Number(closingQty || 0),
      expected_qty: Number(closingQty || 0),
    });
    setClosingItem('');
    setClosingQty('');
    void loadAll();
  };

  const addVendor = async () => {
    if (!vendorName.trim()) return;
    await api.post('/suite/procurement/vendors', {
      name: vendorName.trim(),
      gstin: vendorGstin.trim() || null,
    });
    setVendorName('');
    setVendorGstin('');
    void loadAll();
  };

  const addBill = async () => {
    if (!billItem.trim()) return;
    await api.post('/suite/procurement/purchase-bills', {
      bill_number: billNo.trim() || undefined,
      vendor_name: billVendor.trim() || 'Direct Vendor',
      items: [
        {
          item_name: billItem.trim(),
          quantity: Number(billQty || 1),
          unit_price: Number(billPrice || 0),
          cgst_pct: Number(billCgst || 0),
          sgst_pct: Number(billSgst || 0),
          igst_pct: Number(billIgst || 0),
        },
      ],
    });
    setBillNo('');
    setBillItem('');
    setBillPrice('0');
    void loadAll();
  };

  const addWastage = async () => {
    if (!wasteItem.trim()) return;
    await api.post('/suite/procurement/wastage', {
      item_name: wasteItem.trim(),
      quantity: Number(wasteQty || 1),
      reason: wasteReason,
    });
    setWasteItem('');
    void loadAll();
  };

  const saveSettings = async () => {
    await api.put('/suite/procurement/settings', settings);
  };

  return (
    <div className="space-y-4 p-1 sm:space-y-5 sm:p-3 md:p-5">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-semibold sm:text-xl">
          <Truck className="size-5 shrink-0 text-blue-600" /> Procurement &amp; Daily Stock Closing
        </h1>
        <p className="text-sm text-muted-foreground">
          1–31 stock closing tracker, vendors, POs, GST purchase bills (CGST/SGST/IGST), wastage,
          and inventory rules.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['closing', 'Stock Closing (1–31)'],
            ['vendors', 'Vendors'],
            ['pos', 'Purchase Orders'],
            ['bills', 'Purchase Bills (GST)'],
            ['wastage', 'Wastage Log'],
            ['settings', 'Inventory Settings'],
          ] as Array<[Tab, string]>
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

      {tab === 'closing' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base">
              <span className="flex items-center gap-2">
                <CalendarCheck className="size-4 text-blue-600" /> Monthly Closing Accuracy (
                {closing?.month})
              </span>
              <span className="text-sm font-bold text-blue-600">{closing?.accuracyPct || 0}%</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-blue-600"
                style={{ width: `${closing?.accuracyPct || 0}%` }}
              />
            </div>
            <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-7 md:grid-cols-11">
              {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
                const updated = closing?.updatedDays?.includes(day);
                const missed = day <= (closing?.daysElapsed || 0) && !updated;
                return (
                  <div
                    key={day}
                    className={`rounded-md border p-2 text-center text-xs font-medium ${updated ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700' : missed ? 'border-red-400/50 bg-red-500/10 text-red-600' : 'border-border text-muted-foreground'}`}
                  >
                    {day}
                  </div>
                );
              })}
            </div>
            <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:flex-wrap">
              <Input
                value={closingItem}
                onChange={(e) => setClosingItem(e.target.value)}
                placeholder="Raw material name"
                className="w-full sm:max-w-xs"
              />
              <div className="flex gap-2">
                <Input
                  type="number"
                  value={closingQty}
                  onChange={(e) => setClosingQty(e.target.value)}
                  placeholder="Closing qty"
                  className="min-w-0 flex-1 sm:w-32 sm:flex-none"
                />
                <Button
                  size="sm"
                  className="shrink-0 bg-blue-600 text-white"
                  onClick={() => void addClosing()}
                >
                  Log Closing
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'vendors' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Vendors &amp; Suppliers</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Input
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                placeholder="Vendor name"
                className="w-full sm:max-w-xs"
              />
              <Input
                value={vendorGstin}
                onChange={(e) => setVendorGstin(e.target.value)}
                placeholder="GSTIN (optional)"
                className="w-full sm:max-w-xs"
              />
              <Button
                size="sm"
                className="bg-blue-600 text-white sm:w-auto"
                onClick={() => void addVendor()}
              >
                Add Vendor
              </Button>
            </div>
            <div className="divide-y divide-border text-sm">
              {vendors.map((v) => (
                <div key={String(v.id)} className="flex items-center justify-between py-2">
                  <div>
                    <p className="font-medium">{String(v.name)}</p>
                    <p className="text-xs text-muted-foreground">{String(v.gstin || 'No GSTIN')}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void api.delete(`/suite/procurement/vendors/${v.id}`).then(loadAll)
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'pos' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Purchase Orders ({pos.length})</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {pos.length === 0
              ? 'No purchase orders yet. Use Purchase Bills to record direct GST invoices.'
              : pos.map((p) => (
                  <div
                    key={String(p.id)}
                    className="flex justify-between border-b border-border py-2"
                  >
                    <span className="font-medium text-foreground">{String(p.po_number)}</span>
                    <span>
                      {formatInr(Number(p.total_amount || 0))} · {String(p.status)}
                    </span>
                  </div>
                ))}
          </CardContent>
        </Card>
      )}

      {tab === 'bills' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add GST Purchase Bill</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-4">
              <Input
                value={billNo}
                onChange={(e) => setBillNo(e.target.value)}
                placeholder="Invoice # (auto)"
              />
              <Input
                value={billVendor}
                onChange={(e) => setBillVendor(e.target.value)}
                placeholder="Vendor name"
              />
              <Input
                value={billItem}
                onChange={(e) => setBillItem(e.target.value)}
                placeholder="Item name"
              />
              <Input
                type="number"
                value={billQty}
                onChange={(e) => setBillQty(e.target.value)}
                placeholder="Qty"
              />
              <Input
                type="number"
                value={billPrice}
                onChange={(e) => setBillPrice(e.target.value)}
                placeholder="Unit Price"
              />
              <Input
                type="number"
                value={billCgst}
                onChange={(e) => setBillCgst(e.target.value)}
                placeholder="CGST %"
              />
              <Input
                type="number"
                value={billSgst}
                onChange={(e) => setBillSgst(e.target.value)}
                placeholder="SGST %"
              />
              <Input
                type="number"
                value={billIgst}
                onChange={(e) => setBillIgst(e.target.value)}
                placeholder="IGST %"
              />
            </div>
            <Button size="sm" className="bg-blue-600 text-white" onClick={() => void addBill()}>
              Save Purchase Bill
            </Button>
            <div className="overflow-x-auto border-t border-border pt-3">
              <table className="w-full min-w-[600px] text-left text-sm">
                <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="p-2">Bill #</th>
                    <th className="p-2">Vendor</th>
                    <th className="p-2">Subtotal</th>
                    <th className="p-2">CGST</th>
                    <th className="p-2">SGST</th>
                    <th className="p-2">IGST</th>
                    <th className="p-2">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {bills.map((b) => (
                    <tr key={String(b.id)}>
                      <td className="p-2 font-medium">{String(b.bill_number)}</td>
                      <td className="p-2">{String(b.vendor_name || '-')}</td>
                      <td className="p-2 tabular-nums">{formatInr(Number(b.subtotal))}</td>
                      <td className="p-2 tabular-nums">{formatInr(Number(b.cgst_amount))}</td>
                      <td className="p-2 tabular-nums">{formatInr(Number(b.sgst_amount))}</td>
                      <td className="p-2 tabular-nums">{formatInr(Number(b.igst_amount))}</td>
                      <td className="p-2 font-semibold tabular-nums">
                        {formatInr(Number(b.total_amount))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'wastage' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Wastage &amp; Spoilage Log</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Input
                value={wasteItem}
                onChange={(e) => setWasteItem(e.target.value)}
                placeholder="Item name"
                className="w-full sm:max-w-xs"
              />
              <Input
                type="number"
                value={wasteQty}
                onChange={(e) => setWasteQty(e.target.value)}
                placeholder="Qty"
                className="w-full sm:w-24"
              />
              <Input
                value={wasteReason}
                onChange={(e) => setWasteReason(e.target.value)}
                placeholder="Reason"
                className="w-full sm:max-w-xs"
              />
              <Button
                size="sm"
                className="bg-blue-600 text-white"
                onClick={() => void addWastage()}
              >
                Log Wastage
              </Button>
            </div>
            <div className="divide-y divide-border text-sm">
              {wastage.map((w) => (
                <div key={String(w.id)} className="flex justify-between py-2">
                  <span>
                    {String(w.item_name)} ({String(w.quantity)} {String(w.unit)})
                  </span>
                  <span className="text-muted-foreground">
                    {String(w.reason || '')} · {String(w.logged_date)}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'settings' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Settings2 className="size-4 text-blue-600" /> Inventory Rules
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              {Object.entries(settings).map(([k, v]) => (
                <div
                  key={k}
                  className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="break-all font-mono text-xs">{k}</span>
                  <Input
                    value={v}
                    onChange={(e) => setSettings((prev) => ({ ...prev, [k]: e.target.value }))}
                    className="w-full sm:w-40"
                  />
                </div>
              ))}
            </div>
            <Button
              size="sm"
              className="bg-blue-600 text-white"
              onClick={() => void saveSettings()}
            >
              Save Inventory Settings
            </Button>
          </CardContent>
        </Card>
      )}
      <LowStockPoCard />
      <ExpiryBatchesPanel />
    </div>
  );
}
