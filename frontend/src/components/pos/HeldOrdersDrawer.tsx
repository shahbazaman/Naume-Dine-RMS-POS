'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import {
  ChefHat,
  Clock,
  CreditCard,
  LoaderCircle,
  PauseCircle,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCartStore } from '@/store/cart';
import { useHeldDraftsStore, type HeldDraftOrder } from '@/store/held-drafts';
import { useFormatCurrency } from '@/hooks/useFormatCurrency';
import type { Customer } from '@/lib/types';

export function HeldOrdersDrawer() {
  const router = useRouter();
  const fmt = useFormatCurrency();
  const drawerOpen = useHeldDraftsStore((s) => s.drawerOpen);
  const setDrawerOpen = useHeldDraftsStore((s) => s.setDrawerOpen);
  const drafts = useHeldDraftsStore((s) => s.drafts);
  const counts = useHeldDraftsStore((s) => s.counts);
  const loading = useHeldDraftsStore((s) => s.loading);
  const fetchDrafts = useHeldDraftsStore((s) => s.fetchDrafts);
  const recallDraft = useHeldDraftsStore((s) => s.recallDraft);
  const deleteDraft = useHeldDraftsStore((s) => s.deleteDraft);

  const [query, setQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusTab, setStatusTab] = useState<'held' | 'recalled'>('held');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const handle = setTimeout(() => {
      void fetchDrafts({ status: statusTab, date: dateFilter, q: query }).catch(() => {
        toast.error('Could not load held orders');
      });
    }, 150);
    return () => clearTimeout(handle);
  }, [drawerOpen, statusTab, dateFilter, query, fetchDrafts]);

  if (!drawerOpen) return null;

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
      setDrawerOpen(false);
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
      toast.success('Held order removed');
    } catch {
      toast.error('Could not delete held order');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex justify-end bg-black/50 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Held Orders"
        className="flex h-full w-full max-w-md flex-col border-s border-border bg-background shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border bg-card px-4 py-3">
          <div className="flex items-center gap-2">
            <PauseCircle size={18} className="text-brand" />
            <h2 className="text-base font-bold text-foreground">Held Orders</h2>
            <span className="rounded-full bg-brand/15 px-2 py-0.5 text-xs font-semibold text-brand">
              {counts.held}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close held orders"
            className="touch-target rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-2 border-b border-border bg-card/60 p-3">
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ref, customer, phone, or item..."
              className="h-9 w-full rounded-lg border border-border bg-background ps-8 pe-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-brand focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <div className="flex flex-1 rounded-lg border border-border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setStatusTab('held')}
                className={`flex-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                  statusTab === 'held'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground'
                }`}
              >
                Held ({counts.held})
              </button>
              <button
                type="button"
                onClick={() => setStatusTab('recalled')}
                className={`flex-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                  statusTab === 'recalled'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground'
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
              className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
            />
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <LoaderCircle size={20} className="animate-spin" />
            </div>
          ) : drafts.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No {statusTab} orders found
            </div>
          ) : (
            drafts.map((draft) => {
              const custName = draft.customer?.name || draft.customer?.phone || 'Walk-in Customer';
              const isKitchen = Boolean(draft.originalOrderId);
              const heldLabel = draft.heldAt
                ? new Date(
                    draft.heldAt.includes('T')
                      ? draft.heldAt
                      : `${draft.heldAt.replace(' ', 'T')}Z`,
                  ).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '';
              return (
                <div
                  key={draft.id}
                  className="space-y-2 rounded-xl border border-border bg-card p-3 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-foreground">
                          {draft.referenceCode}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase text-muted-foreground">
                          {draft.orderType.replace('_', ' ')}
                        </span>
                        {isKitchen && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            <ChefHat size={10} /> KOT
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs font-medium text-foreground">
                        {custName}
                        {draft.customer?.phone && draft.customer?.name
                          ? ` · ${draft.customer.phone}`
                          : ''}
                      </p>
                      <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Clock size={10} /> {heldLabel}
                        {draft.createdByName ? ` · ${draft.createdByName}` : ''}
                      </p>
                    </div>
                    <div className="text-end">
                      <p className="text-sm font-bold tabular-nums text-foreground">
                        {fmt(draft.total)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">{draft.itemCount} items</p>
                    </div>
                  </div>
                  <div className="line-clamp-2 text-[11px] text-muted-foreground">
                    {draft.items
                      .map((it) => `${it.quantity}× ${it.product?.name || 'Item'}`)
                      .join(', ')}
                  </div>
                  <div className="flex items-center gap-1.5 pt-0.5">
                    {draft.status === 'held' && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === draft.id}
                        onClick={() => void handleRecall(draft)}
                        className="h-8 flex-1 rounded-lg bg-brand text-xs font-semibold text-white hover:bg-brand/90"
                      >
                        <Play size={12} className="me-1" /> Recall
                      </Button>
                    )}
                    {isKitchen && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setDrawerOpen(false);
                          router.push('/orders/');
                        }}
                        className="h-8 flex-1 rounded-lg text-xs font-semibold"
                      >
                        <CreditCard size={12} className="me-1" /> Pay
                      </Button>
                    )}
                    {confirmDeleteId === draft.id ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busyId === draft.id}
                        onClick={() => void handleDelete(draft.id)}
                        className="h-8 rounded-lg px-2.5 text-xs font-semibold"
                      >
                        Confirm
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${draft.referenceCode}`}
                        onClick={() => setConfirmDeleteId(draft.id)}
                        className="h-8 w-8 rounded-lg p-0 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 size={14} />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
