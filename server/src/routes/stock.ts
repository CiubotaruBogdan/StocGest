import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { db, getSetting } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { toCsv } from '../utils/csv';

const router = Router();

const DOC_PREFIX_MAP: Record<string, string> = {
  NIR: 'NIR',
  BON_CONSUM: 'BC',
  BPTR: 'BPTR',
  PV_INVENTAR: 'PVI',
  STORNO: 'STORNO',
};

function formatSeqDocNo(prefix: string, year: number, whCode: string, seq: number): string {
  const cleanCode = (whCode || 'UNIT').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
  return `${prefix}-${year}-${cleanCode}-${String(seq).padStart(4, '0')}`;
}

function previewDocumentNo(warehouseId: number, docType: string): string {
  const year = new Date().getFullYear();
  const prefix = DOC_PREFIX_MAP[docType] || 'DOC';
  const wh = db.prepare('SELECT code FROM warehouses WHERE id = ?').get(warehouseId) as { code: string } | undefined;
  const seqRow = db
    .prepare('SELECT last_seq FROM document_sequences WHERE doc_year = ? AND warehouse_id = ? AND doc_type = ?')
    .get(year, warehouseId, docType) as { last_seq: number } | undefined;
  return formatSeqDocNo(prefix, year, wh?.code || 'UNIT', (seqRow?.last_seq || 0) + 1);
}

function allocateDocumentNo(warehouseId: number, docType: string): string {
  const year = new Date().getFullYear();
  const prefix = DOC_PREFIX_MAP[docType] || 'DOC';
  const wh = db.prepare('SELECT code FROM warehouses WHERE id = ?').get(warehouseId) as { code: string } | undefined;
  db.prepare(
    `INSERT INTO document_sequences (doc_year, warehouse_id, doc_type, last_seq)
     VALUES (?, ?, ?, 1)
     ON CONFLICT(doc_year, warehouse_id, doc_type) DO UPDATE SET last_seq = last_seq + 1`
  ).run(year, warehouseId, docType);
  const seqRow = db
    .prepare('SELECT last_seq FROM document_sequences WHERE doc_year = ? AND warehouse_id = ? AND doc_type = ?')
    .get(year, warehouseId, docType) as { last_seq: number };
  return formatSeqDocNo(prefix, year, wh?.code || 'UNIT', seqRow.last_seq);
}

function getActiveHandover(warehouseId: number): { id: number; to_manager_name: string; ozu_number: string } | undefined {
  return db
    .prepare(
      `SELECT id, to_manager_name, ozu_number
       FROM warehouse_handovers
       WHERE warehouse_id = ? AND handover_type = 'predare_primire' AND status = 'in_derulare'
       ORDER BY id DESC LIMIT 1`
    )
    .get(warehouseId) as { id: number; to_manager_name: string; ozu_number: string } | undefined;
}

router.get('/next-doc-number', authenticate, (req: Request, res: Response) => {
  const warehouseId = Number(req.query.warehouse_id || 0);
  const docType = String(req.query.doc_type || 'NIR').toUpperCase();
  const handover = warehouseId ? getActiveHandover(warehouseId) : undefined;
  res.json({
    document_no: previewDocumentNo(warehouseId, docType),
    handover_active: Boolean(handover),
    handover_to_manager: handover?.to_manager_name || '',
    handover_ozu: handover?.ozu_number || '',
  });
});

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
  countersigned_by: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
});

const outSchema = z.object({
  product_id: z.number().int().positive(),
  warehouse_id: z.number().int().positive(),
  quantity: z.number().positive('Cantitatea trebuie să fie mai mare ca 0.'),
  document_no: z.string().trim().max(80).optional().default(''),
  doc_type: z.string().trim().max(40).optional().default('BON_CONSUM'),
  during_inventory: z.boolean().optional().default(false),
  countersigned_by: z.string().trim().max(120).optional().default(''),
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
  countersigned_by: z.string().trim().max(120).optional().default(''),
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
    if (getSetting('require_document_no', 'false') === 'true' && !d.document_no.trim()) {
      res.status(400).json({ error: 'Numărul documentului justificativ este obligatoriu conform politicii M.25/2012.' });
      return;
    }
    const activeHandoverIn = getActiveHandover(d.warehouse_id);
    if (activeHandoverIn && !d.countersigned_by.trim()) {
      res.status(409).json({
        error: `Gestiunea "${whRow.name}" se află în predare-primire activă (${activeHandoverIn.ozu_number}, M.25/2012). Operațiunea necesită contrasemnătura primitorului (${activeHandoverIn.to_manager_name}).`,
        handover_active: true,
        to_manager_name: activeHandoverIn.to_manager_name,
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
          `INSERT INTO stock_movements (movement_type, product_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, during_inventory, countersigned_by, notes, user_id)
           VALUES ('IN', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.product_id,
          d.warehouse_id,
          d.quantity,
          prevQty,
          newQty,
          unitPrice,
          d.document_no || allocateDocumentNo(d.warehouse_id, d.doc_type || 'NIR'),
          d.doc_type || 'NIR',
          d.during_inventory || whRow.inventory_frozen ? 1 : 0,
          d.countersigned_by.trim(),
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
    if (getSetting('require_document_no', 'false') === 'true' && !d.document_no.trim()) {
      res.status(400).json({ error: 'Numărul documentului justificativ este obligatoriu conform politicii M.25/2012.' });
      return;
    }
    const activeHandoverOut = getActiveHandover(d.warehouse_id);
    if (activeHandoverOut && !d.countersigned_by.trim()) {
      res.status(409).json({
        error: `Gestiunea "${whOut.name}" se află în predare-primire activă (${activeHandoverOut.ozu_number}, M.25/2012). Operațiunea necesită contrasemnătura primitorului (${activeHandoverOut.to_manager_name}).`,
        handover_active: true,
        to_manager_name: activeHandoverOut.to_manager_name,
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
          `INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, during_inventory, countersigned_by, notes, user_id)
           VALUES ('OUT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.product_id,
          d.warehouse_id,
          d.quantity,
          prevQty,
          newQty,
          product.unit_price,
          d.document_no || allocateDocumentNo(d.warehouse_id, d.doc_type || 'BON_CONSUM'),
          d.doc_type || 'BON_CONSUM',
          d.during_inventory || whOut.inventory_frozen ? 1 : 0,
          d.countersigned_by.trim(),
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
    const activeHandoverTr = getActiveHandover(d.from_warehouse_id) || getActiveHandover(d.to_warehouse_id);
    if (activeHandoverTr && !d.countersigned_by.trim()) {
      res.status(409).json({
        error: `Una dintre gestiunile implicate se află în predare-primire activă (${activeHandoverTr.ozu_number}, M.25/2012). Este necesară contrasemnătura primitorului (${activeHandoverTr.to_manager_name}).`,
        handover_active: true,
        to_manager_name: activeHandoverTr.to_manager_name,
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
          `INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, during_inventory, countersigned_by, notes, user_id)
           VALUES ('TRANSFER', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.product_id,
          d.from_warehouse_id,
          d.to_warehouse_id,
          d.quantity,
          prevFromQty,
          newFromQty,
          product.unit_price,
          d.document_no || allocateDocumentNo(d.from_warehouse_id, d.doc_type || 'BPTR'),
          d.doc_type || 'BPTR',
          d.during_inventory || fromWh.inventory_frozen || toWh.inventory_frozen ? 1 : 0,
          d.countersigned_by.trim(),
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
          d.document_no || allocateDocumentNo(d.warehouse_id, d.doc_type || 'PV_INVENTAR'),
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

// Official Storno (Immutable audit trail - no deletions, only reversal with justifying document)
router.post(
  '/movements/:id/storno',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const origId = Number(req.params.id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    const customDocNo = typeof req.body?.document_no === 'string' ? req.body.document_no.trim() : '';

    if (!reason || reason.length < 3) {
      res.status(400).json({ error: 'Introduceți motivul stornării (minim 3 caractere).' });
      return;
    }

    const orig = db.prepare('SELECT * FROM stock_movements WHERE id = ?').get(origId) as
      | {
          id: number;
          movement_type: 'IN' | 'OUT' | 'TRANSFER' | 'ADJUST';
          product_id: number;
          from_warehouse_id: number | null;
          to_warehouse_id: number | null;
          quantity: number;
          unit_price: number;
          document_no: string;
          doc_type: string;
          storno_of_movement_id: number | null;
        }
      | undefined;

    if (!orig) {
      res.status(404).json({ error: 'Mișcarea solicitată nu există.' });
      return;
    }
    if (orig.doc_type === 'STORNO' || orig.storno_of_movement_id) {
      res.status(400).json({ error: 'O mișcare de stornare nu poate fi stornată din nou.' });
      return;
    }
    const alreadyStorned = db
      .prepare('SELECT id, document_no FROM stock_movements WHERE storno_of_movement_id = ?')
      .get(orig.id) as { id: number; document_no: string } | undefined;
    if (alreadyStorned) {
      res.status(409).json({
        error: `Această mișcare a fost deja stornată prin documentul ${alreadyStorned.document_no}.`,
      });
      return;
    }

    const allowNegative = getSetting('allow_negative_stock', 'false') === 'true';

    try {
      const result = db.transaction(() => {
        const refWhId = orig.to_warehouse_id || orig.from_warehouse_id || 0;
        const stornoDoc = customDocNo || allocateDocumentNo(refWhId, 'STORNO');
        const stornoNotes = `Stornare document ${orig.document_no || '#' + orig.id}: ${reason}`;

        if (orig.movement_type === 'IN' && orig.to_warehouse_id) {
          const lvl = db
            .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
            .get(orig.product_id, orig.to_warehouse_id) as { id: number; quantity: number } | undefined;
          const prevQty = lvl ? Number(lvl.quantity) : 0;
          const newQty = prevQty - orig.quantity;
          if (!allowNegative && newQty < 0) {
            throw new Error(`Stoc insuficient pentru stornarea intrării (disponibil ${prevQty}, de stornat ${orig.quantity}).`);
          }
          if (lvl) {
            db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(newQty, lvl.id);
          }
          const info = db
            .prepare(
              `INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, storno_of_movement_id, notes, user_id)
               VALUES ('OUT', ?, ?, ?, ?, ?, ?, ?, 'STORNO', ?, ?, ?)`
            )
            .run(orig.product_id, orig.to_warehouse_id, orig.quantity, prevQty, newQty, orig.unit_price, stornoDoc, orig.id, stornoNotes, req.user!.id);
          return { storno_movement_id: info.lastInsertRowid, document_no: stornoDoc, new_quantity: newQty };
        }

        if (orig.movement_type === 'OUT' && orig.from_warehouse_id) {
          const lvl = db
            .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
            .get(orig.product_id, orig.from_warehouse_id) as { id: number; quantity: number } | undefined;
          const prevQty = lvl ? Number(lvl.quantity) : 0;
          const newQty = prevQty + orig.quantity;
          if (lvl) {
            db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(newQty, lvl.id);
          } else {
            db.prepare('INSERT INTO stock_levels (product_id, warehouse_id, quantity) VALUES (?, ?, ?)').run(orig.product_id, orig.from_warehouse_id, newQty);
          }
          const info = db
            .prepare(
              `INSERT INTO stock_movements (movement_type, product_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, storno_of_movement_id, notes, user_id)
               VALUES ('IN', ?, ?, ?, ?, ?, ?, ?, 'STORNO', ?, ?, ?)`
            )
            .run(orig.product_id, orig.from_warehouse_id, orig.quantity, prevQty, newQty, orig.unit_price, stornoDoc, orig.id, stornoNotes, req.user!.id);
          return { storno_movement_id: info.lastInsertRowid, document_no: stornoDoc, new_quantity: newQty };
        }

        if (orig.movement_type === 'TRANSFER' && orig.from_warehouse_id && orig.to_warehouse_id) {
          const srcLvl = db
            .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
            .get(orig.product_id, orig.to_warehouse_id) as { id: number; quantity: number } | undefined;
          const prevSrc = srcLvl ? Number(srcLvl.quantity) : 0;
          const newSrc = prevSrc - orig.quantity;
          if (!allowNegative && newSrc < 0) {
            throw new Error(`Stoc insuficient în gestiunea destinație pentru stornarea transferului (disponibil ${prevSrc}).`);
          }
          if (srcLvl) {
            db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(newSrc, srcLvl.id);
          }
          const dstLvl = db
            .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
            .get(orig.product_id, orig.from_warehouse_id) as { id: number; quantity: number } | undefined;
          const prevDst = dstLvl ? Number(dstLvl.quantity) : 0;
          const newDst = prevDst + orig.quantity;
          if (dstLvl) {
            db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(newDst, dstLvl.id);
          } else {
            db.prepare('INSERT INTO stock_levels (product_id, warehouse_id, quantity) VALUES (?, ?, ?)').run(orig.product_id, orig.from_warehouse_id, newDst);
          }
          const info = db
            .prepare(
              `INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, storno_of_movement_id, notes, user_id)
               VALUES ('TRANSFER', ?, ?, ?, ?, ?, ?, ?, ?, 'STORNO', ?, ?, ?)`
            )
            .run(orig.product_id, orig.to_warehouse_id, orig.from_warehouse_id, orig.quantity, prevSrc, newSrc, orig.unit_price, stornoDoc, orig.id, stornoNotes, req.user!.id);
          return { storno_movement_id: info.lastInsertRowid, document_no: stornoDoc, new_quantity: newDst };
        }

        throw new Error('Ajustările de inventar se corectează printr-o nouă ajustare cu proces-verbal.');
      })();

      res.status(201).json({ ok: true, ...result });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Eroare la stornare.' });
    }
  }
);

// Fișa de magazie (cod 14-3-8) cu sold scriptic cumulativ și barări oficiale (Fi.-12 art. 20)
router.get('/fisa-magazie', authenticate, (req: Request, res: Response) => {
  const warehouseId = Number(req.query.warehouse_id || 0);
  const productId = Number(req.query.product_id || 0);
  if (!warehouseId || !productId) {
    res.status(400).json({ error: 'Selectați gestiunea și produsul pentru Fișa de magazie.' });
    return;
  }

  const warehouse = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(warehouseId);
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!warehouse || !product) {
    res.status(404).json({ error: 'Gestiunea sau produsul nu există.' });
    return;
  }

  const level = db
    .prepare('SELECT quantity, min_quantity, shelf_location FROM stock_levels WHERE warehouse_id = ? AND product_id = ?')
    .get(warehouseId, productId) as { quantity: number; min_quantity: number; shelf_location: string } | undefined;

  const rows = db
    .prepare(
      `SELECT sm.*, u.full_name as user_name
       FROM stock_movements sm
       LEFT JOIN users u ON u.id = sm.user_id
       WHERE sm.product_id = ? AND (sm.from_warehouse_id = ? OR sm.to_warehouse_id = ?)
       ORDER BY sm.created_at ASC, sm.id ASC`
    )
    .all(productId, warehouseId, warehouseId) as Array<Record<string, unknown>>;

  let running = 0;
  const entries = rows.map((r) => {
    let qtyIn = 0;
    let qtyOut = 0;
    const mType = String(r.movement_type);
    const q = Number(r.quantity || 0);
    if (mType === 'IN') {
      qtyIn = q;
      running += q;
    } else if (mType === 'OUT') {
      qtyOut = q;
      running -= q;
    } else if (mType === 'TRANSFER') {
      if (Number(r.to_warehouse_id) === warehouseId) {
        qtyIn = q;
        running += q;
      } else {
        qtyOut = q;
        running -= q;
      }
    } else if (mType === 'ADJUST') {
      if (q >= 0) {
        qtyIn = q;
      } else {
        qtyOut = Math.abs(q);
      }
      running = Number(r.new_quantity ?? running + q);
    }
    return {
      ...r,
      qty_in: qtyIn,
      qty_out: qtyOut,
      running_balance: running,
    };
  });

  const bars = db
    .prepare(
      `SELECT b.*, oi.title as inventory_title
       FROM warehouse_card_bars b
       LEFT JOIN official_inventories oi ON oi.id = b.inventory_id
       WHERE b.warehouse_id = ? AND b.product_id = ?
       ORDER BY b.created_at ASC, b.id ASC`
    )
    .all(warehouseId, productId);

  res.json({
    warehouse,
    product,
    current_level: level || { quantity: 0, min_quantity: 0, shelf_location: '' },
    current_stock: level || { quantity: 0, min_quantity: 0, shelf_location: '' },
    entries,
    bars,
  });
});

// Barare oficială Fișă de magazie la inventariere (Fi.-12 art. 20)
router.post(
  '/fisa-magazie/barare',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator', 'contabil'),
  (req: Request, res: Response) => {
    const warehouseId = Number(req.body?.warehouse_id || 0);
    const productId = Number(req.body?.product_id || 0);
    const inventoryId = req.body?.inventory_id ? Number(req.body.inventory_id) : null;
    const ozuNumber = typeof req.body?.ozu_number === 'string' ? req.body.ozu_number.trim() : '';
    const commissionMember =
      typeof req.body?.commission_member === 'string' && req.body.commission_member.trim()
        ? req.body.commission_member.trim()
        : req.user!.full_name;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    if (!warehouseId || !productId) {
      res.status(400).json({ error: 'Gestiunea și produsul sunt obligatorii pentru bararea fișei.' });
      return;
    }
    const lvl = db
      .prepare('SELECT quantity FROM stock_levels WHERE warehouse_id = ? AND product_id = ?')
      .get(warehouseId, productId) as { quantity: number } | undefined;
    const currentQty = lvl ? Number(lvl.quantity) : 0;

    const info = db
      .prepare(
        `INSERT INTO warehouse_card_bars (warehouse_id, product_id, inventory_id, ozu_number, barred_qty, barred_by_name, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        warehouseId,
        productId,
        inventoryId,
        ozuNumber || 'OZU inventariere',
        currentQty,
        commissionMember,
        notes || 'Fișă barată de comisie înainte de numărarea faptică (Fi.-12 art. 20).',
        req.user!.id
      );

    const bar = db.prepare('SELECT * FROM warehouse_card_bars WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ ok: true, bar });
  }
);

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
