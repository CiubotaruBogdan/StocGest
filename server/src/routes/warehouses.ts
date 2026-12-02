import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';

const router = Router();

const warehouseSchema = z.object({
  code: z.string().trim().min(1, 'Codul gestiunii este obligatoriu.').max(30),
  name: z.string().trim().min(2, 'Denumirea gestiunii este obligatorie.').max(120),
  location: z.string().trim().max(200).optional().default(''),
  building_id: z.number().int().positive().nullable().optional(),
  warehouse_type_id: z.number().int().positive().nullable().optional(),
  room_location: z.string().trim().max(160).optional().default(''),
  manager_name: z.string().trim().max(120).optional().default(''),
  manager_user_id: z.number().int().positive().nullable().optional(),
  regime: z.enum(['serviciu', 'stoc']).optional().default('serviciu'),
  inventory_frequency: z.enum(['lunar', 'trimestrial', 'semestrial', 'anual', 'bienal']).optional().default('anual'),
  description: z.string().trim().max(500).optional().default(''),
  is_active: z.boolean().optional().default(true),
});

router.get('/', authenticate, (req: Request, res: Response) => {
  const includeInactive = req.query.include_inactive === 'true';
  const whereClause = includeInactive ? '' : 'WHERE w.is_active = 1';

  const warehouses = db
    .prepare(
      `SELECT
         w.*,
         b.code as building_code,
         b.name as building_name,
         wt.code as warehouse_type_code,
         wt.name as warehouse_type_name,
         wt.color_theme as warehouse_type_color,
         COUNT(DISTINCT CASE WHEN sl.quantity > 0 OR sl.id IS NOT NULL THEN sl.product_id END) as product_count,
         COALESCE(SUM(sl.quantity), 0) as total_quantity,
         COALESCE(SUM(sl.quantity * p.unit_price), 0) as total_value,
         SUM(CASE WHEN sl.min_quantity > 0 AND sl.quantity <= sl.min_quantity THEN 1 ELSE 0 END) as low_stock_count
       FROM warehouses w
       LEFT JOIN buildings b ON b.id = w.building_id
       LEFT JOIN warehouse_types wt ON wt.id = w.warehouse_type_id
       LEFT JOIN stock_levels sl ON sl.warehouse_id = w.id
       LEFT JOIN products p ON p.id = sl.product_id AND p.is_active = 1
       ${whereClause}
       GROUP BY w.id
       ORDER BY w.is_active DESC, w.code ASC`
    )
    .all();

  res.json({ warehouses });
});

router.get('/:id/products', authenticate, (req: Request, res: Response) => {
  const warehouseId = Number(req.params.id);
  const warehouse = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(warehouseId);
  if (!warehouse) {
    res.status(404).json({ error: 'Gestiunea nu a fost găsită.' });
    return;
  }

  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const lowStockOnly = req.query.low_stock === 'true';

  const rows = db
    .prepare(
      `SELECT
         p.id, p.barcode, p.barcode_format, p.sku, p.name, p.description, p.unit, p.unit_price, p.currency, p.is_active,
         sl.id as stock_level_id, sl.quantity, sl.min_quantity, sl.shelf_location, sl.updated_at as stock_updated_at
       FROM stock_levels sl
       JOIN products p ON p.id = sl.product_id
       WHERE sl.warehouse_id = ? AND p.is_active = 1
       ORDER BY p.name ASC`
    )
    .all(warehouseId) as Array<Record<string, unknown>>;

  const globalValStmt = db.prepare(`
    SELECT pgv.option_id, go.code, go.name, go.field_type, go.unit, pgv.value
    FROM product_global_option_values pgv
    JOIN global_options go ON go.id = pgv.option_id
    WHERE pgv.product_id = ? AND go.is_active = 1
    ORDER BY go.sort_order ASC
  `);
  const customOptStmt = db.prepare(`
    SELECT id, option_key, option_value, option_unit
    FROM product_custom_options
    WHERE product_id = ?
    ORDER BY sort_order ASC, id ASC
  `);

  let items = rows.map((row) => {
    const pid = row.id as number;
    const qty = Number(row.quantity || 0);
    const minQty = Number(row.min_quantity || 0);
    return {
      ...row,
      quantity: qty,
      min_quantity: minQty,
      stock_value: qty * Number(row.unit_price || 0),
      is_low_stock: minQty > 0 && qty <= minQty,
      global_options: globalValStmt.all(pid),
      custom_options: customOptStmt.all(pid),
    };
  });

  if (lowStockOnly) {
    items = items.filter((i) => i.is_low_stock);
  }

  if (search) {
    items = items.filter((i) => {
      const rec = i as Record<string, unknown>;
      const baseMatch =
        String(rec.name || '').toLowerCase().includes(search) ||
        String(rec.barcode || '').toLowerCase().includes(search) ||
        String(rec.sku || '').toLowerCase().includes(search) ||
        String(rec.shelf_location || '').toLowerCase().includes(search);
      if (baseMatch) return true;
      const gMatch = (i.global_options as Array<{ value: string }>).some((g) =>
        String(g.value || '').toLowerCase().includes(search)
      );
      const cMatch = (i.custom_options as Array<{ option_key: string; option_value: string }>).some(
        (c) =>
          c.option_key.toLowerCase().includes(search) || c.option_value.toLowerCase().includes(search)
      );
      return gMatch || cMatch;
    });
  }

  res.json({ warehouse, products: items });
});

router.post(
  '/',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = warehouseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }

    const { code, name, location, manager_name, description, is_active } = parsed.data;
    const {
      building_id = null,
      warehouse_type_id = null,
      room_location = '',
      manager_user_id = null,
      regime = 'serviciu',
      inventory_frequency = 'anual',
    } = parsed.data;
    try {
      const info = db
        .prepare(
          `INSERT INTO warehouses (code, name, location, building_id, warehouse_type_id, room_location, manager_name, manager_user_id, regime, inventory_frequency, description, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          code.toUpperCase(),
          name,
          location,
          building_id,
          warehouse_type_id,
          room_location,
          manager_name,
          manager_user_id,
          regime,
          inventory_frequency,
          description,
          is_active ? 1 : 0
        );

      const created = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(info.lastInsertRowid);
      res.status(201).json({ warehouse: created });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: `Există deja o gestiune cu codul "${code.toUpperCase()}".` });
        return;
      }
      throw err;
    }
  }
);

router.put(
  '/:id',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Gestiunea nu a fost găsită.' });
      return;
    }

    const parsed = warehouseSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }

    const curr = existing as {
      code: string;
      name: string;
      location: string;
      building_id: number | null;
      warehouse_type_id: number | null;
      room_location: string;
      manager_name: string;
      manager_user_id: number | null;
      regime: string;
      inventory_frequency: string;
      description: string;
      is_active: number;
    };
    const d = parsed.data;

    try {
      db.prepare(
        `UPDATE warehouses
         SET code = ?, name = ?, location = ?, building_id = ?, warehouse_type_id = ?, room_location = ?, manager_name = ?, manager_user_id = ?, regime = ?, inventory_frequency = ?, description = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        d.code ? d.code.toUpperCase() : curr.code,
        d.name ?? curr.name,
        d.location ?? curr.location,
        d.building_id !== undefined ? d.building_id : curr.building_id,
        d.warehouse_type_id !== undefined ? d.warehouse_type_id : curr.warehouse_type_id,
        d.room_location ?? curr.room_location,
        d.manager_name ?? curr.manager_name,
        d.manager_user_id !== undefined ? d.manager_user_id : curr.manager_user_id,
        d.regime ?? curr.regime ?? 'serviciu',
        d.inventory_frequency ?? curr.inventory_frequency ?? 'anual',
        d.description ?? curr.description,
        d.is_active !== undefined ? (d.is_active ? 1 : 0) : curr.is_active,
        id
      );

      const updated = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(id);
      res.json({ warehouse: updated });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Codul de gestiune este deja utilizat.' });
        return;
      }
      throw err;
    }
  }
);

router.delete(
  '/:id',
  authenticate,
  requireRole('administrator'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM warehouses WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Gestiunea nu a fost găsită.' });
      return;
    }

    const nonZero = db
      .prepare('SELECT COUNT(*) as c FROM stock_levels WHERE warehouse_id = ? AND quantity > 0')
      .get(id) as { c: number };
    if (nonZero.c > 0) {
      res.status(400).json({
        error:
          'Gestiunea conține produse cu stoc mai mare decât 0. Transferați sau eliberați stocul înainte de ștergere (sau dezactivați gestiunea).',
      });
      return;
    }

    db.prepare('DELETE FROM warehouses WHERE id = ?').run(id);
    res.json({ ok: true, message: 'Gestiunea a fost ștearsă.' });
  }
);

export default router;
