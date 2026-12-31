'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  ChefHat,
  Clock,
  CreditCard,
  LoaderCircle,
  PauseCircle,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Overlay } from '@/components/ui/overlay';
import api from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { useCartStore } from '@/store/cart';
import { useHeldDraftsStore, type HeldDraftOrder } from '@/store/held-drafts';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import PaymentModal from '@/components/pos/PaymentModal';
import type { Bill, Customer, Order } from '@/lib/types';

function formatStamp(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function HeldOrdersDrawer() {
  const fmt = useFormatCurrency();
  const currentTenant = useAuthStore((s) => s.currentTenant);
  const drawerOpen = useHeldDraftsStore((s) => s.drawerOpen);
  const setDrawerOpen = useHeldDraftsStore((s) => s.setDrawerOpen);
  const drafts = useHeldDraftsStore((s) => s.drafts);
  const counts = useHeldDraftsStore((s) => s.counts);
  const loading = useHeldDraftsStore((s) => s.loading);
  const fetchDrafts = useHeldDraftsStore((s) => s.fetchDrafts);
  const recallDraft = useHeldDraftsStore((s) => s.recallDraft);
  const completeDraft = useHeldDraftsStore((s) => s.completeDraft);
  const deleteDraft = useHeldDraftsStore((s) => s.deleteDraft);

  const [query, setQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusTab, setStatusTab] = useState<'held' | 'active_orders' | 'recalled'>('held');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [activeOrders, setActiveOrders] = useState<Order[]>([]);
  const [activeLoading, setActiveLoading] = useState(false);
  const [paying, setPaying] = useState<{
    bill: Bill;
    orderId: number;
    draftId?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    if (statusTab === 'active_orders') {
      const load = async () => {
        setActiveLoading(true);
        try {
          const res = await api.get<{ orders?: Order[] }>('/orders', { params: { per_page: 100 } });
          const rows = Array.isArray(res.data?.orders) ? res.data.orders : [];
          setActiveOrders(rows.filter((o) => o.status !== 'completed' && o.status !== 'cancelled'));
        } catch {
          toast.error('Could not load active orders');
        } finally {
          setActiveLoading(false);
        }
      };
      const timer = setTimeout(() => void load(), 0);
      return () => clearTimeout(timer);
    }
    const handle = setTimeout(() => {
      void fetchDrafts({ status: statusTab, date: dateFilter, q: query }).catch(() => {
        toast.error('Could not load held orders');
      });
    }, 150);
    return () => clearTimeout(handle);
  }, [drawerOpen, statusTab, dateFilter, query, fetchDrafts]);

  const closeModal = () => {
    setStatusTab('held');
    setConfirmDeleteId(null);
    setDrawerOpen(false);
  };

  const handlePayOrderDirect = async (orderId: number, draftId?: string | null) => {
    if (useCartStore.getState().items.length > 0) {
      toast.error('Hold, pay, or clear the current POS cart first before paying another bill');
      return;
    }
    if (busyId) return;
    const key = draftId || `order-${orderId}`;
    setBusyId(key);
    try {
      const res = await api.post<{ bill?: Bill }>('/bills/generate', { order_id: orderId });
      if (!res.data?.bill) {
        toast.error('Could not open bill for payment');
        return;
      }
      setDrawerOpen(false);
      setPaying({ bill: res.data.bill, orderId, draftId });
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Could not open payment screen');
    } finally {
      setBusyId(null);
    }
  };

  if (paying) {
    return (
      <PaymentModal
        bill={paying.bill}
        currency={currentTenant?.currency || 'INR'}
        onBillUpdate={(bill) => setPaying((prev) => (prev ? { ...prev, bill } : null))}
        onClose={() => setPaying(null)}
        onPaid={() => {
          const { draftId, orderId } = paying;
          setPaying(null);
          if (draftId) void completeDraft(draftId, orderId).catch(() => {});
          void fetchDrafts({ status: 'held' }).catch(() => {});
          toast.success('Payment completed');
        }}
      />
    );
  }

  if (!drawerOpen) return null;

  const filteredActive = activeOrders.filter((order) => {
    if (dateFilter && String(order.created_at || '').slice(0, 10) !== dateFilter) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    const hay = [
      order.order_number,
      String(order.id),
      order.customer?.name,
      order.customer?.phone,
      order.table?.name,
      ...(order.items || []).map((i) => i.product_name),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(needle);
  });

  const handleRecall = async (draft: HeldDraftOrder) => {
    if (busyId) return;
    const cart = useCartStore.getState();
    if (cart.items.length > 0) {
      toast.error('Hold or clear the current cart before recalling another order');
      return;
    }
    setBusyId(draft.id);
    try {
      const restored = await recallDraft(draft.id);
      cart.loadItems(
        restored.items,
        restored.tableId,
        restored.customerId,
        restored.guestCount,
        restored.orderNotes,
        restored.id,
        restored.waivedChargeIds,
        restored.optedInChargeIds,
      );
      if (
        ['dine_in', 'takeaway', 'delivery', 'online', 'drive_through'].includes(restored.orderType)
      ) {
        cart.setOrderType(
          restored.orderType as 'dine_in' | 'takeaway' | 'delivery' | 'online' | 'drive_through',
        );
      }
      if (restored.customer?.id || restored.customer?.phone) {
        cart.setCustomer(restored.customer as Customer);
      }
      if (restored.deliveryAddress) cart.setDeliveryAddress(restored.deliveryAddress);
      if (restored.deliveryNote) cart.setDeliveryNote(restored.deliveryNote);
      if (restored.onlinePlatform) cart.setOnlinePlatform(restored.onlinePlatform);
      if (restored.externalOrderId) cart.setExternalOrderId(restored.externalOrderId);
      closeModal();
      toast.success(`Recalled ${restored.referenceCode}`);
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Could not recall order');
      void fetchDrafts({ status: statusTab, date: dateFilter, q: query });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    try {
      await deleteDraft(id);
      setConfirmDeleteId(null);
      toast.success('Held order deleted & linked order cancelled');
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Could not delete held order');
    } finally {
      setBusyId(null);
    }
  };

  const isLoading = statusTab === 'active_orders' ? activeLoading : loading;

  return (
    <Overlay
      onEscape={closeModal}
      role="dialog"
      aria-modal="true"
      aria-label="Recall Bill and POS Orders"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-3 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="flex max-h-[88dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border bg-card px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand/12 text-brand">
              <PauseCircle size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight text-foreground">Recall Bill</h2>
              <p className="text-[11px] text-muted-foreground">
                View, recall to cart, or pay held and active orders right inside POS
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close recall bill"
            className="touch-target rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/25 px-4 py-2.5">
          <div className="flex rounded-lg border border-border bg-background p-0.5">
            <button
              type="button"
              onClick={() => setStatusTab('held')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                statusTab === 'held' ? 'bg-brand text-white shadow-xs' : 'text-muted-foreground'
              }`}
            >
              Held ({counts.held})
            </button>
            <button
              type="button"
              onClick={() => setStatusTab('active_orders')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                statusTab === 'active_orders'
                  ? 'bg-brand text-white shadow-xs'
                  : 'text-muted-foreground'
              }`}
            >
              Active Orders
            </button>
            <button
              type="button"
              onClick={() => setStatusTab('recalled')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                statusTab === 'recalled' ? 'bg-brand text-white shadow-xs' : 'text-muted-foreground'
              }`}
            >
              Recalled ({counts.recalled})
            </button>
          </div>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter by date"
            className="h-8 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="text-xs font-medium text-brand hover:underline"
            >
              All Dates
            </button>
          )}
          <div className="relative min-w-[200px] flex-1">
            <Search
              size={14}
              className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by customer, phone, ref, or items..."
              className="h-8 w-full rounded-lg border border-border bg-background ps-8 pe-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-brand focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {isLoading ? (
            <div className="flex items-center justify-center py-14 text-muted-foreground">
              <LoaderCircle size={22} className="animate-spin" />
            </div>
          ) : statusTab === 'active_orders' ? (
            filteredActive.length === 0 ? (
              <div className="py-14 text-center text-sm text-muted-foreground">
                No active open orders found
              </div>
            ) : (
              <table className="w-full min-w-[640px] border-collapse text-start text-xs">
                <thead className="sticky top-0 bg-muted/60 text-[11px] font-semibold uppercase text-muted-foreground backdrop-blur-sm">
                  <tr>
                    <th className="px-4 py-2.5 text-start">SL.No</th>
                    <th className="px-4 py-2.5 text-start">Order / Time</th>
                    <th className="px-4 py-2.5 text-start">Customer</th>
                    <th className="px-4 py-2.5 text-center">Items</th>
                    <th className="px-4 py-2.5 text-end">Total Amount</th>
                    <th className="px-4 py-2.5 text-end">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredActive.map((order, idx) => (
                    <tr key={order.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium text-muted-foreground">{idx + 1}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 font-mono font-semibold text-foreground">
                          {order.order_number || `#${order.id}`}
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase text-amber-700 dark:text-amber-300">
                            {order.status}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Clock size={10} /> {formatStamp(order.created_at)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">
                          {order.customer?.name || order.customer?.phone || 'Walk-in Customer'}
                        </div>
                        <div className="text-[11px] uppercase text-muted-foreground">
                          {order.type}
                          {order.table?.name ? ` · ${order.table.name}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center font-semibold tabular-nums text-foreground">
                        {order.items?.length || 0}
                      </td>
                      <td className="px-4 py-3 text-end text-sm font-bold tabular-nums text-foreground">
                        {fmt(Number(order.total) || 0)}
                      </td>
                      <td className="px-4 py-3 text-end">
                        <button
                          type="button"
                          disabled={busyId === `order-${order.id}`}
                          onClick={() => void handlePayOrderDirect(order.id)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand/90 disabled:opacity-50"
                        >
                          <CreditCard size={13} /> Pay
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : drafts.length === 0 ? (
            <div className="py-14 text-center text-sm text-muted-foreground">
              No {statusTab} bills found
            </div>
          ) : (
            <table className="w-full min-w-[640px] border-collapse text-start text-xs">
              <thead className="sticky top-0 bg-muted/60 text-[11px] font-semibold uppercase text-muted-foreground backdrop-blur-sm">
                <tr>
                  <th className="px-4 py-2.5 text-start">SL.No</th>
                  <th className="px-4 py-2.5 text-start">Held On</th>
                  <th className="px-4 py-2.5 text-start">Customer</th>
                  <th className="px-4 py-2.5 text-center">Items</th>
                  <th className="px-4 py-2.5 text-end">Total Amount</th>
                  <th className="px-4 py-2.5 text-end">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {drafts.map((draft, idx) => {
                  const isKitchen = Boolean(draft.originalOrderId);
                  return (
                    <tr key={draft.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium text-muted-foreground">{idx + 1}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                          <Clock size={11} className="text-muted-foreground" />
                          <span>{formatStamp(draft.heldAt)}</span>
                          {isKitchen && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              <ChefHat size={10} /> KOT
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                          {draft.referenceCode} · {draft.orderType.replace('_', ' ')}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">
                          {draft.customer?.name || draft.customer?.phone || 'Walk-in Customer'}
                        </div>
                        <div className="max-w-[200px] truncate text-[11px] text-muted-foreground">
                          {draft.items
                            .map((it) => `${it.quantity}× ${it.product?.name || 'Item'}`)
                            .join(', ')}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center font-semibold tabular-nums text-foreground">
                        {draft.itemCount}
                      </td>
                      <td className="px-4 py-3 text-end text-sm font-bold tabular-nums text-foreground">
                        {fmt(draft.total)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {confirmDeleteId === draft.id ? (
                            <button
                              type="button"
                              disabled={busyId === draft.id}
                              onClick={() => void handleDelete(draft.id)}
                              className="h-9 rounded-lg bg-destructive px-2.5 text-xs font-semibold text-white"
                            >
                              Delete?
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Delete ${draft.referenceCode}`}
                              title="Delete held bill"
                              onClick={() => setConfirmDeleteId(draft.id)}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/20"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                          {draft.status === 'held' && (
                            <button
                              type="button"
                              disabled={busyId === draft.id}
                              title="Reuse / Recall bill to cart"
                              aria-label={`Recall ${draft.referenceCode}`}
                              onClick={() => void handleRecall(draft)}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-brand/35 bg-brand/10 text-brand hover:bg-brand/20"
                            >
                              <RotateCcw size={15} />
                            </button>
                          )}
                          {isKitchen && draft.originalOrderId && (
                            <button
                              type="button"
                              disabled={busyId === draft.id}
                              title="Open payment directly"
                              onClick={() =>
                                void handlePayOrderDirect(draft.originalOrderId!, draft.id)
                              }
                              className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand/90 disabled:opacity-50"
                            >
                              <CreditCard size={13} /> Pay
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Overlay>
  );
}
