import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { getDatabase } from '../db';
import { requirePermission } from '../services/authorization';
import { suiteActorId } from './suite-shared';

export const suiteDiscountsRoutes = Router();

suiteDiscountsRoutes.get('/', requirePermission('catalog.manage'), (_req, res) => {
  const db = getDatabase();
  const discounts = db
    .prepare('SELECT * FROM pp_discounts ORDER BY created_at DESC')
    .all() as Array<{ id: string }>;
  const couponStmt = db.prepare(
    'SELECT * FROM pp_coupons WHERE discount_id = ? ORDER BY created_at DESC',
  );
  res.json(discounts.map((d) => ({ ...d, coupons: couponStmt.all(d.id) })));
});

suiteDiscountsRoutes.post(
  '/',
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Discount name is required' });
    const id = `disc-${randomUUID().slice(0, 8)}`;
    const ts = new Date().toISOString();
    getDatabase()
      .prepare(
        `INSERT INTO pp_discounts
       (id, name, discount_type, value, trigger_type, channels_json, apply_base, scope_type, scope_ids_json, max_discount_amount, days_json, from_date, to_date, from_time, to_time, description, terms, is_active, is_draft, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        name,
        String(req.body?.discount_type || 'percentage'),
        Number(req.body?.value || 0),
        String(req.body?.trigger_type || 'automatic'),
        JSON.stringify(
          Array.isArray(req.body?.channels)
            ? req.body.channels
            : ['dine_in', 'takeaway', 'delivery'],
        ),
        String(req.body?.apply_base || 'core'),
        String(req.body?.scope_type || 'all'),
        JSON.stringify(Array.isArray(req.body?.scope_ids) ? req.body.scope_ids : []),
        req.body?.max_discount_amount != null && req.body.max_discount_amount !== ''
          ? Number(req.body.max_discount_amount)
          : null,
        JSON.stringify(Array.isArray(req.body?.days) ? req.body.days : [0, 1, 2, 3, 4, 5, 6]),
        req.body?.from_date || null,
        req.body?.to_date || null,
        req.body?.from_time || null,
        req.body?.to_time || null,
        req.body?.description || null,
        req.body?.terms || null,
        req.body?.is_active ? 1 : 0,
        req.body?.is_draft ? 1 : 0,
        suiteActorId(req),
        ts,
        ts,
      );
    res.status(201).json(getDatabase().prepare('SELECT * FROM pp_discounts WHERE id = ?').get(id));
  },
);

suiteDiscountsRoutes.patch(
  '/:id/toggle',
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    const db = getDatabase();
    const row = db
      .prepare('SELECT is_active FROM pp_discounts WHERE id = ?')
      .get(String(req.params.id)) as { is_active: number } | undefined;
    if (!row) return res.status(404).json({ error: 'Discount not found' });
    const next = row.is_active ? 0 : 1;
    db.prepare(
      'UPDATE pp_discounts SET is_active = ?, is_draft = 0, updated_at = ? WHERE id = ?',
    ).run(next, new Date().toISOString(), String(req.params.id));
    res.json({ id: req.params.id, is_active: next });
  },
);

suiteDiscountsRoutes.post(
  '/:id/duplicate',
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    const db = getDatabase();
    const src = db.prepare('SELECT * FROM pp_discounts WHERE id = ?').get(String(req.params.id)) as
      | Record<string, unknown>
      | undefined;
    if (!src) return res.status(404).json({ error: 'Discount not found' });
    const id = `disc-${randomUUID().slice(0, 8)}`;
    const ts = new Date().toISOString();
    db.prepare(
      `INSERT INTO pp_discounts
     (id, name, discount_type, value, trigger_type, channels_json, apply_base, scope_type, scope_ids_json, max_discount_amount, days_json, from_date, to_date, from_time, to_time, description, terms, is_active, is_draft, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`,
    ).run(
      id,
      `${src.name} (Copy)`,
      src.discount_type,
      src.value,
      src.trigger_type,
      src.channels_json,
      src.apply_base,
      src.scope_type,
      src.scope_ids_json,
      src.max_discount_amount,
      src.days_json,
      src.from_date,
      src.to_date,
      src.from_time,
      src.to_time,
      src.description,
      src.terms,
      suiteActorId(req),
      ts,
      ts,
    );
    res.status(201).json(db.prepare('SELECT * FROM pp_discounts WHERE id = ?').get(id));
  },
);

suiteDiscountsRoutes.delete('/:id', requirePermission('catalog.manage'), (req, res) => {
  getDatabase().prepare('DELETE FROM pp_discounts WHERE id = ?').run(String(req.params.id));
  res.json({ deleted: true });
});

// Coupons
suiteDiscountsRoutes.post(
  '/:id/coupons',
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    const code = String(req.body?.code || '')
      .trim()
      .toUpperCase();
    if (!code) return res.status(400).json({ error: 'Coupon code is required' });
    const id = `cpn-${randomUUID().slice(0, 8)}`;
    getDatabase()
      .prepare(
        `INSERT INTO pp_coupons (id, discount_id, code, max_uses, used_count, is_active, expires_at, created_at)
       VALUES (?, ?, ?, ?, 0, 1, ?, ?)`,
      )
      .run(
        id,
        String(req.params.id),
        code,
        req.body?.max_uses ? Number(req.body.max_uses) : null,
        req.body?.expires_at || null,
        new Date().toISOString(),
      );
    res.status(201).json({ id, code });
  },
);

suiteDiscountsRoutes.delete(
  '/coupons/:couponId',
  requirePermission('catalog.manage'),
  (req, res) => {
    getDatabase().prepare('DELETE FROM pp_coupons WHERE id = ?').run(String(req.params.couponId));
    res.json({ deleted: true });
  },
);
