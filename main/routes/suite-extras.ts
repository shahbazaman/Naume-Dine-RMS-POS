import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { getDatabase } from '../db';
import { requireAnyPermission, requirePermission } from '../services/authorization';
import { suiteActorId } from './suite-shared';

export const suiteExtrasRoutes = Router();

function nowIso(): string {
  return new Date().toISOString();
}

function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

// Product Petpooja Meta (Short Code, Dietary, Billing Behaviour, SAP, Packing Charge, Prep Time)
suiteExtrasRoutes.get('/product-meta', requirePermission('catalog.manage'), (_req, res) => {
  const rows = getDatabase()
    .prepare(
      `SELECT p.id AS product_id, p.name, p.price, p.hsn_code, c.name AS category_name,
              m.short_code, m.dietary_tag, m.gst_supply_type, m.sap_code, m.packing_charge,
              m.min_prep_minutes, m.online_display_name, m.menu_group_id,
              COALESCE(m.ignore_tax, 0) AS ignore_tax,
              COALESCE(m.ignore_discount, 0) AS ignore_discount,
              COALESCE(m.ignore_packing, 0) AS ignore_packing,
              COALESCE(m.ask_quantity, 0) AS ask_quantity,
              COALESCE(m.ask_price, 0) AS ask_price,
              COALESCE(m.channels_json, '["dine_in","takeaway","delivery"]') AS channels_json
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN pp_product_meta m ON m.product_id = p.id
       WHERE p.deleted_at IS NULL
       ORDER BY p.name ASC`,
    )
    .all();
  res.json(rows);
});

suiteExtrasRoutes.put(
  '/product-meta/:productId',
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    const productId = String(req.params.productId);
    const db = getDatabase();
    const ts = nowIso();
    db.prepare(
      `INSERT INTO pp_product_meta
     (product_id, short_code, dietary_tag, gst_supply_type, sap_code, packing_charge, min_prep_minutes, online_display_name, menu_group_id, ignore_tax, ignore_discount, ignore_packing, ask_quantity, ask_price, channels_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(product_id) DO UPDATE SET
       short_code = excluded.short_code,
       dietary_tag = excluded.dietary_tag,
       gst_supply_type = excluded.gst_supply_type,
       sap_code = excluded.sap_code,
       packing_charge = excluded.packing_charge,
       min_prep_minutes = excluded.min_prep_minutes,
       online_display_name = excluded.online_display_name,
       menu_group_id = excluded.menu_group_id,
       ignore_tax = excluded.ignore_tax,
       ignore_discount = excluded.ignore_discount,
       ignore_packing = excluded.ignore_packing,
       ask_quantity = excluded.ask_quantity,
       ask_price = excluded.ask_price,
       channels_json = excluded.channels_json,
       updated_at = excluded.updated_at`,
    ).run(
      productId,
      req.body?.short_code || null,
      req.body?.dietary_tag || null,
      String(req.body?.gst_supply_type || 'services'),
      req.body?.sap_code || null,
      Number(req.body?.packing_charge || 0),
      req.body?.min_prep_minutes != null && req.body.min_prep_minutes !== ''
        ? Number(req.body.min_prep_minutes)
        : null,
      req.body?.online_display_name || null,
      req.body?.menu_group_id || null,
      req.body?.ignore_tax ? 1 : 0,
      req.body?.ignore_discount ? 1 : 0,
      req.body?.ignore_packing ? 1 : 0,
      req.body?.ask_quantity ? 1 : 0,
      req.body?.ask_price ? 1 : 0,
      JSON.stringify(
        Array.isArray(req.body?.channels) ? req.body.channels : ['dine_in', 'takeaway', 'delivery'],
      ),
      ts,
    );
    if (typeof req.body?.hsn_code === 'string') {
      db.prepare('UPDATE products SET hsn_code = ? WHERE id = ?').run(
        req.body.hsn_code.trim() || null,
        productId,
      );
    }
    res.json({ saved: true, product_id: productId });
  },
);

// Menu Groupings (Food / Beverage / Liquor)
suiteExtrasRoutes.get('/menu-groups', requirePermission('catalog.manage'), (_req, res) => {
  res.json(getDatabase().prepare('SELECT * FROM pp_menu_groups ORDER BY name ASC').all());
});

suiteExtrasRoutes.post(
  '/menu-groups',
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Group name required' });
    const id = `mg-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        'INSERT INTO pp_menu_groups (id, name, kot_prefix, separate_bill, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)',
      )
      .run(id, name, req.body?.kot_prefix || null, req.body?.separate_bill ? 1 : 0, nowIso());
    res.status(201).json({ id, name });
  },
);

// Order Preferences (item_note / cooking_pref / order_note / allergen)
suiteExtrasRoutes.get('/order-preferences', requirePermission('catalog.manage'), (_req, res) => {
  res.json(
    getDatabase()
      .prepare('SELECT * FROM pp_order_preferences ORDER BY pref_type ASC, label ASC')
      .all(),
  );
});

suiteExtrasRoutes.post(
  '/order-preferences',
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    const label = String(req.body?.label || '').trim();
    const prefType = String(req.body?.pref_type || 'item_note');
    if (!label) return res.status(400).json({ error: 'Label required' });
    const id = `op-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        'INSERT INTO pp_order_preferences (id, pref_type, label, is_active, created_at) VALUES (?, ?, ?, 1, ?)',
      )
      .run(id, prefType, label, nowIso());
    res.status(201).json({ id, pref_type: prefType, label });
  },
);

suiteExtrasRoutes.delete(
  '/order-preferences/:id',
  requirePermission('catalog.manage'),
  (req, res) => {
    getDatabase()
      .prepare('DELETE FROM pp_order_preferences WHERE id = ?')
      .run(String(req.params.id));
    res.json({ deleted: true });
  },
);

// Customer Feedback & Complaints (phones auto-masked!)
suiteExtrasRoutes.get('/feedback', requirePermission('customers.view'), (_req, res) => {
  const rows = getDatabase()
    .prepare('SELECT * FROM pp_feedback ORDER BY created_at DESC LIMIT 100')
    .all() as Array<{
    customer_phone: string | null;
  }>;
  res.json(
    rows.map((r) => ({
      ...r,
      customer_phone_masked: maskPhone(r.customer_phone),
      customer_phone: undefined,
    })),
  );
});

suiteExtrasRoutes.post(
  '/feedback',
  requirePermission('customers.view'),
  (req: Request, res: Response) => {
    const comment = String(req.body?.comment || '').trim();
    if (!comment) return res.status(400).json({ error: 'Comment required' });
    const id = `fb-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        `INSERT INTO pp_feedback (id, feedback_type, customer_name, customer_phone, order_number, rating, comment, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
      )
      .run(
        id,
        String(req.body?.feedback_type || 'feedback'),
        req.body?.customer_name || null,
        req.body?.customer_phone || null,
        req.body?.order_number || null,
        req.body?.rating != null ? Number(req.body.rating) : null,
        comment,
        nowIso(),
      );
    res.status(201).json({ id });
  },
);

// Pinned Quick Links (max 5 slots per user)
suiteExtrasRoutes.get(
  '/quick-links',
  requireAnyPermission('pos.use', 'dashboard.view', 'orders.read', 'settings.view'),
  (req: Request, res: Response) => {
    const uid = suiteActorId(req) || 'anon';
    const rows = getDatabase()
      .prepare(
        'SELECT * FROM pp_user_quick_links WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC',
      )
      .all(uid);
    res.json(rows);
  },
);

suiteExtrasRoutes.post(
  '/quick-links',
  requireAnyPermission('pos.use', 'dashboard.view', 'orders.read', 'settings.view'),
  (req: Request, res: Response) => {
    const uid = suiteActorId(req) || 'anon';
    const label = String(req.body?.label || '').trim();
    const href = String(req.body?.href || '').trim();
    if (!label || !href.startsWith('/'))
      return res.status(400).json({ error: 'Valid label and internal /path required' });
    const db = getDatabase();
    const count = (
      db.prepare('SELECT COUNT(*) AS cnt FROM pp_user_quick_links WHERE user_id = ?').get(uid) as {
        cnt: number;
      }
    ).cnt;
    if (count >= 5) return res.status(400).json({ error: 'Maximum 5 pinned quick links allowed' });
    const id = `ql-${randomUUID().slice(0, 8)}`;
    db.prepare(
      'INSERT INTO pp_user_quick_links (id, user_id, label, href, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, uid, label, href, count, nowIso());
    res.status(201).json({ id, label, href });
  },
);

suiteExtrasRoutes.delete(
  '/quick-links/:id',
  requireAnyPermission('pos.use', 'dashboard.view', 'orders.read', 'settings.view'),
  (req: Request, res: Response) => {
    const uid = suiteActorId(req) || 'anon';
    getDatabase()
      .prepare('DELETE FROM pp_user_quick_links WHERE id = ? AND user_id = ?')
      .run(String(req.params.id), uid);
    res.json({ deleted: true });
  },
);

// Client Branding (Client Name, Client Logo, Software Name) stored in pp_inventory_settings (zero migration change)
const BRANDING_KEYS = [
  'branding_client_name',
  'branding_client_logo',
  'branding_software_name',
] as const;
const DEFAULT_SOFTWARE_NAME = 'Naume RMS and POS';

function isSafeLogoUrl(url: string): boolean {
  if (!url) return true;
  if (url.length > 2_200_000) return false;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(url)) return true;
  if (/^https?:\/\/[^\s"'<>]+$/i.test(url)) return true;
  return false;
}

suiteExtrasRoutes.get(
  '/branding',
  requireAnyPermission('pos.use', 'dashboard.view', 'orders.read', 'settings.view', 'kitchen.use'),
  (_req: Request, res: Response) => {
    const rows = getDatabase()
      .prepare('SELECT key, value FROM pp_inventory_settings WHERE key IN (?, ?, ?)')
      .all(...BRANDING_KEYS) as Array<{ key: string; value: string }>;
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    res.json({
      client_name: map.branding_client_name || '',
      client_logo: map.branding_client_logo || '',
      software_name: map.branding_software_name || DEFAULT_SOFTWARE_NAME,
    });
  },
);

suiteExtrasRoutes.put(
  '/branding',
  requirePermission('settings.manage'),
  (req: Request, res: Response) => {
    const clientName = String(req.body?.client_name ?? '')
      .trim()
      .slice(0, 120);
    const clientLogo = String(req.body?.client_logo ?? '').trim();
    const softwareName =
      String(req.body?.software_name ?? '')
        .trim()
        .slice(0, 120) || DEFAULT_SOFTWARE_NAME;
    if (!isSafeLogoUrl(clientLogo)) {
      return res
        .status(400)
        .json({ error: 'Logo must be a PNG/JPG/WebP image under 1.5 MB or a valid http(s) URL.' });
    }
    const db = getDatabase();
    const ts = nowIso();
    const stmt = db.prepare(
      `INSERT INTO pp_inventory_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    stmt.run('branding_client_name', clientName, ts);
    stmt.run('branding_client_logo', clientLogo, ts);
    stmt.run('branding_software_name', softwareName, ts);
    res.json({
      saved: true,
      client_name: clientName,
      client_logo: clientLogo,
      software_name: softwareName,
    });
  },
);

// Branch Profile Clone Bundle (settings + branding + categories + products; excludes orders/bills/customers/secrets)
const CLONE_SAFE_SETTINGS = new Set([
  'order_number_prefix',
  'order_number_pattern',
  'order_number_include_date',
  'order_number_reset_daily',
  'invoice_number_prefix',
  'invoice_number_pattern',
  'invoice_number_include_period',
  'invoice_number_reset_period',
  'invoice_financial_year_start_month',
  'invoice_financial_year_start_day',
  'bill_template',
  'bill_footer_message',
  'service_model',
  'tables_required',
  'billing_type',
  'tax_enabled',
  'tax_inclusive',
  'loyalty_enabled',
  'global_cashback_percent',
  'loyalty_fractional_points',
  'auto_86_enabled',
  'owner_alert_void_enabled',
  'owner_alert_threshold',
  'split_checks_enabled',
]);

suiteExtrasRoutes.get(
  '/branch-profile/export',
  requirePermission('settings.manage'),
  (_req: Request, res: Response) => {
    const db = getDatabase();
    const settingRows = db.prepare('SELECT key, value FROM settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const settings = Object.fromEntries(
      settingRows.filter((r) => CLONE_SAFE_SETTINGS.has(r.key)).map((r) => [r.key, r.value]),
    );
    const brandingRows = db
      .prepare('SELECT key, value FROM pp_inventory_settings WHERE key IN (?, ?, ?)')
      .all(...BRANDING_KEYS) as Array<{ key: string; value: string }>;
    const branding = Object.fromEntries(brandingRows.map((r) => [r.key, r.value]));
    const categories = db
      .prepare(
        'SELECT name, description, sort_order, color FROM categories WHERE deleted_at IS NULL ORDER BY sort_order ASC, name ASC',
      )
      .all();
    const products = db
      .prepare(
        `SELECT p.name, p.price, p.description, p.sort_order, p.sku, p.barcode, p.hsn_code, c.name AS category_name
         FROM products p LEFT JOIN categories c ON c.id = p.category_id
         WHERE p.deleted_at IS NULL
         ORDER BY p.sort_order ASC, p.name ASC`,
      )
      .all();
    const bundle = {
      format: 'naume-branch-profile-v1',
      exportedAt: nowIso(),
      settings,
      branding,
      categories,
      products,
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="branch-profile.json"');
    res.send(JSON.stringify(bundle, null, 2));
  },
);

suiteExtrasRoutes.post(
  '/branch-profile/import',
  requirePermission('settings.manage'),
  (req: Request, res: Response) => {
    const bundle = req.body;
    if (!bundle || bundle.format !== 'naume-branch-profile-v1') {
      return res.status(400).json({ error: 'Invalid branch profile file format.' });
    }
    const db = getDatabase();
    const ts = nowIso();
    let settingsUpdated = 0;
    let categoriesAdded = 0;
    let productsAdded = 0;
    const tx = db.transaction(() => {
      const upsertSetting = db.prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      );
      for (const [k, v] of Object.entries(bundle.settings || {})) {
        if (!CLONE_SAFE_SETTINGS.has(k) || typeof v !== 'string') continue;
        upsertSetting.run(k, v, ts);
        settingsUpdated++;
      }
      if (bundle.branding && typeof bundle.branding === 'object') {
        const upsertBrand = db.prepare(
          `INSERT INTO pp_inventory_settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        );
        for (const k of BRANDING_KEYS) {
          const val = (bundle.branding as Record<string, unknown>)[k];
          if (typeof val === 'string' && (k !== 'branding_client_logo' || isSafeLogoUrl(val))) {
            upsertBrand.run(k, val, ts);
          }
        }
      }
      const catIdByName = new Map<string, string | number>();
      for (const c of db
        .prepare('SELECT id, name FROM categories WHERE deleted_at IS NULL')
        .all() as Array<{
        id: string | number;
        name: string;
      }>) {
        catIdByName.set(c.name.toLowerCase(), c.id);
      }
      for (const c of Array.isArray(bundle.categories) ? bundle.categories : []) {
        const name = String(c?.name || '').trim();
        if (!name || catIdByName.has(name.toLowerCase())) continue;
        const newCatId = randomUUID();
        db.prepare(
          'INSERT INTO categories (id, name, description, sort_order, color, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
        ).run(
          newCatId,
          name,
          String(c.description || ''),
          Number(c.sort_order || 0),
          String(c.color || ''),
          ts,
          ts,
        );
        catIdByName.set(name.toLowerCase(), newCatId);
        categoriesAdded++;
      }
      const existingProducts = new Set(
        (
          db.prepare('SELECT name FROM products WHERE deleted_at IS NULL').all() as Array<{
            name: string;
          }>
        ).map((p) => p.name.toLowerCase()),
      );
      for (const p of Array.isArray(bundle.products) ? bundle.products : []) {
        const name = String(p?.name || '').trim();
        if (!name || existingProducts.has(name.toLowerCase())) continue;
        const catId = p.category_name
          ? (catIdByName.get(String(p.category_name).toLowerCase()) ?? null)
          : null;
        db.prepare(
          'INSERT INTO products (id, name, price, description, category_id, sort_order, sku, barcode, hsn_code, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
        ).run(
          randomUUID(),
          name,
          Math.max(0, Number(p.price || 0)),
          String(p.description || ''),
          catId,
          Number(p.sort_order || 0),
          p.sku ? String(p.sku) : null,
          p.barcode ? String(p.barcode) : null,
          p.hsn_code ? String(p.hsn_code) : null,
          ts,
          ts,
        );
        existingProducts.add(name.toLowerCase());
        productsAdded++;
      }
    });
    tx();
    res.json({ imported: true, settingsUpdated, categoriesAdded, productsAdded });
  },
);
