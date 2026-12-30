import type { getDatabase } from '../db';
import { birthdayCashbackMultiplier } from './customer-profile';

type Db = ReturnType<typeof getDatabase>;

/** Reads whether decimal (2-dp) loyalty point accrual is enabled; default keeps integer floor. */
export function isFractionalLoyaltyEnabled(db: Db): boolean {
  const row = db
    .prepare(`SELECT value FROM settings WHERE key = 'loyalty_fractional_points'`)
    .get() as { value?: string } | undefined;
  return row?.value === 'true' || row?.value === '1';
}

export function roundLoyaltyPoints(value: number, fractional: boolean): number {
  return fractional ? Math.round((value + Number.EPSILON) * 100) / 100 : Math.floor(value);
}

/** Computes cashback points for a bill before subtracting any wallet-paid share. */
export function calculateCashback(
  db: Db,
  bill: { order_id: number; subtotal?: number | null; split_group_id?: string | null },
  customerId: string | null,
  redemptionRate: number,
): number {
  if (!customerId) return 0;
  const enabled = (
    db.prepare(`SELECT value FROM settings WHERE key = 'loyalty_enabled'`).get() as
      | { value?: string }
      | undefined
  )?.value;
  if (enabled !== 'true' && enabled !== '1') return 0;
  const fractional = isFractionalLoyaltyEnabled(db);
  const globalRate = parseFloat(
    (
      db.prepare(`SELECT value FROM settings WHERE key = 'global_cashback_percent'`).get() as
        | { value?: string }
        | undefined
    )?.value || '0',
  );
  const order = db
    .prepare('SELECT subtotal, discount_amount FROM orders WHERE id = ?')
    .get(bill.order_id) as { subtotal?: number; discount_amount?: number } | undefined;
  const items = db
    .prepare(
      `SELECT oi.subtotal, p.cb_percent FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? AND oi.status NOT IN ('cancelled', 'voided', 'void_adjustment', 'refunded')`,
    )
    .all(bill.order_id) as { subtotal: number; cb_percent: number | null }[];
  const fullOrderCashback = items.reduce((sum, item) => {
    const discountShare =
      (order?.discount_amount ?? 0) > 0 && (order?.subtotal ?? 0) > 0
        ? ((order!.discount_amount as number) * item.subtotal) / (order!.subtotal as number)
        : 0;
    const rate = item.cb_percent !== null ? item.cb_percent : globalRate;
    if (rate <= 0) return sum;
    const raw = (Math.max(0, item.subtotal - discountShare) * rate) / 100;
    return sum + (fractional ? raw : Math.floor(raw)) * redemptionRate;
  }, 0);
  const splitRatio =
    Number(order?.subtotal || 0) > 0 && bill.split_group_id
      ? Math.min(1, Number(bill.subtotal || 0) / Number(order!.subtotal))
      : 1;
  return roundLoyaltyPoints(
    fullOrderCashback * splitRatio * birthdayCashbackMultiplier(db, customerId),
    fractional,
  );
}
