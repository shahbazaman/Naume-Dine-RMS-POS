import { Router, type Request, type Response } from 'express';
import expressRateLimit from 'express-rate-limit';
import { getDatabase, now } from '../db';
import { isAllowedPrivateIp } from '../middleware/security';
import { requirePermission } from '../services/authorization';
import { recordAudit } from '../services/audit-log';

export const productReorderRoutes = Router();

const reorderRateLimit = expressRateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  skip: (req: Request) => isAllowedPrivateIp(req.ip || req.socket.remoteAddress || ''),
});

productReorderRoutes.post(
  '/reorder',
  reorderRateLimit,
  requirePermission('catalog.manage'),
  (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawIds = body.product_ids;
      if (!Array.isArray(rawIds) || rawIds.length === 0) {
        return res.status(400).json({ error: 'product_ids must be a non-empty array' });
      }
      const trimmedIds: string[] = [];
      for (const rawId of rawIds) {
        if (typeof rawId !== 'string' || !rawId.trim()) {
          return res.status(400).json({ error: 'product_ids must contain non-empty string IDs' });
        }
        trimmedIds.push(rawId.trim());
      }
      if (new Set(trimmedIds).size !== trimmedIds.length) {
        return res.status(400).json({ error: 'product_ids must not contain duplicates' });
      }

      const db = getDatabase();
      const apply = db.transaction(() => {
        const timestamp = now();
        const stmt = db.prepare(
          'UPDATE products SET sort_order = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
        );
        let updated = 0;
        trimmedIds.forEach((id, index) => {
          updated += stmt.run(index, timestamp, id).changes;
        });
        recordAudit({
          action: 'product.updated',
          entityId: null,
          details: { reordered: true, product_ids: trimmedIds },
        });
        return updated;
      });
      const updated = apply();
      return res.json({ ok: true, updated });
    } catch (error: unknown) {
      res.locals.postHogError = error;
      console.error('[API] Internal error:', error);
      return res.status(500).json({ error: 'Internal server error' });
    }
  },
);
