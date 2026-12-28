'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, Copy, Trash2, Tag, Ticket } from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface Coupon {
  id: string;
  code: string;
  max_uses: number | null;
  used_count: number;
}

interface DiscountRule {
  id: string;
  name: string;
  discount_type: string;
  value: number;
  trigger_type: string;
  channels_json: string;
  apply_base: string;
  scope_type: string;
  max_discount_amount: number | null;
  from_date: string | null;
  to_date: string | null;
  from_time: string | null;
  to_time: string | null;
  description: string | null;
  terms: string | null;
  is_active: number;
  is_draft: number;
  coupons: Coupon[];
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function DiscountsPage() {
  const [rules, setRules] = useState<DiscountRule[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [couponCode, setCouponCode] = useState('');

  // Wizard form
  const [name, setName] = useState('');
  const [discountType, setDiscountType] = useState('percentage');
  const [value, setValue] = useState('10');
  const [triggerType, setTriggerType] = useState('automatic');
  const [channels, setChannels] = useState<string[]>(['dine_in', 'takeaway', 'delivery']);
  const [applyBase, setApplyBase] = useState('core');
  const [scopeType, setScopeType] = useState('all');
  const [maxCap, setMaxCap] = useState('');
  const [days, setDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [fromTime, setFromTime] = useState('');
  const [toTime, setToTime] = useState('');
  const [description, setDescription] = useState('');
  const [terms, setTerms] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/suite/discounts');
      setRules(res.data || []);
      if (!selectedId && res.data?.[0]?.id) setSelectedId(res.data[0].id);
    } catch {
      // ignore
    }
  }, [selectedId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const toggleArr = <T,>(arr: T[], item: T) =>
    arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];

  const saveRule = async (activate: boolean) => {
    if (!name.trim()) return;
    await api.post('/suite/discounts', {
      name: name.trim(),
      discount_type: discountType,
      value: Number(value || 0),
      trigger_type: triggerType,
      channels,
      apply_base: applyBase,
      scope_type: scopeType,
      max_discount_amount: maxCap ? Number(maxCap) : null,
      days,
      from_date: fromDate || null,
      to_date: toDate || null,
      from_time: fromTime || null,
      to_time: toTime || null,
      description: description || null,
      terms: terms || null,
      is_active: activate,
      is_draft: !activate,
    });
    setWizardOpen(false);
    setStep(1);
    setName('');
    void load();
  };

  const selected = rules.find((r) => r.id === selectedId) || rules[0];

  const addCoupon = async () => {
    if (!selected || !couponCode.trim()) return;
    await api.post(`/suite/discounts/${selected.id}/coupons`, { code: couponCode.trim() });
    setCouponCode('');
    void load();
  };

  return (
    <div className="space-y-4 p-1 sm:space-y-5 sm:p-3 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold sm:text-xl">
            <Tag className="size-5 shrink-0 text-blue-600" /> Smart Discounts &amp; Coupons
          </h1>
          <p className="text-sm text-muted-foreground">
            Master-detail rule builder with 3-step wizard and coupon codes.
          </p>
        </div>
        <Button
          className="bg-blue-600 text-white hover:bg-blue-700"
          onClick={() => {
            setWizardOpen(!wizardOpen);
            setStep(1);
          }}
        >
          <Plus className="size-4" /> {wizardOpen ? 'Close Wizard' : 'Create Discount'}
        </Button>
      </div>

      {wizardOpen && (
        <Card className="border-blue-500/40">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {[
                { n: 1 as const, label: '1. Discount Details' },
                { n: 2 as const, label: '2. Amount & Items' },
                { n: 3 as const, label: '3. Validity' },
              ].map((s) => (
                <button
                  key={s.n}
                  type="button"
                  onClick={() => setStep(s.n)}
                  className={`rounded-full px-3 py-1 font-medium ${step === s.n ? 'bg-blue-600 text-white' : 'bg-muted text-muted-foreground'}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {step === 1 && (
              <div className="space-y-4">
                <div>
                  <label className="text-xs font-medium">Discount Name *</label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Weekend Happy Hour 20%"
                    className="mt-1"
                  />
                </div>
                <div className="grid gap-2 sm:grid-cols-4">
                  {[
                    { id: 'percentage', label: 'Percentage (%)' },
                    { id: 'fixed', label: 'Fixed Amount (₹)' },
                    { id: 'bogo', label: 'BOGO' },
                    { id: 'flat_price', label: 'Flat Price' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDiscountType(t.id)}
                      className={`rounded-lg border p-3 text-sm font-medium ${discountType === t.id ? 'border-blue-600 bg-blue-500/10 text-blue-600' : 'border-border'}`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={triggerType === 'automatic'}
                      onChange={() => setTriggerType('automatic')}
                    />{' '}
                    Automatic
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={triggerType === 'coupon'}
                      onChange={() => setTriggerType('coupon')}
                    />{' '}
                    Coupon Required
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={applyBase === 'core'}
                      onChange={() => setApplyBase('core')}
                    />{' '}
                    Add on Core
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={applyBase === 'total'}
                      onChange={() => setApplyBase('total')}
                    />{' '}
                    Add on Total
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['dine_in', 'takeaway', 'delivery'] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setChannels(toggleArr(channels, c))}
                      className={`rounded-full border px-3 py-1 text-xs capitalize ${channels.includes(c) ? 'border-blue-600 bg-blue-500/10 text-blue-600' : 'border-border'}`}
                    >
                      {c.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {step === 2 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {['10', '20', '30', '40'].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setValue(pct)}
                      className={`rounded-lg border px-3 py-1.5 text-sm ${value === pct ? 'border-blue-600 bg-blue-500/10 text-blue-600' : 'border-border'}`}
                    >
                      {pct}
                      {discountType === 'percentage' ? '%' : '₹'}
                    </button>
                  ))}
                  <Input
                    type="number"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    className="w-28"
                    placeholder="Custom"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium">Scope</label>
                    <select
                      value={scopeType}
                      onChange={(e) => setScopeType(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-border bg-card px-3 text-sm"
                    >
                      <option value="all">Any Item (Entire Menu)</option>
                      <option value="categories">Specific Categories</option>
                      <option value="items">Specific Items</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-medium">Max Discount Cap (₹, optional)</label>
                    <Input
                      type="number"
                      value={maxCap}
                      onChange={(e) => setMaxCap(e.target.value)}
                      placeholder="Leave blank for no limit"
                      className="mt-1"
                    />
                  </div>
                </div>
              </div>
            )}
            {step === 3 && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-1.5">
                  {DAYS.map((d, i) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDays(toggleArr(days, i))}
                      className={`rounded-md border px-2.5 py-1 text-xs ${days.includes(i) ? 'border-blue-600 bg-blue-500/10 text-blue-600' : 'border-border'}`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                  />
                  <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
                  <Input
                    type="time"
                    value={fromTime}
                    onChange={(e) => setFromTime(e.target.value)}
                  />
                  <Input type="time" value={toTime} onChange={(e) => setToTime(e.target.value)} />
                </div>
                <Input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Description (optional)"
                />
                <Input
                  value={terms}
                  onChange={(e) => setTerms(e.target.value)}
                  placeholder="Terms & Conditions (optional)"
                />
              </div>
            )}
            <div className="flex justify-between border-t border-border pt-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setStep(step === 1 ? 1 : ((step - 1) as 1 | 2))}
              >
                Back
              </Button>
              <div className="flex gap-2">
                {step < 3 ? (
                  <Button size="sm" onClick={() => setStep((step + 1) as 2 | 3)}>
                    Next
                  </Button>
                ) : (
                  <>
                    <Button variant="outline" size="sm" onClick={() => void saveRule(false)}>
                      Save Draft
                    </Button>
                    <Button
                      size="sm"
                      className="bg-blue-600 text-white hover:bg-blue-700"
                      onClick={() => void saveRule(true)}
                    >
                      Activate Discount
                    </Button>
                  </>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-2">
          {rules.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                No discounts yet. Create your first rule above.
              </CardContent>
            </Card>
          ) : (
            rules.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedId(r.id)}
                className={`w-full rounded-xl border p-3.5 text-left transition ${selected?.id === r.id ? 'border-blue-600 bg-blue-500/5' : 'border-border bg-card hover:bg-muted/40'}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{r.name}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${r.is_active ? 'bg-emerald-500/15 text-emerald-700' : 'bg-muted text-muted-foreground'}`}
                  >
                    {r.is_active ? 'Active' : r.is_draft ? 'Draft' : 'Inactive'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground capitalize">
                  {r.discount_type.replace('_', ' ')} · {r.value}
                  {r.discount_type === 'percentage' ? '%' : '₹'} · {r.trigger_type}
                </p>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-2">
          {selected ? (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>{selected.name}</CardTitle>
                  <p className="text-xs text-muted-foreground capitalize">
                    {selected.discount_type.replace('_', ' ')} · Apply on {selected.apply_base} ·
                    Scope: {selected.scope_type}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void api.patch(`/suite/discounts/${selected.id}/toggle`).then(load)
                    }
                  >
                    {selected.is_active ? 'Deactivate' : 'Activate'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void api.post(`/suite/discounts/${selected.id}/duplicate`).then(load)
                    }
                  >
                    <Copy className="size-3.5" /> Duplicate
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void api.delete(`/suite/discounts/${selected.id}`).then(() => {
                        setSelectedId(null);
                        void load();
                      })
                    }
                  >
                    <Trash2 className="size-3.5 text-red-600" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3 text-sm">
                  <div className="rounded-lg bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">Value</p>
                    <p className="font-semibold">
                      {selected.value}
                      {selected.discount_type === 'percentage' ? '%' : '₹'}
                    </p>
                  </div>
                  <div className="rounded-lg bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">Max Cap</p>
                    <p className="font-semibold">
                      {selected.max_discount_amount
                        ? `₹${selected.max_discount_amount}`
                        : 'No limit'}
                    </p>
                  </div>
                  <div className="rounded-lg bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">Validity</p>
                    <p className="font-semibold">{selected.from_date || 'Lifetime'}</p>
                  </div>
                </div>

                <div className="border-t border-border pt-4">
                  <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                    <Ticket className="size-4 text-blue-600" /> Assigned Coupons
                  </h3>
                  <div className="flex gap-2">
                    <Input
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="e.g. WELCOME20"
                      className="max-w-xs"
                    />
                    <Button size="sm" onClick={() => void addCoupon()}>
                      Add Coupon
                    </Button>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(selected.coupons || []).map((c) => (
                      <span
                        key={c.id}
                        className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/50 px-3 py-1 font-mono text-xs"
                      >
                        {c.code}
                        <button
                          type="button"
                          onClick={() =>
                            void api.delete(`/suite/discounts/coupons/${c.id}`).then(load)
                          }
                          aria-label="Delete coupon"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                Select a discount rule to view details and coupons.
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
