import toast from 'react-hot-toast';
import api from '@/lib/api';
import { useCartStore } from '@/store/cart';
import { useHeldDraftsStore } from '@/store/held-drafts';
import type { Bill, CartItem, Order, OrderItem } from '@/lib/types';

function makeKey(
  productId: unknown,
  variantId: unknown,
  addonIds: string[],
  notes: unknown,
): string {
  const sortedAddons = [...addonIds].filter(Boolean).sort().join(',');
  return `${String(productId || '')}|${String(variantId || '')}|${sortedAddons}|${String(notes || '').trim()}`;
}

function existingItemKey(item: OrderItem): string {
  const rawAddons = Array.isArray(item.addons) ? item.addons : [];
  const addonIds = rawAddons.map((a) =>
    String(
      (a as { id?: string; addon_id?: string }).id ?? (a as { addon_id?: string }).addon_id ?? '',
    ),
  );
  return makeKey(item.product_id, item.variant_id, addonIds, item.special_instructions);
}

function cartItemKey(item: CartItem): string {
  return makeKey(
    item.product.id,
    item.variant?.id,
    item.addons.map((a) => String(a.id)),
    item.special_instructions,
  );
}

function idempKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

/** Syncs cart edits onto an existing held kitchen order without creating a duplicate order. */
export async function syncRecalledOrderToKitchen(
  orderId: number,
): Promise<'synced' | 'already_paid'> {
  const cart = useCartStore.getState();
  const { data } = await api.get<{ order?: Order }>(`/orders/${orderId}`);
  const order = data?.order;
  if (!order) {
    throw new Error('Linked kitchen order not found. Release or delete this held bill.');
  }
  if (order.status === 'completed') return 'already_paid';
  if (order.status === 'cancelled') {
    throw new Error('Linked kitchen order was cancelled. Release or delete this held bill.');
  }

  // Keep customer attached to the existing order for WhatsApp receipt & loyalty points.
  if (cart.customerId && String(cart.customerId) !== String(order.customer_id || '')) {
    await api.patch(`/orders/${orderId}/customer`, { customer_id: cart.customerId });
  }

  const activeItems = (order.items || []).filter(
    (item) => item.status !== 'cancelled' && item.status !== 'voided',
  );
  const existingByKey = new Map<string, OrderItem[]>();
  for (const item of activeItems) {
    const key = existingItemKey(item);
    existingByKey.set(key, [...(existingByKey.get(key) || []), item]);
  }

  const cartByKey = new Map<string, { sample: CartItem; qty: number }>();
  for (const item of cart.items) {
    const key = cartItemKey(item);
    const prev = cartByKey.get(key);
    if (prev) prev.qty += Number(item.quantity) || 0;
    else cartByKey.set(key, { sample: item, qty: Number(item.quantity) || 0 });
  }

  const toAppend: Array<Record<string, unknown>> = [];
  for (const [key, entry] of cartByKey.entries()) {
    const existingRows = existingByKey.get(key) || [];
    const existingQty = existingRows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
    const delta = Math.round((entry.qty - existingQty) * 1000) / 1000;
    if (delta > 0) {
      toAppend.push({
        product_id: entry.sample.product.id,
        quantity: delta,
        variant_id: entry.sample.variant?.id,
        addon_ids: entry.sample.addons.map((a) => a.id),
        special_instructions: entry.sample.special_instructions || undefined,
        ...(entry.sample.price_override ? { price_override: entry.sample.price_override } : {}),
      });
    } else if (delta < 0) {
      let remainingToRemove = Math.abs(delta);
      for (const row of [...existingRows].reverse()) {
        if (remainingToRemove <= 0) break;
        const rowQty = Number(row.quantity) || 0;
        if (rowQty <= remainingToRemove + 1e-6) {
          await api.patch(`/orders/${orderId}/items/${row.id}/cancel`, {
            reason: 'Removed from recalled held bill',
          });
          remainingToRemove = Math.round((remainingToRemove - rowQty) * 1000) / 1000;
        } else {
          const nextQty = Math.round((rowQty - remainingToRemove) * 1000) / 1000;
          await api.patch(
            `/orders/${orderId}/items/${row.id}/edit`,
            {
              quantity: nextQty,
              expected_edit_version: Number((row as { edit_version?: number }).edit_version ?? 0),
              reason: 'Updated on recalled held bill',
            },
            { headers: { 'Idempotency-Key': idempKey('recall-edit') } },
          );
          remainingToRemove = 0;
        }
      }
    }
    existingByKey.delete(key);
  }

  for (const leftoverRows of existingByKey.values()) {
    for (const row of leftoverRows) {
      await api.patch(`/orders/${orderId}/items/${row.id}/cancel`, {
        reason: 'Removed from recalled held bill',
      });
    }
  }

  if (toAppend.length > 0) {
    await api.post(
      `/orders/${orderId}/items`,
      { items: toAppend, special_instructions: cart.orderNotes || undefined },
      { headers: { 'Idempotency-Key': idempKey('recall-append') } },
    );
  }
  return 'synced';
}

/** Returns true synchronously when a recalled held bill linked to an existing order is active. */
export function hasActiveRecalledHeldOrder(): boolean {
  const held = useHeldDraftsStore.getState();
  return Boolean(held.activeDraftId && held.activeOriginalOrderId);
}

/** Handles Place Order for a recalled held bill by reusing its original order instead of duplicating. */
export async function tryCheckoutRecalledHeldOrder(
  setPaymentBill: (bill: Bill) => void,
  setSubmitting: (busy: boolean) => void,
): Promise<boolean> {
  const held = useHeldDraftsStore.getState();
  if (!held.activeDraftId || !held.activeOriginalOrderId) return false;
  const { activeDraftId, activeOriginalOrderId } = held;
  setSubmitting(true);
  try {
    const syncState = await syncRecalledOrderToKitchen(activeOriginalOrderId);
    if (syncState === 'already_paid') {
      await held.completeDraft(activeDraftId, activeOriginalOrderId).catch(() => {});
      useCartStore.getState().clearCart();
      toast.success('This held order was already paid');
      return true;
    }
    const { data } = await api.post<{ bill?: Bill }>('/bills/generate', {
      order_id: activeOriginalOrderId,
    });
    if (!data?.bill) throw new Error('Could not open bill for payment');
    setPaymentBill(data.bill);
    return true;
  } catch (err) {
    const msg =
      (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
      (err instanceof Error ? err.message : 'Could not open recalled order for payment');
    toast.error(msg);
    return true;
  } finally {
    setSubmitting(false);
  }
}

/** Marks the active recalled held draft completed after payment succeeds and clears the cart. */
export function completeActiveHeldDraftIfAny(orderId?: number | null): void {
  const held = useHeldDraftsStore.getState();
  if (!held.activeDraftId) return;
  const draftId = held.activeDraftId;
  const resolvedOrderId = orderId ?? held.activeOriginalOrderId;
  held.clearActiveDraft();
  useCartStore.getState().clearCart();
  void held.completeDraft(draftId, resolvedOrderId).catch(() => {});
}

/** Matches a stored prepaid attempt against the active user, store, and cart fingerprint. */
export function matchStoredPrepaidAttempt<
  T extends {
    userId?: string | null;
    cartFingerprint: string;
    orderIdempotencyKey?: string;
    paymentIdempotencyKey?: string;
  },
>(
  read: () => T | null,
  activeUserId: string | null | undefined,
  cartFingerprint: string,
  matchesStore: (attempt: T) => boolean,
  matchesFingerprint: (stored: string, current: string) => boolean,
): T | null {
  try {
    const a = read();
    return a &&
      a.userId === activeUserId &&
      matchesStore(a) &&
      matchesFingerprint(a.cartFingerprint, cartFingerprint) &&
      a.orderIdempotencyKey &&
      a.paymentIdempotencyKey
      ? a
      : null;
  } catch {
    return null;
  }
}
