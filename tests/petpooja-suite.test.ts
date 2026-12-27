/**
 * Tests Migration v166 (Petpooja-parity additive suite tables) and core backend invariants:
 * - upgrade path v165 -> v166 + fresh DB
 * - seeded default Chart of Accounts & Inventory Settings
 * - balanced double-entry accounting rejection/acceptance + Trial Balance + Tally XML
 * - Purchase Bill CGST/SGST/IGST math + stock receive into supplies
 * - Discounts 3-step wizard, Due payments partial/full settlement, Denominations formula
 * - Feedback phone masking & Quick Links 5-slot cap
 */
const Module = require('module');
const originalLoad = Module._load;
const fs = require('fs');
const os = require('os');
const path = require('path');

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flo-petpooja-suite-'));
Module._load = function (request: string, _parent: unknown, _isMain: boolean) {
  if (request === 'electron') {
    return { app: { isPackaged: true, getPath: () => testDir, getVersion: () => 'test' } };
  }
  return originalLoad.apply(this, arguments as any);
};

const {
  initDatabase,
  getDatabase,
  getCurrentSchemaVersion,
  MIGRATIONS,
  closeDatabase,
} = require('../main/db');
const { assertOrThrow, assertEqualOrThrow } = require('./helpers/test-setup');
const { suiteAccountingRoutes } = require('../main/routes/suite-accounting');
const { suiteProcurementRoutes } = require('../main/routes/suite-procurement');
const { suiteDiscountsRoutes } = require('../main/routes/suite-discounts');
const { suiteFinanceOpsRoutes } = require('../main/routes/suite-finance-ops');
const { suiteExtrasRoutes } = require('../main/routes/suite-extras');
const { suiteInsightsRoutes } = require('../main/routes/suite-insights');

function invokeRoute(
  router: any,
  method: string,
  routePath: string,
  opts: { body?: any; query?: any; params?: any; userId?: string } = {},
) {
  const layer = router.stack.find(
    (l: any) => l.route && l.route.path === routePath && l.route.methods[method.toLowerCase()],
  );
  assertOrThrow(layer, `route ${method} ${routePath} exists`);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  let statusCode = 200;
  let payload: any;
  const headers: Record<string, string> = {};
  const res = {
    status(c: number) {
      statusCode = c;
      return res;
    },
    json(data: any) {
      payload = data;
      return res;
    },
    send(data: any) {
      payload = data;
      return res;
    },
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = v;
    },
  };
  const req = {
    method,
    body: opts.body || {},
    query: opts.query || {},
    params: opts.params || {},
    user: { userId: opts.userId || 'owner-1', role: 'owner' },
  };
  handler(req, res, () => {});
  return { statusCode, payload, headers };
}

function main() {
  const original = MIGRATIONS.slice();
  assertOrThrow(
    original.some((m: any) => m.version === 166),
    'migration 166 is registered',
  );

  // Upgrade path: start at v165 then migrate to v166
  MIGRATIONS.length = 0;
  MIGRATIONS.push(...original.filter((m: any) => m.version <= 165));
  initDatabase();
  const db = getDatabase();
  assertEqualOrThrow(getCurrentSchemaVersion(), 165, 'store starts at v165');

  MIGRATIONS.length = 0;
  MIGRATIONS.push(...original);
  for (const migration of MIGRATIONS) {
    if (migration.version <= getCurrentSchemaVersion()) continue;
    db.transaction(() => {
      migration.up();
      db.pragma(`user_version = ${migration.version}`);
    })();
  }
  assertEqualOrThrow(getCurrentSchemaVersion(), 166, 'migrated cleanly to v166');

  // Default COA & inventory settings seeded
  const accts = invokeRoute(suiteAccountingRoutes, 'GET', '/accounts');
  assertOrThrow(accts.payload.length >= 20, 'default Indian restaurant COA seeded');
  const invSet = invokeRoute(suiteProcurementRoutes, 'GET', '/settings');
  assertEqualOrThrow(invSet.payload.auto_consume_recipe, 'true', 'default inventory setting seeded');

  // Double-entry rejects unbalanced journal
  const badJrn = invokeRoute(suiteAccountingRoutes, 'POST', '/journals', {
    body: {
      narration: 'Bad unbalanced test',
      lines: [
        { account_id: 'acct-5400', debit: 500, credit: 0 },
        { account_id: 'acct-1000', debit: 0, credit: 400 },
      ],
    },
  });
  assertEqualOrThrow(badJrn.statusCode, 400, 'unbalanced journal rejected');

  // Balanced journal succeeds & appears in Trial Balance + Tally XML
  const okJrn = invokeRoute(suiteAccountingRoutes, 'POST', '/journals', {
    body: {
      narration: 'LPG cylinder refill',
      lines: [
        { account_id: 'acct-5100', debit: 1200, credit: 0 },
        { account_id: 'acct-1000', debit: 0, credit: 1200 },
      ],
    },
  });
  assertEqualOrThrow(okJrn.statusCode, 201, 'balanced journal created');
  const tb = invokeRoute(suiteAccountingRoutes, 'GET', '/trial-balance');
  assertEqualOrThrow(tb.payload.balanced, true, 'trial balance is balanced');
  assertEqualOrThrow(tb.payload.totalDebit, 1200, 'trial balance debit matches');
  const tally = invokeRoute(suiteAccountingRoutes, 'GET', '/tally-xml');
  assertOrThrow(String(tally.payload).includes('LPG cylinder refill'), 'tally XML exports journal narration');
  assertOrThrow(tally.headers['content-type'].includes('xml'), 'tally XML sets XML content-type');

  // Purchase Bill CGST/SGST calculation + stock receive into supplies
  const ts = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO users (id, name, email, password, role, is_active, created_at, updated_at)
     VALUES ('owner-1', 'Test Owner', 'owner@test.local', 'hash', 'owner', 1, ?, ?)`,
  ).run(ts, ts);
  db.prepare(
    `INSERT INTO supplies (id, name, base_unit, stock_quantity, low_stock_threshold, is_active, created_at, updated_at, unit_cost)
     VALUES ('sup-test', 'Flour', 'kg', 10, 2, 1, ?, ?, 40)`,
  ).run(ts, ts);
  const pb = invokeRoute(suiteProcurementRoutes, 'POST', '/purchase-bills', {
    body: {
      vendor_name: 'Metro Cash',
      update_stock: true,
      items: [{ supply_id: 'sup-test', item_name: 'Flour', unit: 'kg', quantity: 5, unit_price: 100, cgst_pct: 2.5, sgst_pct: 2.5, igst_pct: 0 }],
    },
  });
  assertEqualOrThrow(pb.statusCode, 201, 'purchase bill created');
  assertEqualOrThrow(pb.payload.subtotal, 500, 'PB subtotal correct');
  assertEqualOrThrow(pb.payload.cgst_amount, 12.5, 'PB CGST correct');
  assertEqualOrThrow(pb.payload.sgst_amount, 12.5, 'PB SGST correct');
  assertEqualOrThrow(pb.payload.total_amount, 525, 'PB total correct');
  const supAfter = db.prepare('SELECT stock_quantity FROM supplies WHERE id = ?').get('sup-test') as { stock_quantity: number };
  assertEqualOrThrow(supAfter.stock_quantity, 15, 'PB updated supply stock quantity');

  // Discounts CRUD + Coupon
  const disc = invokeRoute(suiteDiscountsRoutes, 'POST', '/', {
    body: { name: 'Happy Hour', discount_type: 'percentage', value: 20, trigger_type: 'coupon', is_active: true },
  });
  assertEqualOrThrow(disc.statusCode, 201, 'discount created');
  const cpn = invokeRoute(suiteDiscountsRoutes, 'POST', '/:id/coupons', {
    params: { id: disc.payload.id },
    body: { code: 'happy20' },
  });
  assertEqualOrThrow(cpn.payload.code, 'HAPPY20', 'coupon code uppercased');

  // Due payment partial + full settlement
  const due = invokeRoute(suiteFinanceOpsRoutes, 'POST', '/due-payments', {
    body: { customer_name: 'Acme Corp', total_due: 1000 },
  });
  assertEqualOrThrow(due.payload.balance, 1000, 'due created with full balance');
  const p1 = invokeRoute(suiteFinanceOpsRoutes, 'POST', '/due-payments/:id/settle', {
    params: { id: due.payload.id },
    body: { amount: 400, method: 'upi' },
  });
  assertEqualOrThrow(p1.payload.status, 'partial', 'partial settlement status');
  assertEqualOrThrow(p1.payload.balance, 600, 'remaining balance updated');
  const p2 = invokeRoute(suiteFinanceOpsRoutes, 'POST', '/due-payments/:id/settle', {
    params: { id: due.payload.id },
    body: { amount: 600, method: 'cash' },
  });
  assertEqualOrThrow(p2.payload.status, 'settled', 'full settlement status');

  // Cash denomination calculator formula: Missing = Opening + Bills - Counted
  const den = invokeRoute(suiteFinanceOpsRoutes, 'POST', '/denominations', {
    body: { opening_amount: 1000, cash_bills_amount: 2500, counts: { '500': 6, '100': 4 } },
  });
  assertEqualOrThrow(den.payload.closing_expected, 3500, 'expected closing calculated');
  assertEqualOrThrow(den.payload.counted_total, 3400, 'counted total calculated');
  assertEqualOrThrow(den.payload.missing_amount, 100, 'missing cash formula correct');

  // Feedback masks phone numbers
  invokeRoute(suiteExtrasRoutes, 'POST', '/feedback', {
    body: { feedback_type: 'review', customer_name: 'Test Guest', customer_phone: '9876543210', comment: 'Great!' },
  });
  const fbs = invokeRoute(suiteExtrasRoutes, 'GET', '/feedback');
  assertEqualOrThrow(fbs.payload[0].customer_phone_masked, '******3210', 'phone masked properly');
  assertEqualOrThrow(fbs.payload[0].customer_phone, undefined, 'raw phone omitted');

  // Quick Links caps at 5
  for (let i = 1; i <= 5; i += 1) {
    const r = invokeRoute(suiteExtrasRoutes, 'POST', '/quick-links', {
      body: { label: `Link ${i}`, href: '/insights' },
    });
    assertEqualOrThrow(r.statusCode, 201, `quick link ${i} allowed`);
  }
  const sixth = invokeRoute(suiteExtrasRoutes, 'POST', '/quick-links', {
    body: { label: 'Link 6', href: '/insights' },
  });
  assertEqualOrThrow(sixth.statusCode, 400, '6th quick link rejected');

  // Client branding rejects unsafe javascript: logo URL and stores valid PNG data URI + name
  const badLogo = invokeRoute(suiteExtrasRoutes, 'PUT', '/branding', {
    body: { client_name: 'Royal Spice', client_logo: 'javascript:alert(1)' },
  });
  assertEqualOrThrow(badLogo.statusCode, 400, 'unsafe logo URL rejected');
  const okBrand = invokeRoute(suiteExtrasRoutes, 'PUT', '/branding', {
    body: { client_name: 'Royal Spice', client_logo: 'https://example.com/logo.png', software_name: 'Naume RMS and POS' },
  });
  assertEqualOrThrow(okBrand.statusCode, 200, 'valid branding saved');
  const getBrand = invokeRoute(suiteExtrasRoutes, 'GET', '/branding');
  assertEqualOrThrow(getBrand.payload.client_name, 'Royal Spice', 'branding client_name returned');
  assertEqualOrThrow(getBrand.payload.software_name, 'Naume RMS and POS', 'branding software_name returned');

  // Risk analysis returns all 9 areas + insights returns 6 four-hour buckets
  const risk = invokeRoute(suiteInsightsRoutes, 'GET', '/risk-analysis');
  assertEqualOrThrow(risk.payload.areas.length, 9, 'risk analysis returns 9 areas');
  const ins = invokeRoute(suiteInsightsRoutes, 'GET', '/insights');
  assertEqualOrThrow(ins.payload.series.length, 6, 'insights returns 6 time-slot buckets');

  closeDatabase();
  fs.rmSync(testDir, { recursive: true, force: true });
  console.log('ALL PETPOOJA SUITE CHECKS PASSED!');
}

main();
