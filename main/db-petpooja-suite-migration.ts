import type Database from 'better-sqlite3';

export const DEFAULT_ACCOUNTS: Array<[string, string, string, string, string]> = [
  ['1000', 'Cash on Hand', 'asset', 'Current Assets', 'debit'],
  ['1010', 'Bank Account', 'asset', 'Current Assets', 'debit'],
  ['1020', 'Card / UPI Clearing', 'asset', 'Current Assets', 'debit'],
  ['1100', 'Accounts Receivable (Due Bills)', 'asset', 'Current Assets', 'debit'],
  ['1200', 'Input CGST Receivable', 'asset', 'Taxes & Duties', 'debit'],
  ['1210', 'Input SGST Receivable', 'asset', 'Taxes & Duties', 'debit'],
  ['1220', 'Input IGST Receivable', 'asset', 'Taxes & Duties', 'debit'],
  ['1300', 'Raw Material Inventory', 'asset', 'Current Assets', 'debit'],
  ['2000', 'Accounts Payable (Vendors)', 'liability', 'Current Liabilities', 'credit'],
  ['2100', 'Output CGST Payable', 'liability', 'Taxes & Duties', 'credit'],
  ['2110', 'Output SGST Payable', 'liability', 'Taxes & Duties', 'credit'],
  ['2120', 'Output IGST Payable', 'liability', 'Taxes & Duties', 'credit'],
  ['3000', 'Owner Equity / Capital', 'equity', 'Capital Account', 'credit'],
  ['3100', 'Retained Earnings', 'equity', 'Reserves & Surplus', 'credit'],
  ['4000', 'Food & Beverage Sales', 'income', 'Direct Income', 'credit'],
  ['4100', 'Packaging & Delivery Income', 'income', 'Direct Income', 'credit'],
  ['4200', 'Sales Discounts Allowed', 'income', 'Direct Income', 'debit'],
  ['5000', 'Food Cost / Raw Material Purchases', 'expense', 'Direct Expenses', 'debit'],
  ['5100', 'Kitchen Gas & Utilities', 'expense', 'Indirect Expenses', 'debit'],
  ['5200', 'Staff Salaries & Wages', 'expense', 'Indirect Expenses', 'debit'],
  ['5300', 'Rent & Maintenance', 'expense', 'Indirect Expenses', 'debit'],
  ['5400', 'Petty Cash & General Expenses', 'expense', 'Indirect Expenses', 'debit'],
  ['5500', 'Wastage & Spoilage Loss', 'expense', 'Direct Expenses', 'debit'],
];

/** Migration 166: strictly additive Petpooja-parity suite tables (no changes to existing tables). */
export function petpoojaSuiteTables(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pp_vendors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      company_name TEXT,
      gstin TEXT,
      phone TEXT,
      email TEXT,
      address TEXT,
      vendor_type TEXT NOT NULL DEFAULT 'vendor',
      opening_balance REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_purchase_orders (
      id TEXT PRIMARY KEY,
      po_number TEXT NOT NULL UNIQUE,
      vendor_id TEXT,
      vendor_name TEXT,
      order_date TEXT NOT NULL,
      expected_date TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      subtotal REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      terms TEXT,
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_purchase_order_items (
      id TEXT PRIMARY KEY,
      po_id TEXT NOT NULL,
      supply_id TEXT,
      item_name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'pcs',
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      tax_pct REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL,
      FOREIGN KEY (po_id) REFERENCES pp_purchase_orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pp_purchase_bills (
      id TEXT PRIMARY KEY,
      bill_number TEXT NOT NULL,
      po_id TEXT,
      source_type TEXT NOT NULL DEFAULT 'vendor',
      vendor_id TEXT,
      vendor_name TEXT,
      invoice_date TEXT NOT NULL,
      subtotal REAL NOT NULL DEFAULT 0,
      cgst_amount REAL NOT NULL DEFAULT 0,
      sgst_amount REAL NOT NULL DEFAULT 0,
      igst_amount REAL NOT NULL DEFAULT 0,
      round_off REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      stock_updated INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_purchase_bill_items (
      id TEXT PRIMARY KEY,
      bill_id TEXT NOT NULL,
      supply_id TEXT,
      item_name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'pcs',
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      cgst_pct REAL NOT NULL DEFAULT 0,
      sgst_pct REAL NOT NULL DEFAULT 0,
      igst_pct REAL NOT NULL DEFAULT 0,
      line_subtotal REAL NOT NULL,
      line_tax REAL NOT NULL,
      line_total REAL NOT NULL,
      FOREIGN KEY (bill_id) REFERENCES pp_purchase_bills(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pp_debit_notes (
      id TEXT PRIMARY KEY,
      note_number TEXT NOT NULL UNIQUE,
      bill_id TEXT,
      vendor_id TEXT,
      vendor_name TEXT,
      note_date TEXT NOT NULL,
      reason TEXT,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'issued',
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_vendor_payments (
      id TEXT PRIMARY KEY,
      vendor_id TEXT,
      vendor_name TEXT,
      bill_id TEXT,
      payment_date TEXT NOT NULL,
      amount REAL NOT NULL,
      method TEXT NOT NULL DEFAULT 'bank',
      reference_no TEXT,
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_wastage_logs (
      id TEXT PRIMARY KEY,
      supply_id TEXT,
      item_name TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL DEFAULT 'pcs',
      estimated_cost REAL NOT NULL DEFAULT 0,
      reason TEXT,
      logged_date TEXT NOT NULL,
      deducted_from_stock INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_transfer_challans (
      id TEXT PRIMARY KEY,
      challan_number TEXT NOT NULL UNIQUE,
      from_location TEXT NOT NULL,
      to_location TEXT NOT NULL,
      transfer_date TEXT NOT NULL,
      items_json TEXT NOT NULL DEFAULT '[]',
      total_value REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'dispatched',
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_daily_stock_closings (
      id TEXT PRIMARY KEY,
      closing_date TEXT NOT NULL,
      supply_id TEXT,
      item_name TEXT NOT NULL,
      expected_qty REAL NOT NULL DEFAULT 0,
      closing_qty REAL NOT NULL,
      variance_qty REAL NOT NULL DEFAULT 0,
      primary_unit TEXT NOT NULL DEFAULT 'pcs',
      secondary_qty REAL NOT NULL DEFAULT 0,
      secondary_unit TEXT,
      comment TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_inventory_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_discounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      discount_type TEXT NOT NULL DEFAULT 'percentage',
      value REAL NOT NULL DEFAULT 0,
      trigger_type TEXT NOT NULL DEFAULT 'automatic',
      channels_json TEXT NOT NULL DEFAULT '["dine_in","takeaway","delivery"]',
      apply_base TEXT NOT NULL DEFAULT 'core',
      scope_type TEXT NOT NULL DEFAULT 'all',
      scope_ids_json TEXT NOT NULL DEFAULT '[]',
      max_discount_amount REAL,
      days_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
      from_date TEXT,
      to_date TEXT,
      from_time TEXT,
      to_time TEXT,
      description TEXT,
      terms TEXT,
      is_active INTEGER NOT NULL DEFAULT 0,
      is_draft INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_coupons (
      id TEXT PRIMARY KEY,
      discount_id TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      max_uses INTEGER,
      used_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (discount_id) REFERENCES pp_discounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pp_sub_order_types (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_type TEXT NOT NULL DEFAULT 'dine_in',
      area_label TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_due_payments (
      id TEXT PRIMARY KEY,
      bill_id TEXT,
      bill_number TEXT,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      customer_phone TEXT,
      total_due REAL NOT NULL,
      paid_amount REAL NOT NULL DEFAULT 0,
      balance REAL NOT NULL,
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_due_settlements (
      id TEXT PRIMARY KEY,
      due_id TEXT NOT NULL,
      amount REAL NOT NULL,
      method TEXT NOT NULL DEFAULT 'cash',
      reference_no TEXT,
      settled_at TEXT NOT NULL,
      created_by TEXT,
      notes TEXT,
      FOREIGN KEY (due_id) REFERENCES pp_due_payments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pp_cash_denominations (
      id TEXT PRIMARY KEY,
      business_date TEXT NOT NULL,
      opening_amount REAL NOT NULL DEFAULT 0,
      cash_bills_amount REAL NOT NULL DEFAULT 0,
      closing_expected REAL NOT NULL DEFAULT 0,
      counted_total REAL NOT NULL DEFAULT 0,
      missing_amount REAL NOT NULL DEFAULT 0,
      counts_json TEXT NOT NULL DEFAULT '{}',
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_cash_transfers (
      id TEXT PRIMARY KEY,
      transfer_type TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      transfer_date TEXT NOT NULL,
      reference_no TEXT,
      notes TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_accounts (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      account_type TEXT NOT NULL,
      group_name TEXT NOT NULL,
      normal_balance TEXT NOT NULL,
      opening_balance REAL NOT NULL DEFAULT 0,
      is_system INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_journal_entries (
      id TEXT PRIMARY KEY,
      entry_number TEXT NOT NULL UNIQUE,
      entry_date TEXT NOT NULL,
      narration TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'manual',
      source_ref TEXT,
      total_debit REAL NOT NULL DEFAULT 0,
      total_credit REAL NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_journal_lines (
      id TEXT PRIMARY KEY,
      entry_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      debit REAL NOT NULL DEFAULT 0,
      credit REAL NOT NULL DEFAULT 0,
      line_memo TEXT,
      FOREIGN KEY (entry_id) REFERENCES pp_journal_entries(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES pp_accounts(id)
    );

    CREATE TABLE IF NOT EXISTS pp_product_meta (
      product_id TEXT PRIMARY KEY,
      short_code TEXT,
      dietary_tag TEXT,
      gst_supply_type TEXT NOT NULL DEFAULT 'services',
      sap_code TEXT,
      packing_charge REAL NOT NULL DEFAULT 0,
      min_prep_minutes INTEGER,
      online_display_name TEXT,
      menu_group_id TEXT,
      ignore_tax INTEGER NOT NULL DEFAULT 0,
      ignore_discount INTEGER NOT NULL DEFAULT 0,
      ignore_packing INTEGER NOT NULL DEFAULT 0,
      ask_quantity INTEGER NOT NULL DEFAULT 0,
      ask_price INTEGER NOT NULL DEFAULT 0,
      channels_json TEXT NOT NULL DEFAULT '["dine_in","takeaway","delivery"]',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_menu_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      kot_prefix TEXT,
      separate_bill INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_order_preferences (
      id TEXT PRIMARY KEY,
      pref_type TEXT NOT NULL,
      label TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_feedback (
      id TEXT PRIMARY KEY,
      feedback_type TEXT NOT NULL DEFAULT 'feedback',
      customer_name TEXT,
      customer_phone TEXT,
      order_number TEXT,
      rating INTEGER,
      comment TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_user_quick_links (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      label TEXT NOT NULL,
      href TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_report_favorites (
      report_key TEXT PRIMARY KEY,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pp_pb_date ON pp_purchase_bills(invoice_date);
    CREATE INDEX IF NOT EXISTS idx_pp_closing_date ON pp_daily_stock_closings(closing_date);
    CREATE INDEX IF NOT EXISTS idx_pp_journal_date ON pp_journal_entries(entry_date);
    CREATE INDEX IF NOT EXISTS idx_pp_due_status ON pp_due_payments(status);
    CREATE INDEX IF NOT EXISTS idx_pp_ql_user ON pp_user_quick_links(user_id);

    CREATE TABLE IF NOT EXISTS pp_feedback_ratings (
      id TEXT PRIMARY KEY,
      feedback_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      target_name TEXT NOT NULL,
      rating INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_supply_batches (
      id TEXT PRIMARY KEY,
      supply_id TEXT,
      supply_name TEXT NOT NULL,
      batch_code TEXT,
      quantity REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'pcs',
      expiry_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_waitlist (
      id TEXT PRIMARY KEY,
      guest_name TEXT NOT NULL,
      guest_phone TEXT,
      pax INTEGER NOT NULL DEFAULT 2,
      quoted_wait_mins INTEGER NOT NULL DEFAULT 15,
      status TEXT NOT NULL DEFAULT 'waiting',
      notes TEXT,
      notified_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_gift_cards (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      recipient_name TEXT,
      recipient_phone TEXT,
      initial_balance REAL NOT NULL DEFAULT 0,
      balance REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      expires_at TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_gift_card_ledger (
      id TEXT PRIMARY KEY,
      card_id TEXT NOT NULL,
      delta REAL NOT NULL,
      balance_after REAL NOT NULL,
      kind TEXT NOT NULL,
      reference TEXT,
      actor_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_shift_rosters (
      id TEXT PRIMARY KEY,
      staff_name TEXT NOT NULL,
      shift_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      hourly_rate REAL NOT NULL DEFAULT 0,
      role_label TEXT,
      notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_aggregator_connectors (
      provider TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'middleware',
      middleware_preset TEXT NOT NULL DEFAULT 'urbanpiper',
      api_base_url TEXT NOT NULL DEFAULT '',
      store_id TEXT NOT NULL DEFAULT '',
      api_key TEXT NOT NULL DEFAULT '',
      webhook_secret TEXT NOT NULL DEFAULT '',
      menu_sync_enabled INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'disconnected',
      last_event_at TEXT,
      last_error TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pp_fb_ratings_fb ON pp_feedback_ratings(feedback_id);
    CREATE INDEX IF NOT EXISTS idx_pp_batches_expiry ON pp_supply_batches(expiry_date);
    CREATE INDEX IF NOT EXISTS idx_pp_waitlist_status ON pp_waitlist(status);
    CREATE INDEX IF NOT EXISTS idx_pp_gc_code ON pp_gift_cards(code);
    CREATE INDEX IF NOT EXISTS idx_pp_shift_date ON pp_shift_rosters(shift_date);

    CREATE TABLE IF NOT EXISTS pp_sales_targets (
      id TEXT PRIMARY KEY,
      daily_target REAL NOT NULL DEFAULT 0,
      monthly_target REAL NOT NULL DEFAULT 0,
      alert_enabled INTEGER NOT NULL DEFAULT 0,
      alert_after_hour INTEGER NOT NULL DEFAULT 18,
      alert_sent_date TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_supply_price_history (
      id TEXT PRIMARY KEY,
      supply_id TEXT,
      supply_name TEXT NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'pcs',
      vendor_name TEXT,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_category_schedules (
      category_id TEXT PRIMARY KEY,
      category_name TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_channel_prices (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      channel TEXT NOT NULL,
      price REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      UNIQUE(product_id, channel)
    );

    CREATE TABLE IF NOT EXISTS pp_delivery_zones (
      id TEXT PRIMARY KEY,
      zone_name TEXT NOT NULL,
      pincodes TEXT NOT NULL DEFAULT '',
      min_km REAL NOT NULL DEFAULT 0,
      max_km REAL NOT NULL DEFAULT 5,
      delivery_fee REAL NOT NULL DEFAULT 0,
      min_order REAL NOT NULL DEFAULT 0,
      eta_mins INTEGER NOT NULL DEFAULT 30,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pp_aggregator_payouts (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      period_from TEXT NOT NULL,
      period_to TEXT NOT NULL,
      gross_sales REAL NOT NULL DEFAULT 0,
      commission_pct REAL NOT NULL DEFAULT 0,
      commission_amount REAL NOT NULL DEFAULT 0,
      gst_tds_amount REAL NOT NULL DEFAULT 0,
      discounts_ads_amount REAL NOT NULL DEFAULT 0,
      net_expected REAL NOT NULL DEFAULT 0,
      actual_received REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pp_sph_name ON pp_supply_price_history(supply_name, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_pp_cp_prod ON pp_channel_prices(product_id);
    CREATE INDEX IF NOT EXISTS idx_pp_payout_prov ON pp_aggregator_payouts(provider, period_from);

    CREATE TABLE IF NOT EXISTS pp_custom_clouds (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      provider_type TEXT NOT NULL DEFAULT 's3',
      endpoint_url TEXT NOT NULL DEFAULT '',
      bucket_or_folder TEXT NOT NULL DEFAULT '',
      access_key TEXT NOT NULL DEFAULT '',
      secret_key TEXT NOT NULL DEFAULT '',
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_tested_at TEXT,
      last_status TEXT,
      created_at TEXT NOT NULL
    );
  `);

  const ts = new Date().toISOString();
  const insertAcct = db.prepare(`
    INSERT OR IGNORE INTO pp_accounts
      (id, code, name, account_type, group_name, normal_balance, opening_balance, is_system, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, 1, 1, ?)
  `);
  for (const [code, name, type, group, normal] of DEFAULT_ACCOUNTS) {
    insertAcct.run(`acct-${code}`, code, name, type, group, normal, ts);
  }

  const defaultSettings: Array<[string, string]> = [
    ['auto_consume_recipe', 'true'],
    ['low_stock_kitchen_alert', 'true'],
    ['reverse_consume_on_online_cancel', 'true'],
    ['po_display_tax', 'true'],
    ['po_block_below_moq', 'false'],
    ['po_date_policy', 'today'],
    ['purchase_invoice_label', 'Purchase Invoice'],
    ['sales_invoice_label', 'Tax Invoice'],
    ['transfer_pdf_label', 'Transfer Challan'],
    ['invoice_rounding_mode', 'normal'],
    ['enable_cess_tax', 'false'],
    ['enable_crate_weight', 'false'],
    ['physical_stock_audit', 'true'],
  ];
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO pp_inventory_settings (key, value, updated_at) VALUES (?, ?, ?)',
  );
  for (const [k, v] of defaultSettings) {
    insertSetting.run(k, v, ts);
  }
}
