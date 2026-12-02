import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { db, getSetting } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { toCsv } from '../utils/csv';

const router = Router();

const inSchema = z.object({
  product_id: z.number().int().positive(),
  warehouse_id: z.number().int().positive(),
  quantity: z.number().positive('Cantitatea trebuie să fie mai mare ca 0.'),
  unit_price: z.number().min(0).optional(),
  min_quantity: z.number().min(0).optional(),
  shelf_location: z.string().trim().max(100).optional(),
  document_no: z.string().trim().max(80).optional().default(''),
  doc_type: z.string().trim().max(40).optional().default('NIR'),
  during_inventory: z.boolean().optional().default(false),
  notes: z.string().trim().max(500).optional().default(''),
});

const outSchema = z.object({
  product_id: z.number().int().positive(),
  warehouse_id: z.number().int().positive(),
  quantity: z.number().positive('Cantitatea trebuie să fie mai mare ca 0.'),
  document_no: z.string().trim().max(80).optional().default(''),
  doc_type: z.string().trim().max(40).optional().default('BON_CONSUM'),
  during_inventory: z.boolean().optional().default(false),
  notes: z.string().trim().max(500).optional().default(''),
});

const transferSchema = z.object({
  product_id: z.number().int().positive(),
  from_warehouse_id: z.number().int().positive(),
  to_warehouse_id: z.number().int().positive(),
  quantity: z.number().positive('Cantitatea de transfer trebuie să fie mai mare ca 0.'),
  document_no: z.string().trim().max(80).optional().default(''),
  doc_type: z.string().trim().max(40).optional().default('BPTR'),
  during_inventory: z.boolean().optional().default(false),
  notes: z.string().trim().max(500).optional().default(''),
});

const adjustSchema = z.object({
  product_id: z.number().int().positive(),
  warehouse_id: z.number().int().positive(),
  new_quantity: z.number().min(0, 'Cantitatea nouă nu poate fi negativă.'),
  min_quantity: z.number().min(0).optional(),
  shelf_location: z.string().trim().max(100).optional(),
  document_no: z.string().trim().max(80).optional().default(''),
  doc_type: z.string().trim().max(40).optional().default('PV_INVENTAR'),
  during_inventory: z.boolean().optional().default(false),
  notes: z.string().trim().max(500).optional().default(''),
});

const levelMetaSchema = z.object({
  product_id: z.number().int().positive(),
  warehouse_id: z.number().int().positive(),
  min_quantity: z.number().min(0).default(0),
  shelf_location: z.string().trim().max(100).default(''),
});

// Intrare stoc (NIR / Recepție)
router.post(
  '/in',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = inSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    const product = db.prepare('SELECT id, unit_price FROM products WHERE id = ?').get(d.product_id) as
      | { id: number; unit_price: number }
      | undefined;
    if (!product) {
      res.status(404).json({ error: 'Produsul nu există.' });
      return;
    }
    const warehouse = db.prepare('SELECT id FROM warehouses WHERE id = ?').get(d.warehouse_id);
    if (!warehouse) {
      res.status(404).json({ error: 'Gestiunea nu există.' });
      return;
    }
    const whRow = db.prepare('SELECT id, name, inventory_frozen FROM warehouses WHERE id = ?').get(d.warehouse_id) as {
      id: number;
      name: string;
      inventory_frozen: number;
    };
    if (whRow.inventory_frozen && !d.during_inventory) {
      res.status(409).json({
        error: `Gestiunea "${whRow.name}" este blocată în curs de inventariere oficială (Fi.-12 art. 23). Bifați "Operațiune în timpul inventarierii" doar cu aprobarea comisiei.`,
        inventory_frozen: true,
      });
      return;
    }

    const result = db.transaction(() => {
      const level = db
        .prepare('SELECT id, quantity, min_quantity, shelf_location FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
        .get(d.product_id, d.warehouse_id) as
        | { id: number; quantity: number; min_quantity: number; shelf_location: string }
        | undefined;

      const prevQty = level ? Number(level.quantity) : 0;
      const newQty = prevQty + d.quantity;

      if (level) {
        db.prepare(
          `UPDATE stock_levels
           SET quantity = ?, min_quantity = ?, shelf_location = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          newQty,
          d.min_quantity ?? level.min_quantity,
          d.shelf_location ?? level.shelf_location,
          level.id
        );
      } else {
        db.prepare(
          `INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity, shelf_location)
           VALUES (?, ?, ?, ?, ?)`
        ).run(d.product_id, d.warehouse_id, newQty, d.min_quantity ?? 0, d.shelf_location ?? '');
      }

      const unitPrice = d.unit_price !== undefined ? d.unit_price : product.unit_price;
      if (d.unit_price !== undefined) {
        db.prepare("UPDATE products SET unit_price = ?, updated_at = datetime('now') WHERE id = ?").run(
          d.unit_price,
          d.product_id
        );
      }

      const moveInfo = db
        .prepare(
          `INSERT INTO stock_movements (movement_type, product_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, during_inventory, notes, user_id)
           VALUES ('IN', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.product_id,
          d.warehouse_id,
          d.quantity,
          prevQty,
          newQty,
          unitPrice,
          d.document_no || `NIR-${Date.now().toString().slice(-6)}`,
          d.doc_type || 'NIR',
          d.during_inventory || whRow.inventory_frozen ? 1 : 0,
          d.during_inventory ? `${d.notes ? d.notes + ' | ' : ''}Primit în timpul inventarierii (Fi.-12 art. 23)` : d.notes,
          req.user!.id
        );

      return { movement_id: moveInfo.lastInsertRowid, previous_quantity: prevQty, new_quantity: newQty };
    })();

    res.status(201).json({ ok: true, ...result });
  }
);

// Ieșire stoc (Bon de consum)
router.post(
  '/out',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = outSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    const allowNegative = getSetting('allow_negative_stock', 'false') === 'true';

    const product = db.prepare('SELECT id, unit_price FROM products WHERE id = ?').get(d.product_id) as
      | { id: number; unit_price: number }
      | undefined;
    if (!product) {
      res.status(404).json({ error: 'Produsul nu există.' });
      return;
    }
    const whOut = db.prepare('SELECT id, name, inventory_frozen FROM warehouses WHERE id = ?').get(d.warehouse_id) as
      | { id: number; name: string; inventory_frozen: number }
      | undefined;
    if (!whOut) {
      res.status(404).json({ error: 'Gestiunea nu există.' });
      return;
    }
    if (whOut.inventory_frozen && !d.during_inventory) {
      res.status(409).json({
        error: `Gestiunea "${whOut.name}" este blocată în curs de inventariere oficială (Fi.-12 art. 23). Bifați "Operațiune în timpul inventarierii" doar cu aprobarea comisiei.`,
        inventory_frozen: true,
      });
      return;
    }

    const level = db
      .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
      .get(d.product_id, d.warehouse_id) as { id: number; quantity: number } | undefined;

    const prevQty = level ? Number(level.quantity) : 0;
    const newQty = prevQty - d.quantity;

    if (!allowNegative && newQty < 0) {
      res.status(400).json({
        error: `Stoc insuficient în gestiunea selectată! Disponibil: ${prevQty}, solicitat: ${d.quantity}.`,
      });
      return;
    }

    const result = db.transaction(() => {
      if (level) {
        db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(
          newQty,
          level.id
        );
      } else {
        db.prepare(
          'INSERT INTO stock_levels (product_id, warehouse_id, quantity) VALUES (?, ?, ?)'
        ).run(d.product_id, d.warehouse_id, newQty);
      }

      const moveInfo = db
        .prepare(
          `INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, during_inventory, notes, user_id)
           VALUES ('OUT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.product_id,
          d.warehouse_id,
          d.quantity,
          prevQty,
          newQty,
          product.unit_price,
          d.document_no || `BC-${Date.now().toString().slice(-6)}`,
          d.doc_type || 'BON_CONSUM',
          d.during_inventory || whOut.inventory_frozen ? 1 : 0,
          d.during_inventory ? `${d.notes ? d.notes + ' | ' : ''}Eliberat în timpul inventarierii (Fi.-12 art. 23)` : d.notes,
          req.user!.id
        );

      return { movement_id: moveInfo.lastInsertRowid, previous_quantity: prevQty, new_quantity: newQty };
    })();

    res.status(201).json({ ok: true, ...result });
  }
);

// Transfer atomic între gestiuni
router.post(
  '/transfer',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;

    if (d.from_warehouse_id === d.to_warehouse_id) {
      res.status(400).json({ error: 'Gestiunea sursă și gestiunea destinație trebuie să fie diferite.' });
      return;
    }

    const product = db.prepare('SELECT id, unit_price FROM products WHERE id = ?').get(d.product_id) as
      | { id: number; unit_price: number }
      | undefined;
    if (!product) {
      res.status(404).json({ error: 'Produsul nu există.' });
      return;
    }

    const fromWh = db.prepare('SELECT id, name, inventory_frozen FROM warehouses WHERE id = ?').get(d.from_warehouse_id) as
      | { id: number; name: string; inventory_frozen: number }
      | undefined;
    const toWh = db.prepare('SELECT id, name, inventory_frozen FROM warehouses WHERE id = ?').get(d.to_warehouse_id) as
      | { id: number; name: string; inventory_frozen: number }
      | undefined;
    if (!fromWh || !toWh) {
      res.status(404).json({ error: 'Una dintre gestiunile selectate nu există.' });
      return;
    }
    if ((fromWh.inventory_frozen || toWh.inventory_frozen) && !d.during_inventory) {
      const frozenName = fromWh.inventory_frozen ? fromWh.name : toWh.name;
      res.status(409).json({
        error: `Gestiunea "${frozenName}" este blocată în curs de inventariere oficială (Fi.-12 art. 23). Bifați "Operațiune în timpul inventarierii" doar cu aprobarea comisiei.`,
        inventory_frozen: true,
      });
      return;
    }

    const allowNegative = getSetting('allow_negative_stock', 'false') === 'true';
    const fromLevel = db
      .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
      .get(d.product_id, d.from_warehouse_id) as { id: number; quantity: number } | undefined;

    const prevFromQty = fromLevel ? Number(fromLevel.quantity) : 0;
    const newFromQty = prevFromQty - d.quantity;

    if (!allowNegative && newFromQty < 0) {
      res.status(400).json({
        error: `Stoc insuficient în gestiunea sursă pentru transfer! Disponibil: ${prevFromQty}.`,
      });
      return;
    }

    const result = db.transaction(() => {
      if (fromLevel) {
        db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(
          newFromQty,
          fromLevel.id
        );
      } else {
        db.prepare(
          'INSERT INTO stock_levels (product_id, warehouse_id, quantity) VALUES (?, ?, ?)'
        ).run(d.product_id, d.from_warehouse_id, newFromQty);
      }

      const toLevel = db
        .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
        .get(d.product_id, d.to_warehouse_id) as { id: number; quantity: number } | undefined;

      const prevToQty = toLevel ? Number(toLevel.quantity) : 0;
      const newToQty = prevToQty + d.quantity;

      if (toLevel) {
        db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(
          newToQty,
          toLevel.id
        );
      } else {
        db.prepare(
          'INSERT INTO stock_levels (product_id, warehouse_id, quantity) VALUES (?, ?, ?)'
        ).run(d.product_id, d.to_warehouse_id, newToQty);
      }

      const moveInfo = db
        .prepare(
          `INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, during_inventory, notes, user_id)
           VALUES ('TRANSFER', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.product_id,
          d.from_warehouse_id,
          d.to_warehouse_id,
          d.quantity,
          prevFromQty,
          newFromQty,
          product.unit_price,
          d.document_no || `TR-${Date.now().toString().slice(-6)}`,
          d.doc_type || 'BPTR',
          d.during_inventory || fromWh.inventory_frozen || toWh.inventory_frozen ? 1 : 0,
          d.during_inventory ? `${d.notes ? d.notes + ' | ' : ''}Transfer în timpul inventarierii (Fi.-12 art. 23)` : d.notes,
          req.user!.id
        );

      return {
        movement_id: moveInfo.lastInsertRowid,
        from_new_quantity: newFromQty,
        to_new_quantity: newToQty,
      };
    })();

    res.status(201).json({ ok: true, ...result });
  }
);

// Inventar / Ajustare stoc
router.post(
  '/adjust',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = adjustSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    const product = db.prepare('SELECT id, unit_price FROM products WHERE id = ?').get(d.product_id) as
      | { id: number; unit_price: number }
      | undefined;
    if (!product) {
      res.status(404).json({ error: 'Produsul nu există.' });
      return;
    }

    const result = db.transaction(() => {
      const level = db
        .prepare('SELECT id, quantity, min_quantity, shelf_location FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
        .get(d.product_id, d.warehouse_id) as
        | { id: number; quantity: number; min_quantity: number; shelf_location: string }
        | undefined;

      const prevQty = level ? Number(level.quantity) : 0;
      const diff = d.new_quantity - prevQty;

      if (level) {
        db.prepare(
          `UPDATE stock_levels
           SET quantity = ?, min_quantity = ?, shelf_location = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          d.new_quantity,
          d.min_quantity ?? level.min_quantity,
          d.shelf_location ?? level.shelf_location,
          level.id
        );
      } else {
        db.prepare(
          `INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity, shelf_location)
           VALUES (?, ?, ?, ?, ?)`
        ).run(d.product_id, d.warehouse_id, d.new_quantity, d.min_quantity ?? 0, d.shelf_location ?? '');
      }

      const moveInfo = db
        .prepare(
          `INSERT INTO stock_movements (movement_type, product_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, during_inventory, notes, user_id)
           VALUES ('ADJUST', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.product_id,
          d.warehouse_id,
          diff,
          prevQty,
          d.new_quantity,
          product.unit_price,
          d.document_no || `INV-${Date.now().toString().slice(-6)}`,
          d.doc_type || 'PV_INVENTAR',
          d.during_inventory ? 1 : 0,
          d.notes || 'Ajustare inventar',
          req.user!.id
        );

      return { movement_id: moveInfo.lastInsertRowid, previous_quantity: prevQty, new_quantity: d.new_quantity };
    })();

    res.status(201).json({ ok: true, ...result });
  }
);

// Update shelf location & min_quantity for a product in a gestiune
router.put(
  '/level',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = levelMetaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Date invalide.' });
      return;
    }
    const { product_id, warehouse_id, min_quantity, shelf_location } = parsed.data;
    db.prepare(
      `INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity, shelf_location)
       VALUES (?, ?, 0, ?, ?)
       ON CONFLICT(product_id, warehouse_id)
       DO UPDATE SET min_quantity = excluded.min_quantity, shelf_location = excluded.shelf_location, updated_at = datetime('now')`
    ).run(product_id, warehouse_id, min_quantity, shelf_location);

    res.json({ ok: true });
  }
);

// Movements history
router.get('/movements', authenticate, (req: Request, res: Response) => {
  const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : null;
  const productId = req.query.product_id ? Number(req.query.product_id) : null;
  const movementType = typeof req.query.movement_type === 'string' ? req.query.movement_type : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));

  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (warehouseId) {
    conditions.push('(sm.from_warehouse_id = ? OR sm.to_warehouse_id = ?)');
    params.push(warehouseId, warehouseId);
  }
  if (productId) {
    conditions.push('sm.product_id = ?');
    params.push(productId);
  }
  if (['IN', 'OUT', 'TRANSFER', 'ADJUST'].includes(movementType)) {
    conditions.push('sm.movement_type = ?');
    params.push(movementType);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  let movements = db
    .prepare(
      `SELECT sm.*, p.name as product_name, p.barcode as product_barcode, p.unit as product_unit,
              fw.code as from_warehouse_code, fw.name as from_warehouse_name,
              tw.code as to_warehouse_code, tw.name as to_warehouse_name,
              u.full_name as user_name
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       LEFT JOIN warehouses fw ON fw.id = sm.from_warehouse_id
       LEFT JOIN warehouses tw ON tw.id = sm.to_warehouse_id
       LEFT JOIN users u ON u.id = sm.user_id
       ${where}
       ORDER BY sm.id DESC
       LIMIT ?`
    )
    .all(...params, limit) as Array<Record<string, unknown>>;

  if (search) {
    movements = movements.filter(
      (m) =>
        String(m.product_name || '').toLowerCase().includes(search) ||
        String(m.product_barcode || '').toLowerCase().includes(search) ||
        String(m.document_no || '').toLowerCase().includes(search) ||
        String(m.notes || '').toLowerCase().includes(search)
    );
  }

  res.json({ movements });
});

router.get('/movements/export/csv', authenticate, (req: Request, res: Response) => {
  const movements = db
    .prepare(
      `SELECT sm.*, p.name as product_name, p.barcode as product_barcode, p.unit as product_unit,
              fw.code as from_warehouse_code, fw.name as from_warehouse_name,
              tw.code as to_warehouse_code, tw.name as to_warehouse_name,
              u.full_name as user_name
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       LEFT JOIN warehouses fw ON fw.id = sm.from_warehouse_id
       LEFT JOIN warehouses tw ON tw.id = sm.to_warehouse_id
       LEFT JOIN users u ON u.id = sm.user_id
       ORDER BY sm.id DESC
       LIMIT 1000`
    )
    .all() as Array<Record<string, unknown>>;

  const typeLabel: Record<string, string> = {
    IN: 'Intrare (NIR)',
    OUT: 'Ieșire (Bon consum)',
    TRANSFER: 'Transfer gestiuni',
    ADJUST: 'Inventar / Ajustare',
  };

  const csv = toCsv(
    [
      'ID',
      'Data și ora',
      'Tip mișcare',
      'Document',
      'Cod bare',
      'Produs',
      'Gestiune sursă',
      'Gestiune destinație',
      'Cantitate',
      'U.M.',
      'Preț unitar (RON)',
      'Operator',
      'Observații',
    ],
    movements.map((m) => [
      String(m.id),
      String(m.created_at),
      typeLabel[String(m.movement_type)] || String(m.movement_type),
      String(m.document_no || ''),
      String(m.product_barcode || ''),
      String(m.product_name || ''),
      m.from_warehouse_name ? `${m.from_warehouse_code} ${m.from_warehouse_name}` : '',
      m.to_warehouse_name ? `${m.to_warehouse_code} ${m.to_warehouse_name}` : '',
      Number(m.quantity),
      String(m.product_unit || ''),
      Number(m.unit_price || 0).toFixed(2),
      String(m.user_name || ''),
      String(m.notes || ''),
    ])
  );

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="stocgest-miscari-${new Date().toISOString().slice(0, 10)}.csv"`
  );
  res.send(csv);
});

export default router;
