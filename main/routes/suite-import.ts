import { Router } from 'express';
import { randomUUID } from 'crypto';
import ExcelJS from 'exceljs';
import { getDatabase, getSettingValue, withTxn } from '../db';
import { requirePermission } from '../services/authorization';
import { parsePhoneE164 } from '../lib/phone';
import { suiteActorId, suiteNowIso, suiteTodayDate } from './suite-shared';

export type ImportDataset = 'menu' | 'customers' | 'inventory' | 'expenses';
type RequestedDataset = 'auto' | ImportDataset;

const ALIASES: Record<ImportDataset, Record<string, string[]>> = {
  menu: {
    name: ['item name', 'name', 'product name', 'online display name', 'item', 'dish name'],
    category: ['category', 'category name', 'group', 'main category', 'menu category'],
    price: ['price', 'selling price', 'sale price', 'rate', 'mrp', 'base price'],
    cost: ['cost', 'purchase price', 'cost price', 'making cost'],
    sku: ['short code', 'shortcode', 'sku', 'item code', 'code', 'plu'],
    hsn: ['hsn', 'hsn code', 'sac', 'sac code', 'sap code'],
    tax: ['gst', 'gst %', 'gst%', 'tax', 'tax rate', 'tax %', 'tax percentage'],
    dietary: ['attribute', 'item type', 'dietary', 'veg/non-veg', 'food type', 'type'],
    description: ['description', 'item description', 'details'],
    barcode: ['barcode', 'bar code', 'ean'],
    active: ['active', 'in stock', 'available', 'is active', 'status'],
  },
  customers: {
    name: ['customer name', 'name', 'full name', 'guest name'],
    phone: ['phone', 'mobile', 'contact number', 'phone number', 'mobile number', 'contact'],
    email: ['email', 'email address', 'e-mail'],
    address: ['address', 'street', 'location', 'delivery address'],
    notes: ['notes', 'note', 'remarks', 'comment'],
    birthday: ['birthday', 'dob', 'date of birth'],
  },
  inventory: {
    name: ['raw material', 'material name', 'item name', 'supply name', 'name', 'ingredient'],
    unit: ['unit', 'base unit', 'purchase unit', 'uom', 'measurement unit'],
    stock: ['current stock', 'closing stock', 'stock', 'qty', 'quantity', 'opening stock'],
    minStock: ['minimum stock', 'min stock', 'reorder level', 'low stock threshold', 'min qty'],
    cost: ['unit cost', 'purchase rate', 'average cost', 'cost', 'rate', 'price'],
  },
  expenses: {
    date: ['date', 'incurred on', 'expense date', 'bill date'],
    category: ['category', 'expense category', 'head', 'ledger'],
    description: ['description', 'item', 'name', 'particulars', 'title'],
    payee: ['payee', 'vendor', 'supplier', 'vendor name', 'paid to'],
    amount: ['amount', 'total', 'total amount', 'net cost', 'value'],
    notes: ['notes', 'note', 'remarks', 'payment mode'],
  },
};

function normHeader(raw: string): string {
  return String(raw || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

/** RFC-4180 CSV parser supporting quotes, escaped quotes, embedded commas, CRLF/LF, and BOM. */
function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const cleaned = String(text || '').replace(/^\uFEFF/, '');
  const table: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) table.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) table.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) table.push(row);

  if (table.length === 0) return { headers: [], rows: [] };
  const headers = table[0];
  const rows = table.slice(1).map((cols) => {
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? '';
    });
    return rec;
  });
  return { headers, rows };
}

function buildMapping(dataset: ImportDataset, headers: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  const normalized = headers.map((h) => ({ raw: h, norm: normHeader(h) }));
  for (const [field, candidates] of Object.entries(ALIASES[dataset])) {
    const hit = normalized.find((h) => candidates.includes(h.norm));
    if (hit) map[field] = hit.raw;
  }
  return map;
}

function detectDataset(headers: string[]): ImportDataset {
  const scores: Array<{ dataset: ImportDataset; score: number }> = (
    ['menu', 'customers', 'inventory', 'expenses'] as ImportDataset[]
  ).map((dataset) => ({
    dataset,
    score: Object.keys(buildMapping(dataset, headers)).length,
  }));
  // Tie-break with distinctive headers.
  const norm = new Set(headers.map(normHeader));
  if (norm.has('phone') || norm.has('mobile') || norm.has('contact number')) return 'customers';
  if (
    norm.has('raw material') ||
    norm.has('material name') ||
    norm.has('opening stock') ||
    norm.has('closing stock') ||
    norm.has('base unit')
  ) {
    return 'inventory';
  }
  if (norm.has('expense category') || norm.has('incurred on') || norm.has('payee')) {
    return 'expenses';
  }
  scores.sort((a, b) => b.score - a.score);
  return scores[0]?.dataset || 'menu';
}

function parseNumber(raw: string | undefined, fallback = 0): number {
  const cleaned = String(raw ?? '')
    .replace(/[₹$,%\s]/g, '')
    .trim();
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function parseActive(raw: string | undefined): number {
  const v = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!v) return 1;
  if (['0', 'false', 'no', 'inactive', 'out of stock', 'disabled', 'n'].includes(v)) return 0;
  return 1;
}

function parseDietary(raw: string | undefined): string[] {
  const v = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!v) return [];
  if (v.includes('non')) return ['non_veg'];
  if (v.includes('egg')) return ['egg'];
  if (v.includes('jain')) return ['veg', 'jain'];
  if (v.includes('veg')) return ['veg'];
  return [];
}

function normalizeUnit(raw: string | undefined): string {
  const v = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(v)) return 'kg';
  if (['g', 'gm', 'gms', 'gram', 'grams'].includes(v)) return 'g';
  if (['l', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters'].includes(v)) return 'l';
  if (['ml', 'millilitre', 'milliliter'].includes(v)) return 'ml';
  return v || 'pcs';
}

function runImport(params: {
  dataset: RequestedDataset;
  csvText: string;
  updateExisting: boolean;
  apply: boolean;
  actorId: string | null;
}) {
  const { headers, rows } = parseCsv(params.csvText);
  if (headers.length === 0) {
    throw new Error('CSV is empty or missing a header row.');
  }
  const detectedDataset: ImportDataset =
    params.dataset === 'auto' ? detectDataset(headers) : params.dataset;
  const mapping = buildMapping(detectedDataset, headers);
  const db = getDatabase();
  const nowIso = suiteNowIso();
  const tenantCountry = getSettingValue('country') || 'IN';
  const currencyCode = getSettingValue('currency') || 'INR';

  const summary = {
    toCreate: 0,
    toUpdate: 0,
    toSkip: 0,
    categoriesCreated: 0,
    errors: [] as string[],
  };
  const sampleRows: Record<string, string | number>[] = [];

  const execute = () => {
    if (detectedDataset === 'menu') {
      const catCache = new Map<string, string>();
      const existingCats = db
        .prepare('SELECT id, name FROM categories WHERE deleted_at IS NULL')
        .all() as Array<{ id: string; name: string }>;
      for (const c of existingCats) catCache.set(c.name.trim().toLowerCase(), c.id);

      const getOrCreateCat = (catName: string): string => {
        const clean = catName.trim() || 'General';
        const key = clean.toLowerCase();
        const hit = catCache.get(key);
        if (hit) return hit;
        const id = randomUUID();
        summary.categoriesCreated += 1;
        if (params.apply) {
          db.prepare(
            `INSERT INTO categories (id, name, is_active, sort_order, created_at, updated_at) VALUES (?, ?, 1, 0, ?, ?)`,
          ).run(id, clean, nowIso, nowIso);
        }
        catCache.set(key, id);
        return id;
      };

      const findProduct = db.prepare(
        'SELECT id FROM products WHERE lower(name) = lower(?) AND deleted_at IS NULL LIMIT 1',
      );
      const insertProduct = db.prepare(
        `INSERT INTO products (id, category_id, name, description, price, cost, sku, barcode, hsn_code, tax_rate, dietary_tags, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const updateProduct = db.prepare(
        `UPDATE products SET category_id = ?, description = ?, price = ?, cost = ?, sku = ?, barcode = ?, hsn_code = ?, tax_rate = ?, dietary_tags = ?, is_active = ?, updated_at = ?
         WHERE id = ?`,
      );

      rows.forEach((r, idx) => {
        const name = (mapping.name ? r[mapping.name] : '').trim();
        if (!name) {
          summary.errors.push(`Row ${idx + 2}: missing item name`);
          return;
        }
        const category = (mapping.category ? r[mapping.category] : '').trim() || 'General';
        const price = Math.max(0, parseNumber(mapping.price ? r[mapping.price] : undefined, 0));
        const cost = Math.max(0, parseNumber(mapping.cost ? r[mapping.cost] : undefined, 0));
        const sku = (mapping.sku ? r[mapping.sku] : '').trim() || null;
        const barcode = (mapping.barcode ? r[mapping.barcode] : '').trim() || null;
        const hsn = (mapping.hsn ? r[mapping.hsn] : '').trim() || null;
        const taxRate = Math.max(0, parseNumber(mapping.tax ? r[mapping.tax] : undefined, 0));
        const dietary = parseDietary(mapping.dietary ? r[mapping.dietary] : undefined);
        const description = (mapping.description ? r[mapping.description] : '').trim() || null;
        const isActive = parseActive(mapping.active ? r[mapping.active] : undefined);

        if (sampleRows.length < 10) {
          sampleRows.push({
            category,
            name,
            price,
            gst: taxRate,
            code: sku || '',
            dietary: dietary.join(', '),
          });
        }

        const existing = findProduct.get(name) as { id: string } | undefined;
        if (existing) {
          if (params.updateExisting) {
            summary.toUpdate += 1;
            if (params.apply) {
              const catId = getOrCreateCat(category);
              updateProduct.run(
                catId,
                description,
                price,
                cost,
                sku,
                barcode,
                hsn,
                taxRate,
                JSON.stringify(dietary),
                isActive,
                nowIso,
                existing.id,
              );
            }
          } else {
            summary.toSkip += 1;
          }
          return;
        }

        summary.toCreate += 1;
        if (params.apply) {
          const catId = getOrCreateCat(category);
          insertProduct.run(
            randomUUID(),
            catId,
            name,
            description,
            price,
            cost,
            sku,
            barcode,
            hsn,
            taxRate,
            JSON.stringify(dietary),
            isActive,
            nowIso,
            nowIso,
          );
        }
      });
    } else if (detectedDataset === 'customers') {
      const findByPhone = db.prepare('SELECT id FROM customers WHERE phone = ? LIMIT 1');
      const findByName = db.prepare(
        'SELECT id FROM customers WHERE lower(name) = lower(?) LIMIT 1',
      );
      const insertCust = db.prepare(
        `INSERT INTO customers (id, name, phone, email, address, notes, birthday, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      );
      const updateCust = db.prepare(
        `UPDATE customers SET name = ?, email = COALESCE(?, email), address = COALESCE(?, address), notes = COALESCE(?, notes), birthday = COALESCE(?, birthday), updated_at = ? WHERE id = ?`,
      );

      rows.forEach((r, idx) => {
        const name = (mapping.name ? r[mapping.name] : '').trim();
        const rawPhone = (mapping.phone ? r[mapping.phone] : '').trim();
        if (!name && !rawPhone) {
          summary.errors.push(`Row ${idx + 2}: missing customer name and phone`);
          return;
        }
        const parsedPhone = rawPhone ? parsePhoneE164(rawPhone, tenantCountry) : null;
        const phone = parsedPhone ? parsedPhone.e164 : rawPhone || null;
        const email = (mapping.email ? r[mapping.email] : '').trim() || null;
        const address = (mapping.address ? r[mapping.address] : '').trim() || null;
        const notes = (mapping.notes ? r[mapping.notes] : '').trim() || null;
        const birthday = (mapping.birthday ? r[mapping.birthday] : '').trim() || null;
        const displayName = name || phone || 'Customer';

        if (sampleRows.length < 10) {
          sampleRows.push({ name: displayName, phone: phone || '', email: email || '' });
        }

        const existing = (phone ? findByPhone.get(phone) : findByName.get(displayName)) as
          | { id: string }
          | undefined;
        if (existing) {
          if (params.updateExisting) {
            summary.toUpdate += 1;
            if (params.apply) {
              updateCust.run(displayName, email, address, notes, birthday, nowIso, existing.id);
            }
          } else {
            summary.toSkip += 1;
          }
          return;
        }
        summary.toCreate += 1;
        if (params.apply) {
          insertCust.run(
            randomUUID(),
            displayName,
            phone,
            email,
            address,
            notes,
            birthday,
            nowIso,
            nowIso,
          );
        }
      });
    } else if (detectedDataset === 'inventory') {
      const findSupply = db.prepare(
        'SELECT id FROM supplies WHERE lower(name) = lower(?) AND deleted_at IS NULL LIMIT 1',
      );
      const insertSupply = db.prepare(
        `INSERT INTO supplies (id, name, base_unit, stock_quantity, low_stock_threshold, unit_cost, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      );
      const updateSupply = db.prepare(
        `UPDATE supplies SET base_unit = ?, stock_quantity = ?, low_stock_threshold = ?, unit_cost = ?, updated_at = ? WHERE id = ?`,
      );

      rows.forEach((r, idx) => {
        const name = (mapping.name ? r[mapping.name] : '').trim();
        if (!name) {
          summary.errors.push(`Row ${idx + 2}: missing material name`);
          return;
        }
        const unit = normalizeUnit(mapping.unit ? r[mapping.unit] : undefined);
        const stock = Math.max(0, parseNumber(mapping.stock ? r[mapping.stock] : undefined, 0));
        const minStock = Math.max(
          0,
          parseNumber(mapping.minStock ? r[mapping.minStock] : undefined, 0),
        );
        const cost = Math.max(0, parseNumber(mapping.cost ? r[mapping.cost] : undefined, 0));

        if (sampleRows.length < 10) {
          sampleRows.push({ name, unit, stock, minStock, cost });
        }

        const existing = findSupply.get(name) as { id: string } | undefined;
        if (existing) {
          if (params.updateExisting) {
            summary.toUpdate += 1;
            if (params.apply) {
              updateSupply.run(unit, stock, minStock, cost, nowIso, existing.id);
            }
          } else {
            summary.toSkip += 1;
          }
          return;
        }
        summary.toCreate += 1;
        if (params.apply) {
          insertSupply.run(randomUUID(), name, unit, stock, minStock, cost, nowIso, nowIso);
        }
      });
    } else if (detectedDataset === 'expenses') {
      const catCache = new Map<string, string>();
      const existingCats = db
        .prepare('SELECT id, name_key FROM expense_categories')
        .all() as Array<{ id: string; name_key: string }>;
      for (const c of existingCats) catCache.set(c.name_key, c.id);

      const getOrCreateExpCat = (catName: string): string => {
        const clean = catName.trim() || 'General';
        const key = clean.toLowerCase();
        const hit = catCache.get(key);
        if (hit) return hit;
        const id = randomUUID();
        summary.categoriesCreated += 1;
        if (params.apply) {
          db.prepare(
            `INSERT INTO expense_categories (id, name, name_key, is_active, created_by, updated_by, created_at, updated_at)
             VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
          ).run(id, clean, key, params.actorId, params.actorId, nowIso, nowIso);
        }
        catCache.set(key, id);
        return id;
      };

      const insertExp = db.prepare(
        `INSERT INTO expenses (id, category_id, category_name, description, payee, notes, amount_minor, currency_code, incurred_on, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      rows.forEach((r, idx) => {
        const amount = parseNumber(mapping.amount ? r[mapping.amount] : undefined, -1);
        const description =
          (mapping.description ? r[mapping.description] : '').trim() ||
          (mapping.category ? r[mapping.category] : '').trim();
        if (amount <= 0 || !description) {
          summary.errors.push(`Row ${idx + 2}: missing description or valid positive amount`);
          return;
        }
        const rawDate = (mapping.date ? r[mapping.date] : '').trim();
        const incurredOn = /^\d{4}-\d{2}-\d{2}/.test(rawDate)
          ? rawDate.slice(0, 10)
          : suiteTodayDate();
        const catName = (mapping.category ? r[mapping.category] : '').trim() || 'General';
        const payee = (mapping.payee ? r[mapping.payee] : '').trim() || null;
        const notes = (mapping.notes ? r[mapping.notes] : '').trim() || null;
        const amountMinor = Math.round(amount * 100);

        if (sampleRows.length < 10) {
          sampleRows.push({ date: incurredOn, category: catName, description, amount });
        }
        summary.toCreate += 1;
        if (params.apply) {
          const catId = getOrCreateExpCat(catName);
          insertExp.run(
            randomUUID(),
            catId,
            catName,
            description,
            payee,
            notes,
            amountMinor,
            currencyCode,
            incurredOn,
            params.actorId,
            nowIso,
          );
        }
      });
    }
  };

  if (params.apply) {
    withTxn(execute);
  } else {
    execute();
  }

  return {
    detectedDataset,
    headers,
    rowCount: rows.length,
    mapping,
    sampleRows,
    summary,
  };
}

export const suiteImportRoutes = Router();

suiteImportRoutes.post('/preview', requirePermission('settings.manage'), (req, res) => {
  try {
    const body = req.body as {
      dataset?: RequestedDataset;
      csvText?: string;
      updateExisting?: boolean;
    };
    const result = runImport({
      dataset: body.dataset || 'auto',
      csvText: String(body.csvText || ''),
      updateExisting: Boolean(body.updateExisting),
      apply: false,
      actorId: suiteActorId(req),
    });
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Preview failed' });
  }
});

suiteImportRoutes.post('/xlsx-to-csv', requirePermission('settings.manage'), async (req, res) => {
  try {
    const base64 = String((req.body as { base64?: string })?.base64 || '');
    if (!base64) {
      res.status(400).json({ error: 'Missing Excel file payload.' });
      return;
    }
    const buffer = Buffer.from(base64, 'base64');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const sheet = wb.worksheets[0];
    if (!sheet) {
      res.status(400).json({ error: 'Excel workbook has no worksheets.' });
      return;
    }
    const lines: string[] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const vals = (row.values as unknown[]).slice(1).map((v) => {
        const str =
          v && typeof v === 'object' && 'text' in v
            ? String((v as { text: unknown }).text)
            : v && typeof v === 'object' && 'result' in v
              ? String((v as { result: unknown }).result)
              : String(v ?? '');
        return str.includes(',') || str.includes('"') || str.includes('\n')
          ? `"${str.replace(/"/g, '""')}"`
          : str;
      });
      if (vals.some((c) => c.trim() !== '')) lines.push(vals.join(','));
    });
    res.json({ sheetName: sheet.name, csvText: lines.join('\n') });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Could not parse Excel (.xlsx) file.',
    });
  }
});

suiteImportRoutes.post('/apply', requirePermission('settings.manage'), (req, res) => {
  try {
    const body = req.body as {
      dataset?: RequestedDataset;
      csvText?: string;
      updateExisting?: boolean;
    };
    const result = runImport({
      dataset: body.dataset || 'auto',
      csvText: String(body.csvText || ''),
      updateExisting: Boolean(body.updateExisting),
      apply: true,
      actorId: suiteActorId(req),
    });
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Import failed' });
  }
});
