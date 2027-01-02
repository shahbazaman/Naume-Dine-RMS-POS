import { Router, Request, Response } from 'express';
import expressRateLimit from 'express-rate-limit';
import QRCode from 'qrcode';
import { getDatabase, getSettingValue } from '../db';
import { requirePermission } from '../services/authorization';

export const publicQrMenuRoutes = Router();

const publicMenuRateLimit = expressRateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});

interface PublicMenuVariant {
  name: string;
  price: number;
  soldOut: boolean;
}

interface PublicMenuAddon {
  name: string;
  price: number;
}

interface PublicMenuItem {
  id: string;
  name: string;
  description: string;
  price: number;
  categoryId: string | null;
  dietaryTags: string[];
  soldOut: boolean;
  hasImage: boolean;
  featured?: boolean;
  variants: PublicMenuVariant[];
  addons: Array<{ groupName: string; options: PublicMenuAddon[] }>;
}

interface PublicMenuCategory {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
}

interface PublicMenuPromoBanner {
  enabled: boolean;
  title: string;
  subtitle: string;
}

interface PublicMenuPayload {
  storeName: string;
  logoDataUrl: string | null;
  currencySymbol: string;
  categories: PublicMenuCategory[];
  items: PublicMenuItem[];
  featuredIds: string[];
  promoBanner: PublicMenuPromoBanner;
  generatedAt: string;
}

function readBrandingSetting(key: string): string {
  try {
    const row = getDatabase()
      .prepare('SELECT value FROM pp_inventory_settings WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row?.value || '';
  } catch {
    return '';
  }
}

function parseTags(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map((v) => String(v).trim()).filter(Boolean);
  } catch {
    // Fall back to comma-separated tags
  }
  return raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildPublicMenuPayload(): PublicMenuPayload {
  const db = getDatabase();
  const storeName =
    readBrandingSetting('branding_client_name') ||
    getSettingValue('business_name') ||
    getSettingValue('store_name') ||
    'Restaurant Menu';
  const rawLogo =
    readBrandingSetting('branding_client_logo') || getSettingValue('receipt_logo') || '';
  const logoDataUrl = rawLogo.startsWith('data:image/') ? rawLogo : null;
  const currencySymbol = getSettingValue('currency_symbol') || '₹';

  const rawCategories = db
    .prepare(
      `SELECT id, name, COALESCE(description, '') AS description, COALESCE(sort_order, 0) AS sortOrder
       FROM categories
       WHERE is_active = 1 AND deleted_at IS NULL
       ORDER BY sort_order ASC, name ASC`,
    )
    .all() as PublicMenuCategory[];

  // Time-of-day menu scheduling: hide a category only when an enabled schedule exists and now is outside it.
  let hiddenCategoryIds = new Set<string>();
  try {
    const schedules = db
      .prepare(
        'SELECT category_id, start_time, end_time FROM pp_category_schedules WHERE enabled = 1',
      )
      .all() as Array<{ category_id: string; start_time: string; end_time: string }>;
    if (schedules.length > 0) {
      const now = new Date();
      const cur = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      hiddenCategoryIds = new Set(
        schedules
          .filter((s) =>
            s.start_time <= s.end_time
              ? cur < s.start_time || cur > s.end_time
              : cur < s.start_time && cur > s.end_time,
          )
          .map((s) => s.category_id),
      );
    }
  } catch {
    // Table may not exist before suite init.
  }
  const categories = rawCategories.filter((c) => !hiddenCategoryIds.has(c.id));

  const activeCategoryIds = new Set(categories.map((c) => c.id));

  const products = db
    .prepare(
      `SELECT id, category_id, name, COALESCE(description, '') AS description,
              price, image_url, ai_generated_image, track_inventory, stock_quantity, dietary_tags
       FROM products
       WHERE is_active = 1 AND deleted_at IS NULL
       ORDER BY sort_order ASC, name ASC`,
    )
    .all() as Array<{
    id: string;
    category_id: string | null;
    name: string;
    description: string;
    price: number;
    image_url: string | null;
    ai_generated_image: string | null;
    track_inventory: number;
    stock_quantity: number;
    dietary_tags: string | null;
  }>;

  const variants = db
    .prepare(
      `SELECT product_id, name, price, track_inventory, stock_quantity
       FROM product_variants
       WHERE is_active = 1 AND archived_at IS NULL
       ORDER BY sort_order ASC, name ASC`,
    )
    .all() as Array<{
    product_id: string;
    name: string;
    price: number;
    track_inventory: number;
    stock_quantity: number;
  }>;

  const variantsByProduct = new Map<string, PublicMenuVariant[]>();
  for (const v of variants) {
    const list = variantsByProduct.get(v.product_id) || [];
    list.push({
      name: v.name,
      price: Number(v.price || 0),
      soldOut: Boolean(v.track_inventory) && Number(v.stock_quantity || 0) <= 0,
    });
    variantsByProduct.set(v.product_id, list);
  }

  const addonRows = db
    .prepare(
      `SELECT agp.product_id AS productId, ag.id AS groupId, ag.name AS groupName,
              a.name AS addonName, a.price AS addonPrice
       FROM addon_group_product agp
       JOIN addon_groups ag ON ag.id = agp.addon_group_id AND ag.is_active = 1
       JOIN addons a ON a.addon_group_id = ag.id AND a.is_active = 1
       ORDER BY ag.sort_order ASC, a.sort_order ASC, a.name ASC`,
    )
    .all() as Array<{
    productId: string;
    groupId: string;
    groupName: string;
    addonName: string;
    addonPrice: number;
  }>;

  const addonsByProduct = new Map<
    string,
    Map<string, { groupName: string; options: PublicMenuAddon[] }>
  >();
  for (const row of addonRows) {
    let groups = addonsByProduct.get(row.productId);
    if (!groups) {
      groups = new Map();
      addonsByProduct.set(row.productId, groups);
    }
    let group = groups.get(row.groupId);
    if (!group) {
      group = { groupName: row.groupName, options: [] };
      groups.set(row.groupId, group);
    }
    group.options.push({ name: row.addonName, price: Number(row.addonPrice || 0) });
  }

  const items: PublicMenuItem[] = products
    .filter((p) => !p.category_id || activeCategoryIds.has(p.category_id))
    .map((p) => {
      const pVariants = variantsByProduct.get(p.id) || [];
      const groupMap = addonsByProduct.get(p.id);
      return {
        id: p.id,
        name: p.name,
        description: p.description || '',
        price: Number(p.price || 0),
        categoryId: p.category_id,
        dietaryTags: parseTags(p.dietary_tags),
        soldOut:
          pVariants.length > 0
            ? pVariants.every((v) => v.soldOut)
            : Boolean(p.track_inventory) && Number(p.stock_quantity || 0) <= 0,
        hasImage: Boolean(p.image_url || p.ai_generated_image),
        variants: pVariants,
        addons: groupMap ? [...groupMap.values()] : [],
      };
    });

  let featuredIds: string[] = [];
  let promoBanner: PublicMenuPromoBanner = { enabled: false, title: '', subtitle: '' };
  try {
    const parsed = JSON.parse(readBrandingSetting('qr_menu_featured_ids') || '[]');
    if (Array.isArray(parsed)) featuredIds = parsed.map(String);
  } catch {
    featuredIds = [];
  }
  try {
    const parsed = JSON.parse(readBrandingSetting('qr_menu_promo_banner') || '{}');
    if (parsed && typeof parsed === 'object') {
      promoBanner = {
        enabled: Boolean(parsed.enabled),
        title: String(parsed.title || ''),
        subtitle: String(parsed.subtitle || ''),
      };
    }
  } catch {
    // Keep defaults
  }
  const featuredSet = new Set(featuredIds);
  const itemsWithFeatured = items.map((item) => ({
    ...item,
    featured: featuredSet.has(item.id),
  }));

  return {
    storeName,
    logoDataUrl,
    currencySymbol,
    categories,
    items: itemsWithFeatured,
    featuredIds,
    promoBanner,
    generatedAt: new Date().toISOString(),
  };
}

function validateQrUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function renderStaticMenuHtml(payload: PublicMenuPayload): string {
  const safeStore = escapeHtml(payload.storeName);
  const safeSym = escapeHtml(payload.currencySymbol);
  const byCat = new Map<string, PublicMenuItem[]>();
  for (const item of payload.items) {
    const key = item.categoryId || '__uncat__';
    const list = byCat.get(key) || [];
    list.push(item);
    byCat.set(key, list);
  }
  const sections: Array<{ name: string; items: PublicMenuItem[] }> = [];
  for (const cat of payload.categories) {
    const list = byCat.get(cat.id);
    if (list && list.length > 0) sections.push({ name: cat.name, items: list });
  }
  const uncat = byCat.get('__uncat__');
  if (uncat && uncat.length > 0) sections.push({ name: 'More Items', items: uncat });

  const sectionHtml = sections
    .map(
      (sec) => `
      <section class="sec" data-cat="${escapeHtml(sec.name)}">
        <h2>${escapeHtml(sec.name)}</h2>
        ${sec.items
          .map(
            (item) => `
          <div class="item" data-search="${escapeHtml((item.name + ' ' + item.description + ' ' + sec.name).toLowerCase())}">
            <div class="row">
              <div>
                <div class="name">${escapeHtml(item.name)}${item.soldOut ? ' <span class="sold">Sold out</span>' : ''}</div>
                ${item.description ? `<div class="desc">${escapeHtml(item.description)}</div>` : ''}
                ${item.variants.length > 0 ? `<div class="meta">${item.variants.map((v) => `${escapeHtml(v.name)}: ${safeSym}${v.price.toFixed(2)}`).join(' · ')}</div>` : ''}
                ${item.addons.map((g) => `<div class="meta">${escapeHtml(g.groupName)}: ${g.options.map((o) => `${escapeHtml(o.name)} (+${safeSym}${o.price.toFixed(2)})`).join(', ')}</div>`).join('')}
              </div>
              <div class="price">${safeSym}${item.price.toFixed(2)}</div>
            </div>
          </div>`,
          )
          .join('')}
      </section>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeStore} — Digital Menu</title>
<style>
  *{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#faf8f5;color:#1c1917}
  header{background:#ffffff;border-bottom:1px solid #e7e5e4;padding:18px 16px;text-align:center;position:sticky;top:0;z-index:10}
  header img{width:56px;height:56px;object-fit:contain;border-radius:12px;margin-bottom:8px}
  h1{margin:0;font-size:20px}
  .search{margin:12px auto 0;max-width:480px;width:100%;padding:10px 12px;border:1px solid #d6d3d1;border-radius:10px;font-size:14px}
  main{max-width:720px;margin:0 auto;padding:16px 16px 48px}
  h2{font-size:16px;margin:20px 0 10px;padding-bottom:6px;border-bottom:2px solid #e7e5e4}
  .item{background:#fff;border:1px solid #e7e5e4;border-radius:12px;padding:12px 14px;margin-bottom:10px}
  .row{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
  .name{font-weight:600;font-size:15px}
  .desc{font-size:13px;color:#57534e;margin-top:4px}
  .meta{font-size:12px;color:#78716c;margin-top:4px}
  .price{font-weight:700;white-space:nowrap;font-size:15px}
  .sold{font-size:11px;background:#fee2e2;color:#b91c1c;padding:2px 6px;border-radius:999px;margin-left:6px}
  footer{text-align:center;font-size:12px;color:#78716c;padding:20px}
</style>
</head>
<body>
<header>
  ${payload.logoDataUrl ? `<img src="${escapeHtml(payload.logoDataUrl)}" alt="${safeStore}" />` : ''}
  <h1>${safeStore}</h1>
  <input id="q" class="search" type="search" placeholder="Search dishes..." />
</header>
<main>${sectionHtml || '<p style="text-align:center;color:#78716c">No menu items published yet.</p>'}</main>
<footer>Powered by Naume RMS and POS</footer>
<script>
const q=document.getElementById('q');
q.addEventListener('input',()=>{
  const v=q.value.trim().toLowerCase();
  document.querySelectorAll('.item').forEach(el=>{
    el.style.display=!v||el.dataset.search.includes(v)?'':'none';
  });
  document.querySelectorAll('.sec').forEach(sec=>{
    const vis=[...sec.querySelectorAll('.item')].some(i=>i.style.display!=='none');
    sec.style.display=vis?'':'none';
  });
});
</script>
</body>
</html>`;
}

// Public read-only endpoint — exempt from JWT auth in main/server.ts by exact GET path.
publicQrMenuRoutes.get('/public', publicMenuRateLimit, (_req: Request, res: Response) => {
  try {
    const payload = buildPublicMenuPayload();
    res.setHeader('Cache-Control', 'no-store');
    res.json(payload);
  } catch (err) {
    console.error('[QR Menu] public load failed:', err);
    res.status(500).json({ error: 'Could not load menu' });
  }
});

// Authenticated offline QR generator for any http/https menu URL (e.g. Tailscale Funnel or LAN HTTPS).
publicQrMenuRoutes.get(
  '/qr',
  requirePermission('settings.view'),
  async (req: Request, res: Response) => {
    const validUrl = validateQrUrl(req.query.url);
    if (!validUrl) {
      res.status(400).json({ error: 'Enter a valid http:// or https:// menu URL.' });
      return;
    }
    try {
      const [svg, pngDataUrl] = await Promise.all([
        QRCode.toString(validUrl, { type: 'svg', margin: 2, width: 280 }),
        QRCode.toDataURL(validUrl, { margin: 2, width: 512 }),
      ]);
      res.json({ url: validUrl, svg, pngDataUrl });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'QR generation failed' });
    }
  },
);

// Authenticated single-file HTML snapshot for free 24x7 static hosting (GitHub/Cloudflare Pages).
publicQrMenuRoutes.get(
  '/export.html',
  requirePermission('settings.view'),
  (_req: Request, res: Response) => {
    try {
      const payload = buildPublicMenuPayload();
      const html = renderStaticMenuHtml(payload);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="digital-menu.html"');
      res.send(html);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Export failed' });
    }
  },
);
