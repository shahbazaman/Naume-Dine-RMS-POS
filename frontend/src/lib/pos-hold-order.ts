import toast from 'react-hot-toast';
import type { Table } from '@/lib/types';
import { useCartStore } from '@/store/cart';
import { useHeldOrdersStore } from '@/store/held-orders';

export async function holdActiveTableCart(
  tables: Table[],
  t: (
    key: 'selectTableFirst' | 'cartEmpty' | 'orderHeldFor' | 'holdOrderFailed',
    params?: { table: string },
  ) => string,
): Promise<void> {
  const cart = useCartStore.getState();
  if (!cart.tableId) {
    toast.error(t('selectTableFirst'));
    return;
  }
  if (cart.items.length === 0) {
    toast.error(t('cartEmpty'));
    return;
  }
  const tableName = tables.find((tbl) => tbl.id === cart.tableId)?.name || cart.tableId;
  try {
    await useHeldOrdersStore
      .getState()
      .holdOrder(
        cart.tableId,
        cart.items,
        cart.customerId,
        cart.guestCount,
        cart.orderNotes,
        [...cart.waivedChargeIds],
        [...cart.optedInChargeIds],
      );
    cart.clearCart();
    toast.success(t('orderHeldFor', { table: tableName }));
  } catch {
    toast.error(t('holdOrderFailed'));
  }
}
