/**
 * Integration Test: Multi-order Held Drafts & Recall API (/api/held-drafts)
 * Covers: create -> list/search/date filter -> recall (CAS 409) -> modify & re-hold (no dup)
 *         -> complete (cannot re-recall) -> delete (audit-safe cancellation).
 */

const Module = require('module');
const originalLoad = Module._load;
const fs = require('fs');
const os = require('os');
const path = require('path');
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-held-drafts-'));
Module._load = function (request: string) {
  if (request === 'electron')
    return { app: { isPackaged: true, getPath: () => testDir, getVersion: () => 'test' } };
  return originalLoad.apply(this, arguments as any);
};

const {
  initTestDb,
  createApp,
  startServer,
  seedOwnerUser,
  api,
  assertOrThrow,
  assertEqualOrThrow,
  closeDatabase,
} = require('./helpers/test-setup');
const { heldDraftRoutes } = require('../main/routes/held-drafts');

async function main() {
  const db = initTestDb();
  const { authHeader } = seedOwnerUser(db);
  const app = createApp({ '/api/held-drafts': heldDraftRoutes });
  const { baseUrl, server } = await startServer(app);

  try {
    // 1. Hold non-table takeaway order (no payment, no revenue, no inventory change)
    const createRes = await api(baseUrl, '/api/held-drafts', {
      method: 'POST',
      headers: authHeader,
      body: {
        orderType: 'takeaway',
        tableId: null,
        customer: { name: 'Aarav', phone: '+919876543210' },
        items: [
          {
            id: 'l1',
            product: { id: 'p-a', name: 'Product A', price: 100 },
            quantity: 2,
            addons: [],
          },
          {
            id: 'l2',
            product: { id: 'p-b', name: 'Product B', price: 340 },
            quantity: 1,
            addons: [],
          },
        ],
        subtotal: 540,
        taxAmount: 0,
        total: 540,
        orderNotes: 'Extra hot',
      },
    });
    assertEqualOrThrow(createRes.status, 201, 'draft held created');
    const draft = createRes.data.draft;
    assertOrThrow(draft.referenceCode.startsWith('HOLD-'), 'readable HOLD reference generated');
    assertEqualOrThrow(draft.total, 540, 'total preserved as 540');
    assertEqualOrThrow(draft.status, 'held', 'status starts as held');

    const billCount = (db.prepare('SELECT COUNT(*) as c FROM bills').get() as { c: number }).c;
    assertEqualOrThrow(billCount, 0, 'holding never creates a bill/revenue');

    // 2. Search by customer name, product name, and reference
    const byCust = await api(baseUrl, '/api/held-drafts?status=held&q=Aarav', {
      headers: authHeader,
    });
    assertEqualOrThrow(byCust.data.drafts.length, 1, 'search by customer finds draft');
    const byProd = await api(baseUrl, '/api/held-drafts?status=held&q=Product+B', {
      headers: authHeader,
    });
    assertEqualOrThrow(byProd.data.drafts.length, 1, 'search by product finds draft');
    const byRef = await api(
      baseUrl,
      `/api/held-drafts?status=held&q=${encodeURIComponent(draft.referenceCode)}`,
      { headers: authHeader },
    );
    assertEqualOrThrow(byRef.data.drafts.length, 1, 'search by ref finds draft');

    // 3. Recall atomically & block concurrent duplicate recall with 409
    const recall1 = await api(baseUrl, `/api/held-drafts/${draft.id}/recall`, {
      method: 'POST',
      headers: authHeader,
    });
    assertEqualOrThrow(recall1.status, 200, 'first recall succeeds');
    assertEqualOrThrow(recall1.data.draft.status, 'recalled', 'status transitions to recalled');

    const recall2 = await api(baseUrl, `/api/held-drafts/${draft.id}/recall`, {
      method: 'POST',
      headers: authHeader,
    });
    assertEqualOrThrow(recall2.status, 409, 'duplicate concurrent recall rejected with 409');

    // 4. Modify & re-hold updates the SAME record (no duplicate)
    const rehold = await api(baseUrl, '/api/held-drafts', {
      method: 'POST',
      headers: authHeader,
      body: {
        id: draft.id,
        orderType: 'takeaway',
        customer: { name: 'Aarav', phone: '+919876543210' },
        items: [
          {
            id: 'l1',
            product: { id: 'p-a', name: 'Product A', price: 100 },
            quantity: 3,
            addons: [],
          },
        ],
        subtotal: 300,
        taxAmount: 0,
        total: 300,
      },
    });
    assertEqualOrThrow(rehold.status, 200, 're-hold updates existing draft');
    assertEqualOrThrow(rehold.data.draft.id, draft.id, 'same draft id preserved');
    assertEqualOrThrow(
      rehold.data.draft.referenceCode,
      draft.referenceCode,
      'same reference preserved',
    );
    assertEqualOrThrow(rehold.data.draft.total, 300, 'updated total persisted');
    assertEqualOrThrow(
      (db.prepare('SELECT COUNT(*) as c FROM held_draft_orders').get() as { c: number }).c,
      1,
      'no duplicate held draft row created',
    );

    // 5. Complete removes from active held list and blocks future recalls
    const done = await api(baseUrl, `/api/held-drafts/${draft.id}/complete`, {
      method: 'POST',
      headers: authHeader,
      body: { orderId: 42 },
    });
    assertEqualOrThrow(done.status, 200, 'complete succeeds');
    assertEqualOrThrow(done.data.draft.status, 'completed', 'marked completed');
    const afterDone = await api(baseUrl, '/api/held-drafts?status=held', { headers: authHeader });
    assertEqualOrThrow(afterDone.data.drafts.length, 0, 'completed order removed from held list');
    const recallDone = await api(baseUrl, `/api/held-drafts/${draft.id}/recall`, {
      method: 'POST',
      headers: authHeader,
    });
    assertEqualOrThrow(recallDone.status, 409, 'completed order cannot be recalled');

    // 6. Delete unwanted held order safely cancels it
    const create2 = await api(baseUrl, '/api/held-drafts', {
      method: 'POST',
      headers: authHeader,
      body: {
        orderType: 'delivery',
        items: [
          { id: 'x1', product: { id: 'p-x', name: 'Tea', price: 25 }, quantity: 1, addons: [] },
        ],
        total: 25,
      },
    });
    const delRes = await api(baseUrl, `/api/held-drafts/${create2.data.draft.id}`, {
      method: 'DELETE',
      headers: authHeader,
    });
    assertEqualOrThrow(delRes.status, 200, 'delete held draft returns 200');
    assertEqualOrThrow(delRes.data.deleted, true, 'delete reports true');
    const afterDel = await api(baseUrl, '/api/held-drafts?status=held', { headers: authHeader });
    assertEqualOrThrow(afterDel.data.drafts.length, 0, 'deleted order removed from held list');

    // 7. Deleting a held bill linked to an open order cancels the order, items, and unpaid bills
    const orderInfo = db
      .prepare(
        `INSERT INTO orders (order_number, type, status, subtotal, tax_amount, total, created_at, updated_at)
         VALUES ('ORD-DEL-TEST', 'takeaway', 'pending', 50, 0, 50, datetime('now'), datetime('now'))`,
      )
      .run();
    const linkedOrderId = Number(orderInfo.lastInsertRowid);
    db.prepare(
      `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, subtotal, tax_amount, total, status, created_at, updated_at)
       VALUES (?, 'p-del', 'Coffee', 50, 1, 50, 0, 50, 'pending', datetime('now'), datetime('now'))`,
    ).run(linkedOrderId);
    db.prepare(
      `INSERT INTO bills (bill_number, order_id, subtotal, tax_amount, total, paid_amount, balance, payment_status, created_at, updated_at)
       VALUES ('INV-DEL-TEST', ?, 50, 0, 50, 0, 50, 'unpaid', datetime('now'), datetime('now'))`,
    ).run(linkedOrderId);
    const createLinked = await api(baseUrl, '/api/held-drafts', {
      method: 'POST',
      headers: authHeader,
      body: {
        originalOrderId: linkedOrderId,
        orderType: 'takeaway',
        items: [
          {
            id: 'l1',
            product: { id: 'p-del', name: 'Coffee', price: 50 },
            quantity: 1,
            addons: [],
          },
        ],
        total: 50,
      },
    });
    const delLinked = await api(baseUrl, `/api/held-drafts/${createLinked.data.draft.id}`, {
      method: 'DELETE',
      headers: authHeader,
    });
    assertEqualOrThrow(delLinked.status, 200, 'delete linked held draft returns 200');
    assertEqualOrThrow(delLinked.data.cancelledOrderId, linkedOrderId, 'reports cancelled orderId');
    const cancelledOrder = db
      .prepare('SELECT status, cancellation_reason FROM orders WHERE id = ?')
      .get(linkedOrderId) as { status: string; cancellation_reason: string };
    assertEqualOrThrow(cancelledOrder.status, 'cancelled', 'linked order marked cancelled');
    assertEqualOrThrow(
      cancelledOrder.cancellation_reason,
      'Deleted from Held Bills',
      'cancellation reason saved',
    );
    const cancelledItems = db
      .prepare('SELECT status FROM order_items WHERE order_id = ?')
      .all(linkedOrderId) as Array<{ status: string }>;
    assertEqualOrThrow(cancelledItems[0]?.status, 'cancelled', 'linked order item cancelled');
    const cancelledBill = db
      .prepare('SELECT payment_status, balance FROM bills WHERE order_id = ?')
      .get(linkedOrderId) as { payment_status: string; balance: number };
    assertEqualOrThrow(cancelledBill.payment_status, 'cancelled', 'unpaid bill cancelled');
    assertEqualOrThrow(cancelledBill.balance, 0, 'unpaid bill balance cleared');

    console.log('✓ All held-drafts API tests passed');
  } finally {
    server.close();
    closeDatabase();
    try {
      fs.rmSync(testDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
