'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ChefHat, FolderOpen, LoaderCircle, PauseCircle, Printer, RotateCcw } from 'lucide-react';
import api from '@/lib/api';
import { printDraftCart } from '@/lib/print-draft';
import { useAuthStore } from '@/store/auth';
import { useCartStore } from '@/store/cart';
import { useHeldDraftsStore } from '@/store/held-drafts';
import { HeldOrdersDrawer } from '@/components/pos/HeldOrdersDrawer';

interface HoldOrderControlsProps {
  subtotal: number;
  taxAmount: number;
  total: number;
  disabled?: boolean;
}

export function HoldOrderControls({
  subtotal,
  taxAmount,
  total,
  disabled = false,
}: HoldOrderControlsProps) {
  const [busy, setBusy] = useState<'draft' | 'kot' | null>(null);
  const currentTenant = useAuthStore((s) => s.currentTenant);
  const itemCount = useCartStore((s) => s.items.length);
  const heldCount = useHeldDraftsStore((s) => s.counts.held);
  const activeDraftId = useHeldDraftsStore((s) => s.activeDraftId);
  const activeDraftRef = useHeldDraftsStore((s) => s.activeDraftRef);
  const activeOriginalOrderId = useHeldDraftsStore((s) => s.activeOriginalOrderId);
  const fetchDrafts = useHeldDraftsStore((s) => s.fetchDrafts);
  const saveDraft = useHeldDraftsStore((s) => s.saveDraft);
  const releaseDraft = useHeldDraftsStore((s) => s.releaseDraft);
  const setDrawerOpen = useHeldDraftsStore((s) => s.setDrawerOpen);

  useEffect(() => {
    void fetchDrafts({ status: 'held' }).catch(() => {});
  }, [fetchDrafts]);

  const buildPayload = (originalOrderId?: number | null) => {
    const cart = useCartStore.getState();
    return {
      id: activeDraftId,
      originalOrderId: originalOrderId ?? activeOriginalOrderId,
      orderType: cart.orderType,
      tableId: cart.tableId,
      customerId: cart.customerId,
      customer: cart.customer
        ? {
            id: cart.customer.id,
            name: cart.customer.name,
            phone: cart.customer.phone,
            country_code: cart.customer.country_code,
          }
        : null,
      guestCount: cart.guestCount,
      orderNotes: cart.orderNotes,
      deliveryAddress: cart.deliveryAddress,
      deliveryNote: cart.deliveryNote,
      onlinePlatform: cart.onlinePlatform,
      externalOrderId: cart.externalOrderId,
      items: cart.items,
      waivedChargeIds: [...cart.waivedChargeIds],
      optedInChargeIds: [...cart.optedInChargeIds],
      subtotal,
      taxAmount,
      total,
    };
  };

  const handleDraftHold = async () => {
    if (busy || itemCount === 0) return;
    setBusy('draft');
    try {
      const saved = await saveDraft(buildPayload());
      useCartStore.getState().clearCart();
      useHeldDraftsStore.getState().clearActiveDraft();
      toast.success(`Order held (${saved.referenceCode})`);
    } catch {
      toast.error('Could not hold order');
    } finally {
      setBusy(null);
    }
  };

  const handlePrintDraft = () => {
    const cart = useCartStore.getState();
    if (cart.items.length === 0) return;
    const ok = printDraftCart({
      storeName: currentTenant?.business_name || 'Chaaya Co',
      orderType: cart.orderType,
      tableId: cart.tableId,
      customer: cart.customer,
      items: cart.items,
      subtotal,
      chargesTotal: Math.max(0, total - subtotal),
      total,
      referenceCode: activeDraftRef,
      currencySymbol:
        (currentTenant?.currency || 'INR').toUpperCase() === 'INR'
          ? '₹'
          : `${currentTenant?.currency} `,
    });
    if (!ok) toast.error('Allow popups to print draft receipt');
  };

  const handleKitchenHold = async () => {
    if (busy || itemCount === 0) return;
    setBusy('kot');
    try {
      const cart = useCartStore.getState();
      let orderId = activeOriginalOrderId;
      if (!orderId) {
        const orderRes = await api.post<{ order?: { id: number } }>('/orders', {
          type: cart.orderType,
          table_id: cart.tableId,
          customer_id: cart.customerId,
          guest_count: cart.guestCount,
          notes: cart.orderNotes || undefined,
          delivery_address: cart.deliveryAddress || undefined,
          items: cart.items.map((item) => ({
            product_id: item.product.id,
            quantity: item.quantity,
            variant_id: item.variant?.id,
            addon_ids: item.addons.map((a) => a.id),
            special_instructions: item.special_instructions || undefined,
            ...(item.price_override ? { price_override: item.price_override } : {}),
          })),
        });
        orderId = orderRes.data?.order?.id ?? null;
      }
      const saved = await saveDraft(buildPayload(orderId));
      cart.clearCart();
      useHeldDraftsStore.getState().clearActiveDraft();
      toast.success(
        orderId
          ? `Sent to kitchen & held (${saved.referenceCode})`
          : `Order held (${saved.referenceCode})`,
      );
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Could not hold order for kitchen');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {activeDraftRef && (
        <div className="mb-1 flex items-center justify-between gap-2 rounded-lg border border-brand/30 bg-brand/10 px-2.5 py-1 text-[11px] font-medium text-brand">
          <span className="truncate">Resuming {activeDraftRef}</span>
          {activeDraftId && (
            <button
              type="button"
              onClick={() =>
                void releaseDraft(activeDraftId).then(() => useCartStore.getState().clearCart())
              }
              className="inline-flex shrink-0 items-center gap-0.5 font-semibold hover:underline"
            >
              <RotateCcw size={10} /> Release
            </button>
          )}
        </div>
      )}
      <div className="mb-1.5 grid grid-cols-4 gap-1 [@media(max-height:620px)]:hidden">
        <button
          type="button"
          disabled={disabled || busy !== null || itemCount === 0}
          onClick={() => void handleKitchenHold()}
          data-testid="pos-hold-kot-btn"
          title="Send to kitchen and hold payment"
          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-1.5 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
        >
          {busy === 'kot' ? (
            <LoaderCircle size={12} className="animate-spin" />
          ) : (
            <ChefHat size={12} />
          )}
          <span className="truncate">Hold Bill</span>
        </button>
        <button
          type="button"
          disabled={disabled || itemCount === 0}
          onClick={handlePrintDraft}
          data-testid="pos-print-draft-btn"
          title="Print draft bill without payment"
          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-border bg-card px-1.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
        >
          <Printer size={12} />
          <span className="truncate">Print Draft</span>
        </button>
        <button
          type="button"
          disabled={disabled || busy !== null || itemCount === 0}
          onClick={() => void handleDraftHold()}
          data-testid="pos-hold-draft-btn"
          title="Save draft without sending to kitchen"
          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-border bg-card px-1.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
        >
          {busy === 'draft' ? (
            <LoaderCircle size={12} className="animate-spin" />
          ) : (
            <PauseCircle size={12} />
          )}
          <span className="truncate">Draft</span>
        </button>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          data-testid="pos-open-held-orders-btn"
          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-brand/35 bg-brand/8 px-1.5 text-[11px] font-semibold text-brand transition-colors hover:bg-brand/15"
        >
          <FolderOpen size={12} />
          <span className="truncate">Held ({heldCount})</span>
        </button>
      </div>
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        data-testid="pos-floating-held-bills-btn"
        className="fixed bottom-14 end-[420px] z-20 hidden items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-xs font-bold text-white shadow-lg transition-transform hover:scale-[1.03] hover:bg-brand/95 xl:inline-flex"
      >
        <FolderOpen size={14} />
        <span>Held Bills ({heldCount})</span>
      </button>
      <HeldOrdersDrawer />
    </>
  );
}
