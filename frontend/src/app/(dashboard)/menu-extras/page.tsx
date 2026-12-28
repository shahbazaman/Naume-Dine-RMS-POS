'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  SlidersHorizontal,
  MessageSquareWarning,
  BookmarkPlus,
  Layers,
  Utensils,
} from 'lucide-react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

type Tab = 'meta' | 'groups' | 'prefs' | 'feedback' | 'quicklinks';

export default function MenuExtrasPage() {
  const [tab, setTab] = useState<Tab>('meta');
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [groups, setGroups] = useState<Array<Record<string, unknown>>>([]);
  const [prefs, setPrefs] = useState<Array<Record<string, unknown>>>([]);
  const [feedback, setFeedback] = useState<Array<Record<string, unknown>>>([]);
  const [quickLinks, setQuickLinks] = useState<Array<Record<string, unknown>>>([]);

  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [groupName, setGroupName] = useState('');
  const [kotPrefix, setKotPrefix] = useState('');
  const [prefType, setPrefType] = useState('item_note');
  const [prefLabel, setPrefLabel] = useState('');
  const [fbType, setFbType] = useState('feedback');
  const [fbName, setFbName] = useState('');
  const [fbPhone, setFbPhone] = useState('');
  const [fbComment, setFbComment] = useState('');
  const [qlLabel, setQlLabel] = useState('');
  const [qlHref, setQlHref] = useState('/insights');

  const load = useCallback(async () => {
    const [pRes, gRes, prRes, fRes, qRes] = await Promise.all([
      api.get('/suite/extras/product-meta'),
      api.get('/suite/extras/menu-groups'),
      api.get('/suite/extras/order-preferences'),
      api.get('/suite/extras/feedback'),
      api.get('/suite/extras/quick-links'),
    ]);
    setProducts(pRes.data);
    setGroups(gRes.data);
    setPrefs(prRes.data);
    setFeedback(fRes.data);
    setQuickLinks(qRes.data);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const saveMeta = async () => {
    if (!editing) return;
    await api.put(`/suite/extras/product-meta/${editing.product_id}`, editing);
    setEditing(null);
    void load();
  };

  return (
    <div className="space-y-4 p-1 sm:space-y-5 sm:p-3 md:p-5">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-semibold sm:text-xl">
          <SlidersHorizontal className="size-5 shrink-0 text-blue-600" /> Menu, Preferences,
          Feedback &amp; Quick Links
        </h1>
        <p className="text-sm text-muted-foreground">
          Item short codes, billing behaviour flags, menu groupings, order notes/allergens, masked
          guest feedback, and 5-slot pinned shortcuts.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['meta', 'Short Codes & Flags'],
            ['groups', 'Menu Groupings'],
            ['prefs', 'Order Preferences'],
            ['feedback', 'Feedback & Complaints'],
            ['quicklinks', 'Quick Links (max 5)'],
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

      {tab === 'meta' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Items Metadata ({products.length})</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="p-2">Item</th>
                    <th className="p-2">Short Code</th>
                    <th className="p-2">HSN/SAC</th>
                    <th className="p-2">Packing</th>
                    <th className="p-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {products.map((p) => (
                    <tr key={String(p.product_id)}>
                      <td className="p-2 font-medium">{String(p.name)}</td>
                      <td className="p-2 font-mono text-xs">{String(p.short_code || '—')}</td>
                      <td className="p-2 font-mono text-xs">{String(p.hsn_code || '—')}</td>
                      <td className="p-2 tabular-nums">₹{Number(p.packing_charge || 0)}</td>
                      <td className="p-2">
                        <Button size="sm" variant="outline" onClick={() => setEditing({ ...p })}>
                          Edit
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {editing ? String(editing.name) : 'Select an item'}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {!editing ? (
                <p className="text-muted-foreground">
                  Click Edit on any menu item to configure Short Code, SAP Code, Packing Charge,
                  Prep Time, and Billing Behaviour flags.
                </p>
              ) : (
                <>
                  <Input
                    value={String(editing.short_code || '')}
                    onChange={(e) => setEditing({ ...editing, short_code: e.target.value })}
                    placeholder="Short Code (e.g. BC)"
                  />
                  <Input
                    value={String(editing.hsn_code || '')}
                    onChange={(e) => setEditing({ ...editing, hsn_code: e.target.value })}
                    placeholder="HSN / SAC Code (e.g. 9963)"
                  />
                  <Input
                    value={String(editing.sap_code || '')}
                    onChange={(e) => setEditing({ ...editing, sap_code: e.target.value })}
                    placeholder="SAP Code (optional)"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      type="number"
                      value={String(editing.packing_charge ?? 0)}
                      onChange={(e) =>
                        setEditing({ ...editing, packing_charge: Number(e.target.value || 0) })
                      }
                      placeholder="Packing ₹"
                    />
                    <Input
                      type="number"
                      value={String(editing.min_prep_minutes ?? '')}
                      onChange={(e) => setEditing({ ...editing, min_prep_minutes: e.target.value })}
                      placeholder="Prep min"
                    />
                  </div>
                  <div className="space-y-1.5 rounded-lg border border-border p-3 text-xs">
                    <p className="font-semibold uppercase text-muted-foreground">
                      Billing Behaviour
                    </p>
                    {[
                      ['ignore_tax', 'Ignore Tax'],
                      ['ignore_discount', 'Ignore Discount'],
                      ['ignore_packing', 'Ignore Packing Charge'],
                      ['ask_quantity', 'Ask quantity at billing'],
                      ['ask_price', 'Ask price at billing'],
                    ].map(([k, lbl]) => (
                      <label key={k} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(editing[k])}
                          onChange={(e) =>
                            setEditing({ ...editing, [k]: e.target.checked ? 1 : 0 })
                          }
                        />
                        {lbl}
                      </label>
                    ))}
                  </div>
                  <Button className="w-full bg-blue-600 text-white" onClick={() => void saveMeta()}>
                    Save Item Metadata
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'groups' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="size-4 text-blue-600" /> Menu Groupings (Food / Beverage / Liquor)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="e.g. Food, Liquor, Bakery"
                className="w-full sm:max-w-xs"
              />
              <Input
                value={kotPrefix}
                onChange={(e) => setKotPrefix(e.target.value)}
                placeholder="KOT prefix (e.g. BAR)"
                className="w-full sm:max-w-xs"
              />
              <Button
                size="sm"
                onClick={() =>
                  void api
                    .post('/suite/extras/menu-groups', { name: groupName, kot_prefix: kotPrefix })
                    .then(() => {
                      setGroupName('');
                      setKotPrefix('');
                      void load();
                    })
                }
              >
                Add Group
              </Button>
            </div>
            <div className="divide-y divide-border text-sm">
              {groups.map((g) => (
                <div key={String(g.id)} className="flex justify-between py-2">
                  <span className="font-medium">{String(g.name)}</span>
                  <span className="font-mono text-xs text-muted-foreground">
                    Prefix: {String(g.kot_prefix || '—')}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'prefs' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Utensils className="size-4 text-blue-600" /> Order Preferences &amp; Allergens
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <select
                value={prefType}
                onChange={(e) => setPrefType(e.target.value)}
                className="h-9 rounded-lg border border-border bg-card px-2 text-sm"
              >
                <option value="item_note">Item Note</option>
                <option value="cooking_pref">Cooking Preference</option>
                <option value="order_note">Order Note</option>
                <option value="allergen">Allergen</option>
              </select>
              <Input
                value={prefLabel}
                onChange={(e) => setPrefLabel(e.target.value)}
                placeholder="e.g. Less spicy, Jain, Contains nuts"
                className="max-w-xs"
              />
              <Button
                size="sm"
                onClick={() =>
                  void api
                    .post('/suite/extras/order-preferences', {
                      pref_type: prefType,
                      label: prefLabel,
                    })
                    .then(() => {
                      setPrefLabel('');
                      void load();
                    })
                }
              >
                Add
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              {prefs.map((pr) => (
                <span
                  key={String(pr.id)}
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs"
                >
                  <span className="font-semibold capitalize">
                    {String(pr.pref_type).replace('_', ' ')}:
                  </span>{' '}
                  {String(pr.label)}
                  <button
                    type="button"
                    onClick={() =>
                      void api.delete(`/suite/extras/order-preferences/${pr.id}`).then(load)
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'feedback' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MessageSquareWarning className="size-4 text-blue-600" /> Customer Feedback &amp;
              Complaints
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-4">
              <select
                value={fbType}
                onChange={(e) => setFbType(e.target.value)}
                className="h-9 rounded-lg border border-border bg-card px-2 text-sm"
              >
                <option value="feedback">Feedback</option>
                <option value="complaint">Complaint</option>
                <option value="review">Rating / Review</option>
              </select>
              <Input
                value={fbName}
                onChange={(e) => setFbName(e.target.value)}
                placeholder="Customer name"
              />
              <Input
                value={fbPhone}
                onChange={(e) => setFbPhone(e.target.value)}
                placeholder="Phone (auto-masked)"
              />
              <Button
                size="sm"
                onClick={() =>
                  void api
                    .post('/suite/extras/feedback', {
                      feedback_type: fbType,
                      customer_name: fbName,
                      customer_phone: fbPhone,
                      comment: fbComment,
                    })
                    .then(() => {
                      setFbComment('');
                      setFbPhone('');
                      void load();
                    })
                }
              >
                Log Entry
              </Button>
              <Input
                value={fbComment}
                onChange={(e) => setFbComment(e.target.value)}
                placeholder="Feedback or complaint details..."
                className="sm:col-span-4"
              />
            </div>
            <div className="divide-y divide-border text-sm">
              {feedback.map((f) => (
                <div key={String(f.id)} className="py-2">
                  <div className="flex justify-between">
                    <span className="font-medium capitalize">
                      {String(f.feedback_type)} · {String(f.customer_name || 'Guest')}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {String(f.customer_phone_masked || '')}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{String(f.comment)}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'quicklinks' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BookmarkPlus className="size-4 text-blue-600" /> My Quick Links ({quickLinks.length}
              /5)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Input
                value={qlLabel}
                onChange={(e) => setQlLabel(e.target.value)}
                placeholder="Shortcut label"
                className="max-w-xs"
              />
              <select
                value={qlHref}
                onChange={(e) => setQlHref(e.target.value)}
                className="h-9 rounded-lg border border-border bg-card px-2 text-sm"
              >
                <option value="/insights">Sales Insights</option>
                <option value="/risk-analysis">Leakage Watch</option>
                <option value="/reports-hub">Report Hub</option>
                <option value="/discounts">Discounts &amp; Coupons</option>
                <option value="/procurement">Procurement</option>
                <option value="/finance-ops">Due &amp; Cash Ops</option>
                <option value="/accounting">Accounting &amp; Tally</option>
                <option value="/pos">POS Billing</option>
                <option value="/orders">Orders</option>
              </select>
              <Button
                size="sm"
                disabled={quickLinks.length >= 5}
                onClick={() =>
                  void api
                    .post('/suite/extras/quick-links', { label: qlLabel, href: qlHref })
                    .then(() => {
                      setQlLabel('');
                      void load();
                    })
                }
              >
                Pin Link
              </Button>
            </div>
            <div className="space-y-2 text-sm">
              {quickLinks.map((q) => (
                <div
                  key={String(q.id)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
                >
                  <span>
                    {String(q.label)}{' '}
                    <span className="font-mono text-xs text-muted-foreground">
                      {String(q.href)}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void api.delete(`/suite/extras/quick-links/${q.id}`).then(load)}
                  >
                    Unpin
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
