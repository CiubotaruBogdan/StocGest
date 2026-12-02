import { Router, Request, Response } from 'express';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { db, getAllSettings, getSetting } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { toCsv } from '../utils/csv';
import { createNotificationForUsers } from '../utils/mailAndNotify';

const router = Router();

const DOC_PREFIX_MAP: Record<string, string> = {
  NIR: 'NIR',
  BON_CONSUM: 'BC',
  BPTR: 'BPTR',
  TRANSFER: 'BT',
  PREDARE_PRIMIRE: 'PP',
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

// ============================================================================
// TRANSFER ȘI OPERAȚIUNI PRIN DOCUMENTE OFICIALE & FIȘIERE (XLSX / CSV)
// Bon de transfer, BPTR, PV Predare-Primire, Bon de consum, NIR
// ============================================================================

const DOC_TITLE_MAP: Record<string, string> = {
  TRANSFER: 'BON DE TRANSFER ÎNTRE GESTIUNI',
  BPTR: 'BON DE PREDARE, TRANSFER, RESTITUIRE (BPTR)',
  PREDARE_PRIMIRE: 'PROCES-VERBAL / BON DE PREDARE-PRIMIRE',
  BON_CONSUM: 'BON DE CONSUM / IEȘIRE DIN GESTIUNE',
  NIR: 'NOTĂ DE INTRARE-RECEPȚIE (NIR)',
};

router.get('/documents/template', authenticate, async (req: Request, res: Response) => {
  const docType = String(req.query.doc_type || 'BPTR').toUpperCase();
  const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : null;
  const includeStock = req.query.include_stock === '1' || req.query.include_stock === 'true';
  const title = DOC_TITLE_MAP[docType] || 'BON DE TRANSFER / PREDARE-PRIMIRE';

  const wb = new ExcelJS.Workbook();
  wb.creator = 'StocGest v2.1.0';
  const ws = wb.addWorksheet('Document Transfer', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.columns = [
    { width: 22 },
    { width: 16 },
    { width: 34 },
    { width: 12 },
    { width: 10 },
    { width: 16 },
    { width: 18 },
    { width: 28 },
  ];

  const fontBold = { name: 'Times New Roman', size: 10, bold: true };
  const fontBase = { name: 'Times New Roman', size: 10 };
  const border: Partial<ExcelJS.Borders> = {
    top: { style: 'thin' },
    left: { style: 'thin' },
    bottom: { style: 'thin' },
    right: { style: 'thin' },
  };

  ws.mergeCells('A1:H1');
  ws.getCell('A1').value = title;
  ws.getCell('A1').font = { name: 'Times New Roman', size: 13, bold: true };
  ws.getCell('A1').alignment = { horizontal: 'center' };

  ws.getCell('A2').value = 'Tip document:';
  ws.getCell('A2').font = fontBold;
  ws.getCell('B2').value = docType;
  ws.getCell('B2').font = fontBase;
  ws.getCell('C2').value = 'Completați coloana Cantitate (>0) pentru produsele transferate și încărcați fișierul în StocGest.';
  ws.getCell('C2').font = { name: 'Times New Roman', size: 9, italic: true };

  const headerRow = ws.getRow(4);
  ['Cod de bare', 'SKU', 'Denumire produs', 'Cantitate', 'U.M.', 'Nr. inventar', 'Locație raft', 'Observații'].forEach(
    (h, idx) => {
      const c = headerRow.getCell(idx + 1);
      c.value = h;
      c.font = fontBold;
      c.border = border;
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
    }
  );
  headerRow.height = 24;

  let sampleRows: Array<{ barcode: string; sku: string; name: string; qty: number; unit: string; shelf: string }> = [];
  if (includeStock && warehouseId) {
    const rows = db
      .prepare(
        `SELECT p.barcode, p.sku, p.name, p.unit, sl.quantity, sl.shelf_location
         FROM stock_levels sl
         JOIN products p ON p.id = sl.product_id
         WHERE sl.warehouse_id = ? AND sl.quantity > 0 AND p.is_active = 1
         ORDER BY p.name ASC LIMIT 50`
      )
      .all(warehouseId) as Array<Record<string, unknown>>;
    sampleRows = rows.map((r) => ({
      barcode: String(r.barcode || ''),
      sku: String(r.sku || ''),
      name: String(r.name || ''),
      qty: Math.min(1, Number(r.quantity || 1)),
      unit: String(r.unit || 'buc'),
      shelf: String(r.shelf_location || ''),
    }));
  } else {
    const rows = db
      .prepare('SELECT barcode, sku, name, unit FROM products WHERE is_active = 1 ORDER BY id ASC LIMIT 5')
      .all() as Array<Record<string, unknown>>;
    sampleRows = rows.map((r) => ({
      barcode: String(r.barcode || ''),
      sku: String(r.sku || ''),
      name: String(r.name || ''),
      qty: 1,
      unit: String(r.unit || 'buc'),
      shelf: '',
    }));
  }

  sampleRows.forEach((s, idx) => {
    const row = ws.getRow(5 + idx);
    row.values = [s.barcode, s.sku, s.name, s.qty, s.unit, '', s.shelf, ''];
    for (let c = 1; c <= 8; c++) {
      row.getCell(c).font = fontBase;
      row.getCell(c).border = border;
    }
  });

  const fname = `sablon_${docType.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
  await wb.xlsx.write(res);
  res.end();
});

function parseCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

router.post(
  '/documents/parse-file',
  authenticate,
  requireRole('administrator', 'gestionar'),
  async (req: Request, res: Response) => {
    const filename = String(req.body?.filename || '').toLowerCase();
    const contentBase64 = String(req.body?.content_base64 || '');
    const fromWarehouseId = req.body?.from_warehouse_id ? Number(req.body.from_warehouse_id) : null;

    if (!contentBase64) {
      res.status(400).json({ error: 'Fișierul lipsește.' });
      return;
    }

    const buf = Buffer.from(contentBase64, 'base64');
    const rawRows: string[][] = [];
    let detectedDocType = '';

    try {
      if (filename.endsWith('.xlsx') || filename.endsWith('.xls')) {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buf as unknown as ArrayBuffer);
        const ws = wb.worksheets[0];
        if (!ws) {
          res.status(400).json({ error: 'Fișierul Excel nu conține nicio foaie de calcul.' });
          return;
        }
        ws.eachRow((row) => {
          const vals: string[] = [];
          row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const v = cell.text !== undefined ? String(cell.text).trim() : String(cell.value ?? '').trim();
            vals[colNumber - 1] = v;
          });
          if (vals.some((v) => v && v.trim() !== '')) {
            rawRows.push(vals.map((v) => (v || '').trim()));
          }
        });
      } else {
        const text = buf.toString('utf8').replace(/^\uFEFF/, '');
        const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
        const firstLine = lines[0] || '';
        const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
        for (const l of lines) {
          rawRows.push(parseCsvLine(l, sep));
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Eroare la citirea fișierului.';
      res.status(400).json({ error: `Nu s-a putut citi fișierul: ${msg}` });
      return;
    }

    // Detect header row & doc type metadata
    let headerIdx = -1;
    for (let i = 0; i < Math.min(rawRows.length, 15); i++) {
      const joined = rawRows[i].join(' ').toLowerCase();
      if (joined.includes('tip document') && rawRows[i][1]) {
        detectedDocType = rawRows[i][1].trim().toUpperCase();
      }
      if (
        (joined.includes('cod') || joined.includes('barcode') || joined.includes('sku')) &&
        (joined.includes('cant') || joined.includes('qty') || joined.includes('denumire') || joined.includes('produs'))
      ) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx === -1) headerIdx = 0;

    const headers = rawRows[headerIdx].map((h) => h.toLowerCase());
    const findCol = (keywords: string[]) => headers.findIndex((h) => keywords.some((k) => h.includes(k)));
    const colBarcode = findCol(['cod de bare', 'cod bare', 'barcode', 'cod']);
    const colSku = findCol(['sku', 'cod intern']);
    const colName = findCol(['denumire', 'produs', 'echipament', 'name']);
    const colQty = findCol(['cantitate', 'cant', 'qty']);
    const colInvNo = findCol(['inventar', 'nr. inv', 'serie']);
    const colShelf = findCol(['raft', 'loca', 'shelf']);
    const colNotes = findCol(['observa', 'not', 'motiv']);

    const dataRows = rawRows.slice(headerIdx + 1);
    const allProducts = db
      .prepare('SELECT id, barcode, sku, name, unit, unit_price FROM products WHERE is_active = 1')
      .all() as Array<{ id: number; barcode: string; sku: string | null; name: string; unit: string; unit_price: number }>;

    const byBarcode = new Map(allProducts.map((p) => [p.barcode.toLowerCase(), p]));
    const bySku = new Map(allProducts.filter((p) => p.sku).map((p) => [String(p.sku).toLowerCase(), p]));
    const byName = new Map(allProducts.map((p) => [p.name.toLowerCase(), p]));

    const stockMap = new Map<number, number>();
    if (fromWarehouseId) {
      const sls = db
        .prepare('SELECT product_id, quantity FROM stock_levels WHERE warehouse_id = ?')
        .all(fromWarehouseId) as Array<{ product_id: number; quantity: number }>;
      for (const s of sls) stockMap.set(s.product_id, Number(s.quantity));
    }

    const parsedRows = [];
    for (let i = 0; i < dataRows.length; i++) {
      const r = dataRows[i];
      const bc = colBarcode >= 0 ? (r[colBarcode] || '').trim() : (r[0] || '').trim();
      const sku = colSku >= 0 ? (r[colSku] || '').trim() : '';
      const name = colName >= 0 ? (r[colName] || '').trim() : '';
      const qtyRaw = colQty >= 0 ? (r[colQty] || '').replace(',', '.').trim() : '1';
      const qty = Number(qtyRaw);
      const invNo = colInvNo >= 0 ? (r[colInvNo] || '').trim() : '';
      const shelf = colShelf >= 0 ? (r[colShelf] || '').trim() : '';
      const notes = colNotes >= 0 ? (r[colNotes] || '').trim() : '';

      if (!bc && !sku && !name) continue;
      if (bc.toLowerCase().startsWith('total') || name.toLowerCase().startsWith('total')) continue;

      const matched =
        (bc ? byBarcode.get(bc.toLowerCase()) : undefined) ||
        (sku ? bySku.get(sku.toLowerCase()) : undefined) ||
        (name ? byName.get(name.toLowerCase()) : undefined);

      const availableStock = matched && fromWarehouseId ? stockMap.get(matched.id) ?? 0 : null;
      const errors: string[] = [];
      if (!matched) errors.push('Produs negăsit în catalog după cod bare/SKU/denumire.');
      if (!Number.isFinite(qty) || qty <= 0) errors.push('Cantitatea trebuie să fie > 0.');
      if (matched && availableStock !== null && qty > availableStock) {
        errors.push(`Stoc insuficient în gestiunea sursă (disponibil: ${availableStock}).`);
      }

      parsedRows.push({
        row_index: i + 1,
        input_barcode: bc,
        input_sku: sku,
        input_name: name,
        product_id: matched ? matched.id : null,
        barcode: matched ? matched.barcode : bc,
        product_name: matched ? matched.name : name || bc,
        unit: matched ? matched.unit : 'buc',
        unit_price: matched ? matched.unit_price : 0,
        quantity: Number.isFinite(qty) && qty > 0 ? qty : 0,
        available_stock: availableStock,
        inventory_number: invNo,
        shelf_location: shelf,
        notes,
        valid: errors.length === 0,
        errors,
      });
    }

    res.json({
      ok: true,
      detected_doc_type: DOC_TITLE_MAP[detectedDocType] ? detectedDocType : null,
      rows: parsedRows,
      valid_count: parsedRows.filter((r) => r.valid).length,
      error_count: parsedRows.filter((r) => !r.valid).length,
    });
  }
);

const docExecuteSchema = z.object({
  doc_type: z.enum(['TRANSFER', 'BPTR', 'PREDARE_PRIMIRE', 'BON_CONSUM', 'NIR']),
  from_warehouse_id: z.number().int().positive().nullable().optional(),
  to_warehouse_id: z.number().int().positive().nullable().optional(),
  to_person_id: z.number().int().positive().nullable().optional(),
  document_no: z.string().trim().max(80).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  countersigned_by: z.string().trim().max(120).optional().default(''),
  source_filename: z.string().trim().max(180).optional().default(''),
  items: z
    .array(
      z.object({
        product_id: z.number().int().positive(),
        quantity: z.number().positive(),
        inventory_number: z.string().trim().max(80).optional().default(''),
        shelf_location: z.string().trim().max(80).optional().default(''),
        notes: z.string().trim().max(300).optional().default(''),
      })
    )
    .min(1, 'Adăugați cel puțin un produs în document.'),
});

router.post(
  '/documents/execute',
  authenticate,
  requireRole('administrator', 'gestionar'),
  async (req: Request, res: Response) => {
    const parsed = docExecuteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date document invalide.' });
      return;
    }
    const d = parsed.data;
    const allowNegative = getSetting('allow_negative_stock', 'false') === 'true';

    if ((d.doc_type === 'TRANSFER' || d.doc_type === 'BPTR') && (!d.from_warehouse_id || !d.to_warehouse_id)) {
      res.status(400).json({ error: 'Selectați atât gestiunea sursă, cât și gestiunea destinație.' });
      return;
    }
    if ((d.doc_type === 'TRANSFER' || d.doc_type === 'BPTR') && d.from_warehouse_id === d.to_warehouse_id) {
      res.status(400).json({ error: 'Gestiunea sursă și gestiunea destinație trebuie să fie diferite.' });
      return;
    }
    if (d.doc_type === 'PREDARE_PRIMIRE' && !d.from_warehouse_id) {
      res.status(400).json({ error: 'Selectați gestiunea care predă materialele.' });
      return;
    }
    if (d.doc_type === 'PREDARE_PRIMIRE' && !d.to_warehouse_id && !d.to_person_id) {
      res.status(400).json({ error: 'Selectați gestiunea primitoare sau persoana care primește materialele.' });
      return;
    }
    if (d.doc_type === 'BON_CONSUM' && !d.from_warehouse_id) {
      res.status(400).json({ error: 'Selectați gestiunea din care se efectuează ieșirea.' });
      return;
    }
    if (d.doc_type === 'NIR' && !d.to_warehouse_id) {
      res.status(400).json({ error: 'Selectați gestiunea în care intră produsele.' });
      return;
    }

    // Check inventory freeze on involved warehouses
    const checkWhIds = [d.from_warehouse_id, d.to_warehouse_id].filter(Boolean) as number[];
    for (const whId of checkWhIds) {
      const wh = db
        .prepare('SELECT id, code, name, inventory_frozen FROM warehouses WHERE id = ?')
        .get(whId) as { id: number; code: string; name: string; inventory_frozen: number } | undefined;
      if (!wh) {
        res.status(404).json({ error: 'Gestiunea selectată nu a fost găsită.' });
        return;
      }
      if (wh.inventory_frozen) {
        res.status(409).json({
          error: `Gestiunea ${wh.code} (${wh.name}) este blocată (înghețată) pentru inventariere în curs (Fi.-12 art. 23).`,
        });
        return;
      }
      const handover = getActiveHandover(whId);
      if (handover && !d.countersigned_by.trim()) {
        res.status(409).json({
          error: `Gestiunea ${wh.code} este în predare-primire (OZU ${handover.ozu_number}). Completați contrasemnătura primitorului (${handover.to_manager_name}).`,
        });
        return;
      }
    }

    const refWhId = d.from_warehouse_id || d.to_warehouse_id || 0;
    let finalDocNo = d.document_no.trim();
    const executedItems: Array<Record<string, unknown>> = [];

    try {
      db.transaction(() => {
        if (!finalDocNo) {
          finalDocNo = allocateDocumentNo(refWhId, d.doc_type);
        }
        const extraNote = [d.notes, d.source_filename ? `Import fișier: ${d.source_filename}` : '']
          .filter(Boolean)
          .join(' | ');

        for (const item of d.items) {
          const prod = db
            .prepare('SELECT id, barcode, sku, name, unit, unit_price FROM products WHERE id = ? AND is_active = 1')
            .get(item.product_id) as
            | { id: number; barcode: string; sku: string | null; name: string; unit: string; unit_price: number }
            | undefined;
          if (!prod) {
            throw new Error(`Produsul cu ID ${item.product_id} nu există sau este inactiv.`);
          }
          const itemNote = [item.notes, extraNote].filter(Boolean).join(' | ');

          if (d.doc_type === 'NIR') {
            const sl = db
              .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
              .get(prod.id, d.to_warehouse_id!) as { id: number; quantity: number } | undefined;
            const prevQty = sl ? Number(sl.quantity) : 0;
            const nextQty = prevQty + item.quantity;
            if (sl) {
              db.prepare(
                "UPDATE stock_levels SET quantity = ?, shelf_location = CASE WHEN ? != '' THEN ? ELSE shelf_location END, updated_at = datetime('now') WHERE id = ?"
              ).run(nextQty, item.shelf_location, item.shelf_location, sl.id);
            } else {
              db.prepare(
                'INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity, shelf_location) VALUES (?, ?, ?, 0, ?)'
              ).run(prod.id, d.to_warehouse_id!, nextQty, item.shelf_location);
            }
            db.prepare(
              `INSERT INTO stock_movements (movement_type, product_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, countersigned_by, notes, user_id)
               VALUES ('IN', ?, ?, ?, ?, ?, ?, ?, 'NIR', ?, ?, ?)`
            ).run(
              prod.id,
              d.to_warehouse_id!,
              item.quantity,
              prevQty,
              nextQty,
              prod.unit_price,
              finalDocNo,
              d.countersigned_by,
              itemNote,
              req.user!.id
            );
          } else if (d.doc_type === 'BON_CONSUM') {
            const sl = db
              .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
              .get(prod.id, d.from_warehouse_id!) as { id: number; quantity: number } | undefined;
            const prevQty = sl ? Number(sl.quantity) : 0;
            if (!allowNegative && prevQty < item.quantity) {
              throw new Error(`Stoc insuficient pentru „${prod.name}” (disponibil ${prevQty}, solicitat ${item.quantity}).`);
            }
            const nextQty = prevQty - item.quantity;
            if (sl) {
              db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(nextQty, sl.id);
            } else {
              db.prepare('INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity) VALUES (?, ?, ?, 0)').run(
                prod.id,
                d.from_warehouse_id!,
                nextQty
              );
            }
            db.prepare(
              `INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, countersigned_by, notes, user_id)
               VALUES ('OUT', ?, ?, ?, ?, ?, ?, ?, 'BON_CONSUM', ?, ?, ?)`
            ).run(
              prod.id,
              d.from_warehouse_id!,
              item.quantity,
              prevQty,
              nextQty,
              prod.unit_price,
              finalDocNo,
              d.countersigned_by,
              itemNote,
              req.user!.id
            );
          } else if (d.doc_type === 'PREDARE_PRIMIRE' && d.to_person_id) {
            const person = db.prepare('SELECT id, full_name FROM persons WHERE id = ?').get(d.to_person_id) as
              | { id: number; full_name: string }
              | undefined;
            if (!person) throw new Error('Persoana destinatară nu a fost găsită.');
            const sl = db
              .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
              .get(prod.id, d.from_warehouse_id!) as { id: number; quantity: number } | undefined;
            const prevQty = sl ? Number(sl.quantity) : 0;
            if (!allowNegative && prevQty < item.quantity) {
              throw new Error(`Stoc insuficient pentru „${prod.name}” (disponibil ${prevQty}, solicitat ${item.quantity}).`);
            }
            const nextQty = prevQty - item.quantity;
            if (sl) {
              db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(nextQty, sl.id);
            } else {
              db.prepare('INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity) VALUES (?, ?, ?, 0)').run(
                prod.id,
                d.from_warehouse_id!,
                nextQty
              );
            }
            db.prepare(
              `INSERT INTO person_assignments (person_id, product_id, warehouse_id, quantity, inventory_number, condition_status, document_no, notes, status, assigned_by)
               VALUES (?, ?, ?, ?, ?, 'Bună', ?, ?, 'active', ?)`
            ).run(
              person.id,
              prod.id,
              d.from_warehouse_id!,
              item.quantity,
              item.inventory_number,
              finalDocNo,
              itemNote || `Predare-primire conform ${finalDocNo}`,
              req.user!.id
            );
            db.prepare(
              `INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, countersigned_by, notes, user_id)
               VALUES ('OUT', ?, ?, ?, ?, ?, ?, ?, 'PREDARE_PRIMIRE', ?, ?, ?)`
            ).run(
              prod.id,
              d.from_warehouse_id!,
              item.quantity,
              prevQty,
              nextQty,
              prod.unit_price,
              finalDocNo,
              d.countersigned_by,
              `Predare către ${person.full_name}${itemNote ? ` · ${itemNote}` : ''}`,
              req.user!.id
            );
          } else {
            // TRANSFER / BPTR / PREDARE_PRIMIRE între gestiuni
            const src = db
              .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
              .get(prod.id, d.from_warehouse_id!) as { id: number; quantity: number } | undefined;
            const prevSrc = src ? Number(src.quantity) : 0;
            if (!allowNegative && prevSrc < item.quantity) {
              throw new Error(`Stoc insuficient pentru „${prod.name}” în gestiunea sursă (disponibil ${prevSrc}, solicitat ${item.quantity}).`);
            }
            const nextSrc = prevSrc - item.quantity;
            if (src) {
              db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(nextSrc, src.id);
            } else {
              db.prepare('INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity) VALUES (?, ?, ?, 0)').run(
                prod.id,
                d.from_warehouse_id!,
                nextSrc
              );
            }
            const dst = db
              .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
              .get(prod.id, d.to_warehouse_id!) as { id: number; quantity: number } | undefined;
            if (dst) {
              db.prepare(
                "UPDATE stock_levels SET quantity = quantity + ?, shelf_location = CASE WHEN ? != '' THEN ? ELSE shelf_location END, updated_at = datetime('now') WHERE id = ?"
              ).run(item.quantity, item.shelf_location, item.shelf_location, dst.id);
            } else {
              db.prepare(
                'INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity, shelf_location) VALUES (?, ?, ?, 0, ?)'
              ).run(prod.id, d.to_warehouse_id!, item.quantity, item.shelf_location);
            }
            db.prepare(
              `INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, doc_type, countersigned_by, notes, user_id)
               VALUES ('TRANSFER', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              prod.id,
              d.from_warehouse_id!,
              d.to_warehouse_id!,
              item.quantity,
              prevSrc,
              nextSrc,
              prod.unit_price,
              finalDocNo,
              d.doc_type,
              d.countersigned_by,
              itemNote,
              req.user!.id
            );
          }

          executedItems.push({
            product_id: prod.id,
            barcode: prod.barcode,
            sku: prod.sku || '',
            product_name: prod.name,
            unit: prod.unit,
            unit_price: prod.unit_price,
            quantity: item.quantity,
            line_total: Math.round(prod.unit_price * item.quantity * 100) / 100,
            inventory_number: item.inventory_number,
            shelf_location: item.shelf_location,
            notes: item.notes,
          });
        }
      })();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Eroare la executarea documentului.';
      res.status(400).json({ error: msg });
      return;
    }

    const fromWh = d.from_warehouse_id
      ? db.prepare('SELECT id, code, name, manager_name FROM warehouses WHERE id = ?').get(d.from_warehouse_id)
      : null;
    const toWh = d.to_warehouse_id
      ? db.prepare('SELECT id, code, name, manager_name FROM warehouses WHERE id = ?').get(d.to_warehouse_id)
      : null;
    const toPerson = d.to_person_id
      ? db.prepare('SELECT id, full_name, department, employee_code FROM persons WHERE id = ?').get(d.to_person_id)
      : null;

    await createNotificationForUsers({
      roles: ['administrator', 'gestionar', 'contabil'],
      category: 'transfers_docs',
      severity: 'success',
      title: `${DOC_TITLE_MAP[d.doc_type] || d.doc_type} nr. ${finalDocNo}`,
      message: `${req.user!.full_name} a executat documentul cu ${executedItems.length} poziții.`,
      link: '/movements',
    });

    res.status(201).json({
      ok: true,
      document: {
        document_no: finalDocNo,
        doc_type: d.doc_type,
        doc_title: DOC_TITLE_MAP[d.doc_type] || d.doc_type,
        executed_at: new Date().toISOString(),
        executed_by: req.user!.full_name,
        from_warehouse: fromWh,
        to_warehouse: toWh,
        to_person: toPerson,
        notes: d.notes,
        items: executedItems,
        total_value: Math.round(
          executedItems.reduce((s, it) => s + Number(it.line_total || 0), 0) * 100
        ) / 100,
      },
      message: `Documentul ${finalDocNo} (${executedItems.length} poziții) a fost executat cu succes.`,
    });
  }
);

router.get('/documents/recent', authenticate, (_req: Request, res: Response) => {
  const docs = db
    .prepare(
      `SELECT sm.document_no,
              MAX(sm.doc_type) as doc_type,
              MAX(sm.movement_type) as movement_type,
              COUNT(*) as items_count,
              SUM(sm.quantity) as total_qty,
              SUM(sm.quantity * sm.unit_price) as total_value,
              MAX(sm.created_at) as created_at,
              MAX(fw.code || ' ' || fw.name) as from_warehouse_label,
              MAX(tw.code || ' ' || tw.name) as to_warehouse_label,
              MAX(u.full_name) as operator_name
       FROM stock_movements sm
       LEFT JOIN warehouses fw ON fw.id = sm.from_warehouse_id
       LEFT JOIN warehouses tw ON tw.id = sm.to_warehouse_id
       LEFT JOIN users u ON u.id = sm.user_id
       WHERE sm.document_no != ''
       GROUP BY sm.document_no
       ORDER BY MAX(sm.id) DESC
       LIMIT 30`
    )
    .all();
  res.json({ documents: docs });
});

router.get('/documents/export-xlsx', authenticate, async (req: Request, res: Response) => {
  const docNo = String(req.query.document_no || '').trim();
  if (!docNo) {
    res.status(400).json({ error: 'Parametrul document_no este obligatoriu.' });
    return;
  }
  const rows = db
    .prepare(
      `SELECT sm.*, p.barcode, p.sku, p.name as product_name, p.unit,
              fw.code as from_code, fw.name as from_name,
              tw.code as to_code, tw.name as to_name,
              u.full_name as operator_name
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       LEFT JOIN warehouses fw ON fw.id = sm.from_warehouse_id
       LEFT JOIN warehouses tw ON tw.id = sm.to_warehouse_id
       LEFT JOIN users u ON u.id = sm.user_id
       WHERE sm.document_no = ?
       ORDER BY sm.id ASC`
    )
    .all(docNo) as Array<Record<string, unknown>>;

  if (rows.length === 0) {
    res.status(404).json({ error: 'Documentul nu a fost găsit.' });
    return;
  }

  const settings = getAllSettings();
  const first = rows[0];
  const docType = String(first.doc_type || first.movement_type || 'TRANSFER');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Document Transfer');
  ws.columns = [
    { width: 20 },
    { width: 15 },
    { width: 34 },
    { width: 12 },
    { width: 10 },
    { width: 14 },
    { width: 15 },
    { width: 26 },
  ];
  const fontBold = { name: 'Times New Roman', size: 10, bold: true };
  const fontBase = { name: 'Times New Roman', size: 10 };
  const border: Partial<ExcelJS.Borders> = {
    top: { style: 'thin' },
    left: { style: 'thin' },
    bottom: { style: 'thin' },
    right: { style: 'thin' },
  };

  ws.mergeCells('A1:H1');
  ws.getCell('A1').value = `${settings.institution_name || 'StocGest'} | ${DOC_TITLE_MAP[docType] || docType} nr. ${docNo}`;
  ws.getCell('A1').font = { name: 'Times New Roman', size: 12, bold: true };

  ws.getCell('A2').value = 'Tip document:';
  ws.getCell('A2').font = fontBold;
  ws.getCell('B2').value = docType;
  ws.getCell('C2').value = `Sursă: ${first.from_code ? `${first.from_code} ${first.from_name}` : '-'} | Destinație: ${first.to_code ? `${first.to_code} ${first.to_name}` : '-'} | Data: ${String(first.created_at).slice(0, 16)}`;
  ws.getCell('C2').font = fontBase;

  const hdr = ws.getRow(4);
  ['Cod de bare', 'SKU', 'Denumire produs', 'Cantitate', 'U.M.', 'Preț unitar', 'Valoare (RON)', 'Observații'].forEach(
    (h, idx) => {
      const c = hdr.getCell(idx + 1);
      c.value = h;
      c.font = fontBold;
      c.border = border;
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    }
  );

  rows.forEach((r, idx) => {
    const qty = Number(r.quantity || 0);
    const price = Number(r.unit_price || 0);
    const row = ws.getRow(5 + idx);
    row.values = [
      String(r.barcode || ''),
      String(r.sku || ''),
      String(r.product_name || ''),
      qty,
      String(r.unit || 'buc'),
      price,
      Math.round(qty * price * 100) / 100,
      String(r.notes || ''),
    ];
    for (let c = 1; c <= 8; c++) {
      row.getCell(c).font = fontBase;
      row.getCell(c).border = border;
    }
  });

  const safeName = docNo.replace(/[^A-Za-z0-9._-]/g, '_');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="document_${safeName}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});

export default router;
