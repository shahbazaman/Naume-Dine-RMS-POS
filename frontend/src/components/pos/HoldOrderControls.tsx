'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ChefHat, FolderOpen, LoaderCircle, Printer, RotateCcw } from 'lucide-react';
import api from '@/lib/api';
import { cartLineUnitPrice } from '@/lib/cart-price';
import { readDraftCustomerPhone } from '@/components/pos/OrderCustomerQuickBar';
import { syncRecalledOrderToKitchen } from '@/lib/pos-recall-checkout';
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
  const [busy, setBusy] = useState<'kot' | 'print' | null>(null);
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

  const handlePrintDraft = async () => {
    const cart = useCartStore.getState();
    if (busy || cart.items.length === 0) return;
    setBusy('print');
    try {
      const draftPhone = cart.customer?.phone || readDraftCustomerPhone() || '';
      const res = await api.post<{ success?: boolean; fallbackBrowser?: boolean; error?: string }>(
        '/held-drafts/print-draft',
        {
          tableId: cart.tableId,
          referenceCode: activeDraftRef || 'DRAFT',
          customer: {
            name: cart.customer?.name || '',
            phone: draftPhone,
            country_code: cart.customer?.country_code || '',
          },
          items: cart.items.map((item) => {
            const unitPrice = cartLineUnitPrice(item, cart.orderType === 'online');
            return {
              product: { id: item.product.id, name: item.product.name, price: unitPrice },
              variant: item.variant ? { name: item.variant.name, price: item.variant.price } : null,
              addons: item.addons,
              quantity: item.quantity,
              unitPrice,
              total: unitPrice * item.quantity,
              special_instructions: item.special_instructions || '',
            };
          }),
          subtotal,
          taxAmount,
          total,
        },
      );
      if (res.data?.success) {
        toast.success('Draft bill printed');
        return;
      }
      if (res.data?.fallbackBrowser) {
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
        if (!ok) toast.error('No thermal printer configured — allow popups for browser print');
        else toast('No thermal printer configured — using browser print', { icon: 'ℹ️' });
        return;
      }
      toast.error(res.data?.error || 'Could not print draft bill');
    } catch (err) {
      const msg =
        (err as { response?: { data?: { detail?: string; error?: string } } })?.response?.data
          ?.detail || (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Could not print draft bill');
    } finally {
      setBusy(null);
    }
  };

  const handleKitchenHold = async () => {
    if (busy || itemCount === 0) return;
    setBusy('kot');
    try {
      const cart = useCartStore.getState();
      let orderId = activeOriginalOrderId;
      if (orderId) {
        const state = await syncRecalledOrderToKitchen(orderId);
        if (state === 'already_paid') {
          if (activeDraftId)
            await useHeldDraftsStore.getState().completeDraft(activeDraftId, orderId);
          cart.clearCart();
          useHeldDraftsStore.getState().clearActiveDraft();
          toast.success('This held order was already paid');
          return;
        }
      } else {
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
      <div className="mb-1.5 grid grid-cols-3 gap-1.5 [@media(max-height:620px)]:hidden">
        <button
          type="button"
          disabled={disabled || busy !== null || itemCount === 0}
          onClick={() => void handleKitchenHold()}
          data-testid="pos-hold-kot-btn"
          title="Send to kitchen and hold payment"
          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
        >
          {busy === 'kot' ? (
            <LoaderCircle size={13} className="animate-spin" />
          ) : (
            <ChefHat size={13} />
          )}
          <span className="truncate">Hold Bill</span>
        </button>
        <button
          type="button"
          disabled={disabled || busy !== null || itemCount === 0}
          onClick={() => void handlePrintDraft()}
          data-testid="pos-print-draft-btn"
          title="Print draft bill directly to printer"
          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-border bg-card px-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
        >
          {busy === 'print' ? (
            <LoaderCircle size={13} className="animate-spin" />
          ) : (
            <Printer size={13} />
          )}
          <span className="truncate">Print Draft</span>
        </button>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          data-testid="pos-open-held-orders-btn"
          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-brand/35 bg-brand/8 px-2 text-xs font-semibold text-brand transition-colors hover:bg-brand/15"
        >
          <FolderOpen size={13} />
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
