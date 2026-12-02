import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import {
  BarcodeFormat,
  generateUniqueBarcode,
  isValidEan13,
  peekNextBarcode,
  syncSequenceFromBarcode,
} from '../utils/barcode';
import { toCsv } from '../utils/csv';

const router = Router();

const productSchema = z.object({
  barcode: z.string().trim().min(1, 'Codul de bare este obligatoriu.').max(80),
  barcode_format: z.enum(['CODE128', 'EAN13', 'CODE39', 'QR']).default('CODE128'),
  sku: z.string().trim().max(60).optional().nullable(),
  name: z.string().trim().min(2, 'Denumirea produsului este obligatorie.').max(200),
  description: z.string().trim().max(1000).optional().default(''),
  unit: z.string().trim().min(1).max(30).default('buc'),
  unit_price: z.number().min(0).default(0),
  currency: z.string().trim().max(10).default('RON'),
  is_active: z.boolean().optional().default(true),
  nato_class: z.enum(['CLASA_I', 'CLASA_II', 'CLASA_III', 'CLASA_III_A', 'CLASA_IV', 'CLASA_V']).optional().default('CLASA_II'),
  accounting_category: z.enum(['mijloc_fix', 'obiect_inventar', 'consumabil', 'stoc_rezerva']).optional().default('obiect_inventar'),
  regime: z.enum(['serviciu', 'stoc']).optional().default('serviciu'),
  quality_status: z.enum(['nou', 'in_folosinta', 'necesita_reparatii', 'propus_declasare', 'casat', 'custodie']).optional().default('nou'),
  is_serialized: z.boolean().optional().default(false),
  norm_lifespan_months: z.number().int().min(0).optional().default(0),
  required_qty: z.number().min(0).optional().default(0),
  expiry_date: z.string().trim().max(20).optional().default(''),
  metrology_due_date: z.string().trim().max(20).optional().default(''),
  classification_code: z.string().trim().max(40).optional().default(''),
  depreciation_years: z.number().int().min(0).max(100).optional().default(0),
  commissioning_date: z.string().trim().max(20).optional().default(''),
  global_option_values: z.record(z.string(), z.string()).optional().default({}),
  custom_options: z
    .array(
      z.object({
        option_key: z.string().trim().min(1),
        option_value: z.string().trim(),
        option_unit: z.string().trim().optional().default(''),
      })
    )
    .optional()
    .default([]),
  initial_stocks: z
    .array(
      z.object({
        warehouse_id: z.number().int().positive(),
        quantity: z.number().min(0).default(0),
        min_quantity: z.number().min(0).default(0),
        shelf_location: z.string().trim().max(100).optional().default(''),
      })
    )
    .optional()
    .default([]),
});

export function enrichProduct(row: Record<string, unknown>) {
  const pid = row.id as number;

  const globalOptions = db
    .prepare(
      `SELECT go.id as option_id, go.code, go.name, go.field_type, go.unit, go.show_in_table,
              COALESCE(pgv.value, '') as value
       FROM global_options go
       LEFT JOIN product_global_option_values pgv ON pgv.option_id = go.id AND pgv.product_id = ?
       WHERE go.is_active = 1
       ORDER BY go.sort_order ASC, go.id ASC`
    )
    .all(pid) as Array<{
    option_id: number;
    code: string;
    name: string;
    field_type: string;
    unit: string;
    show_in_table: number;
    value: string;
  }>;

  const customOptions = db
    .prepare(
      `SELECT id, option_key, option_value, option_unit, sort_order
       FROM product_custom_options
       WHERE product_id = ?
       ORDER BY sort_order ASC, id ASC`
    )
    .all(pid);

  const stocks = db
    .prepare(
      `SELECT sl.id, sl.warehouse_id, w.code as warehouse_code, w.name as warehouse_name,
              w.location as warehouse_location, sl.quantity, sl.min_quantity, sl.shelf_location, sl.updated_at
       FROM stock_levels sl
       JOIN warehouses w ON w.id = sl.warehouse_id
       WHERE sl.product_id = ?
       ORDER BY w.code ASC`
    )
    .all(pid) as Array<{
    id: number;
    warehouse_id: number;
    warehouse_code: string;
    warehouse_name: string;
    warehouse_location: string;
    quantity: number;
    min_quantity: number;
    shelf_location: string;
    updated_at: string;
  }>;

  const totalQuantity = stocks.reduce((acc, s) => acc + Number(s.quantity || 0), 0);
  const unitPrice = Number(row.unit_price || 0);
  const hasLowStock = stocks.some((s) => Number(s.min_quantity) > 0 && Number(s.quantity) <= Number(s.min_quantity));

  const globalMap: Record<string, string> = {};
  for (const g of globalOptions) {
    globalMap[String(g.option_id)] = g.value;
  }

  const serialCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM product_serial_units WHERE product_id = ? AND quality_status != 'casat'")
      .get(pid) as { c: number }
  ).c;

  return {
    ...row,
    is_active: Boolean(row.is_active),
    is_serialized: Boolean(row.is_serialized) || serialCount > 0,
    serial_count: serialCount,
    unit_price: unitPrice,
    total_quantity: totalQuantity,
    total_value: totalQuantity * unitPrice,
    has_low_stock: hasLowStock,
    global_options: globalOptions,
    global_option_values: globalMap,
    custom_options: customOptions,
    stocks,
  };
}

// Generate unique barcode (without creating product yet)
// Preview next incremental barcode (read-only)
router.get('/next-barcode', authenticate, (req: Request, res: Response) => {
  const fmt = typeof req.query.format === 'string' ? req.query.format : 'CODE128';
  const format = (['CODE128', 'EAN13', 'CODE39', 'QR'].includes(fmt) ? fmt : 'CODE128') as BarcodeFormat;
  const prefix = typeof req.query.prefix === 'string' ? req.query.prefix : undefined;
  const result = peekNextBarcode(format, prefix);
  res.json({ barcode: result.barcode, sequence: result.sequence, format });
});

// Generate next incremental unique barcode (advances persistent counter)
router.post('/generate-barcode', authenticate, (req: Request, res: Response) => {
  const format = (['CODE128', 'EAN13', 'CODE39', 'QR'].includes(req.body?.format)
    ? req.body.format
    : 'CODE128') as BarcodeFormat;
  const prefix = typeof req.body?.prefix === 'string' ? req.body.prefix : undefined;
  const result = generateUniqueBarcode(format, prefix);
  res.json({ barcode: result.barcode, sequence: result.sequence, format });
});

// ================= HARDWARE BARCODE SCANNER LOOKUP =================
router.get('/scan/:code', authenticate, (req: Request, res: Response) => {
  const rawCode = String(req.params.code || '').trim();
  const source = typeof req.query.source === 'string' ? req.query.source : 'hid';

  if (!rawCode) {
    res.status(400).json({
      found: false,
      code: '',
      error: 'EROARE: Codul de bare scanat este gol.',
    });
    return;
  }

  // Primary exact lookup on barcode (case-insensitive), fallback to SKU
  let row = db
    .prepare(
      `SELECT * FROM products
       WHERE LOWER(barcode) = LOWER(?) OR (sku IS NOT NULL AND sku != '' AND LOWER(sku) = LOWER(?))
       ORDER BY CASE WHEN LOWER(barcode) = LOWER(?) THEN 0 ELSE 1 END
       LIMIT 1`
    )
    .get(rawCode, rawCode, rawCode) as Record<string, unknown> | undefined;

  let serialUnit: Record<string, unknown> | null = null;

  // Fallback lookup on individual serialized unit (unit_barcode, serial_number, inventory_number) - Fi.-12 art. 59
  if (!row) {
    const foundSerial = db
      .prepare(
        `SELECT su.*, w.code as warehouse_code, w.name as warehouse_name,
                per.full_name as person_name, per.department as person_department
         FROM product_serial_units su
         LEFT JOIN warehouses w ON w.id = su.warehouse_id
         LEFT JOIN persons per ON per.id = su.person_id
         WHERE (su.unit_barcode IS NOT NULL AND su.unit_barcode != '' AND LOWER(su.unit_barcode) = LOWER(?))
            OR LOWER(su.serial_number) = LOWER(?)
            OR (su.inventory_number != '' AND LOWER(su.inventory_number) = LOWER(?))
         LIMIT 1`
      )
      .get(rawCode, rawCode, rawCode) as Record<string, unknown> | undefined;
    if (foundSerial) {
      serialUnit = foundSerial;
      row = db.prepare('SELECT * FROM products WHERE id = ?').get(foundSerial.product_id) as
        | Record<string, unknown>
        | undefined;
    }
  }

  if (!row) {
    db.prepare(
      'INSERT INTO scan_logs (scanned_code, found, product_id, source, user_id) VALUES (?, 0, NULL, ?, ?)'
    ).run(rawCode, source, req.user!.id);

    res.status(404).json({
      found: false,
      code: rawCode,
      scanned_at: new Date().toISOString(),
      error: `EROARE: Produsul cu codul de bare "${rawCode}" nu este introdus în aplicație!`,
    });
    return;
  }

  db.prepare(
    'INSERT INTO scan_logs (scanned_code, found, product_id, source, user_id) VALUES (?, 1, ?, ?, ?)'
  ).run(rawCode, row.id as number, source, req.user!.id);

  const enriched = enrichProduct(row);
  res.json({
    found: true,
    code: rawCode,
    scanned_at: new Date().toISOString(),
    product: enriched,
    serial_unit: serialUnit,
  });
});

// Recent scan logs
router.get('/scan-logs', authenticate, (req: Request, res: Response) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const logs = db
    .prepare(
      `SELECT sl.id, sl.scanned_code, sl.found, sl.product_id, sl.source, sl.created_at,
              p.name as product_name, p.barcode as product_barcode, u.full_name as user_name
       FROM scan_logs sl
       LEFT JOIN products p ON p.id = sl.product_id
       LEFT JOIN users u ON u.id = sl.user_id
       ORDER BY sl.id DESC
       LIMIT ?`
    )
    .all(limit);
  res.json({ logs });
});

// Export products catalog as CSV (UTF-8 BOM)
router.get('/export/csv', authenticate, (req: Request, res: Response) => {
  const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : null;
  const rows = db.prepare('SELECT * FROM products WHERE is_active = 1 ORDER BY name ASC').all() as Record<
    string,
    unknown
  >[];
  const globalOptions = db
    .prepare('SELECT id, name FROM global_options WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all() as { id: number; name: string }[];

  let enriched = rows.map(enrichProduct);
  if (warehouseId) {
    enriched = enriched.filter((p) => p.stocks.some((s) => s.warehouse_id === warehouseId));
  }

  const headers = [
    'Cod de bare',
    'Format cod',
    'SKU / Cod intern',
    'Denumire produs',
    'U.M.',
    'Preț unitar (RON)',
    'Stoc total',
    'Valoare totală (RON)',
    'Distribuție pe gestiuni',
    ...globalOptions.map((g) => g.name),
    'Opțiuni custom produs',
  ];

  const csvRows = enriched.map((p) => {
    const prod = p as Record<string, unknown> & ReturnType<typeof enrichProduct>;
    const stockSummary = prod.stocks
      .map((s) => `${s.warehouse_code} ${s.warehouse_name}: ${s.quantity} ${prod.unit}${s.shelf_location ? ` (${s.shelf_location})` : ''}`)
      .join(' | ');
    const customSummary = (prod.custom_options as Array<{ option_key: string; option_value: string; option_unit: string }>)
      .map((c) => `${c.option_key}: ${c.option_value}${c.option_unit ? ' ' + c.option_unit : ''}`)
      .join(' | ');

    return [
      String(prod.barcode),
      String(prod.barcode_format),
      String(prod.sku || ''),
      String(prod.name),
      String(prod.unit),
      Number(prod.unit_price).toFixed(2),
      prod.total_quantity,
      prod.total_value.toFixed(2),
      stockSummary,
      ...globalOptions.map((g) => prod.global_option_values[String(g.id)] || ''),
      customSummary,
    ];
  });

  const csv = toCsv(headers, csvRows);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="stocgest-produse-${new Date().toISOString().slice(0, 10)}.csv"`
  );
  res.send(csv);
});

// List products with full filtering
router.get('/', authenticate, (req: Request, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : null;
  const lowStockOnly = req.query.low_stock === 'true';
  const includeInactive = req.query.include_inactive === 'true';
  const optionFilterId = req.query.option_id ? Number(req.query.option_id) : null;
  const optionFilterVal = typeof req.query.option_value === 'string' ? req.query.option_value.trim().toLowerCase() : '';

  const rows = db
    .prepare(`SELECT * FROM products ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY updated_at DESC, id DESC`)
    .all() as Record<string, unknown>[];

  let products = rows.map(enrichProduct);

  if (warehouseId) {
    products = products.filter((p) => p.stocks.some((s) => s.warehouse_id === warehouseId));
  }

  if (lowStockOnly) {
    products = products.filter((p) => p.has_low_stock);
  }

  if (optionFilterId && optionFilterVal) {
    products = products.filter(
      (p) => (p.global_option_values[String(optionFilterId)] || '').toLowerCase() === optionFilterVal
    );
  }

  if (search) {
    products = products.filter((p) => {
      const rec = p as Record<string, unknown> & ReturnType<typeof enrichProduct>;
      if (
        String(rec.name || '').toLowerCase().includes(search) ||
        String(rec.barcode || '').toLowerCase().includes(search) ||
        String(rec.sku || '').toLowerCase().includes(search) ||
        String(rec.description || '').toLowerCase().includes(search)
      ) {
        return true;
      }
      if (rec.global_options.some((g) => g.value.toLowerCase().includes(search))) {
        return true;
      }
      if (
        (rec.custom_options as Array<{ option_key: string; option_value: string }>).some(
          (c) =>
            c.option_key.toLowerCase().includes(search) ||
            c.option_value.toLowerCase().includes(search)
        )
      ) {
        return true;
      }
      return false;
    });
  }

  res.json({ products });
});

// Get single product detail + recent movements
router.get('/:id', authenticate, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Produsul nu a fost găsit.' });
    return;
  }

  const product = enrichProduct(row);
  const movements = db
    .prepare(
      `SELECT sm.*, fw.code as from_warehouse_code, fw.name as from_warehouse_name,
              tw.code as to_warehouse_code, tw.name as to_warehouse_name,
              u.full_name as user_name
       FROM stock_movements sm
       LEFT JOIN warehouses fw ON fw.id = sm.from_warehouse_id
       LEFT JOIN warehouses tw ON tw.id = sm.to_warehouse_id
       LEFT JOIN users u ON u.id = sm.user_id
       WHERE sm.product_id = ?
       ORDER BY sm.id DESC
       LIMIT 50`
    )
    .all(id);

  res.json({ product, movements });
});

// Create product
router.post(
  '/',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide pentru produs.' });
      return;
    }
    const d = parsed.data;

    if (d.barcode_format === 'EAN13' && !isValidEan13(d.barcode)) {
      res.status(400).json({
        error: 'Codul de bare EAN-13 trebuie să conțină exact 13 cifre cu cifră de control validă (folosiți butonul Generează automat).',
      });
      return;
    }

    // Validate required global options
    const requiredOpts = db
      .prepare('SELECT id, name FROM global_options WHERE is_active = 1 AND is_required = 1')
      .all() as { id: number; name: string }[];
    for (const ro of requiredOpts) {
      const val = d.global_option_values[String(ro.id)];
      if (val === undefined || String(val).trim() === '') {
        res.status(400).json({ error: `Opțiunea generală obligatorie "${ro.name}" trebuie completată.` });
        return;
      }
    }

    const skuVal = d.sku && d.sku.trim() !== '' ? d.sku.trim().toUpperCase() : null;

    try {
      const createdId = db.transaction(() => {
        const info = db
          .prepare(
            `INSERT INTO products (
               barcode, barcode_format, sku, name, description, unit, unit_price, currency, is_active,
               nato_class, accounting_category, regime, quality_status, is_serialized,
               norm_lifespan_months, required_qty, expiry_date, metrology_due_date,
               classification_code, depreciation_years, commissioning_date, created_by
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            d.barcode,
            d.barcode_format,
            skuVal,
            d.name,
            d.description,
            d.unit,
            d.unit_price,
            d.currency,
            d.is_active ? 1 : 0,
            d.nato_class,
            d.accounting_category,
            d.regime,
            d.quality_status,
            d.is_serialized ? 1 : 0,
            d.norm_lifespan_months,
            d.required_qty,
            d.expiry_date,
            d.metrology_due_date,
            d.classification_code,
            d.depreciation_years,
            d.commissioning_date,
            req.user!.id
          );

        const productId = Number(info.lastInsertRowid);

        const upsertGlobal = db.prepare(
          `INSERT INTO product_global_option_values (product_id, option_id, value)
           VALUES (?, ?, ?)
           ON CONFLICT(product_id, option_id) DO UPDATE SET value = excluded.value`
        );
        for (const [optIdStr, val] of Object.entries(d.global_option_values)) {
          const optId = Number(optIdStr);
          if (Number.isInteger(optId) && optId > 0) {
            upsertGlobal.run(productId, optId, String(val));
          }
        }

        const insertCustom = db.prepare(
          `INSERT INTO product_custom_options (product_id, option_key, option_value, option_unit, sort_order)
           VALUES (?, ?, ?, ?, ?)`
        );
        d.custom_options.forEach((c, idx) => {
          insertCustom.run(productId, c.option_key, c.option_value, c.option_unit, idx);
        });

        const insertStock = db.prepare(
          `INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity, shelf_location)
           VALUES (?, ?, ?, ?, ?)`
        );
        const insertMove = db.prepare(
          `INSERT INTO stock_movements (movement_type, product_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, notes, user_id)
           VALUES ('IN', ?, ?, ?, 0, ?, ?, 'STOC-INIT', 'Stoc inițial la adăugarea produsului', ?)`
        );

        for (const s of d.initial_stocks) {
          insertStock.run(productId, s.warehouse_id, s.quantity, s.min_quantity, s.shelf_location);
          if (s.quantity > 0) {
            insertMove.run(productId, s.warehouse_id, s.quantity, s.quantity, d.unit_price, req.user!.id);
          }
        }

        syncSequenceFromBarcode(d.barcode, d.barcode_format);
        return productId;
      })();

      const row = db.prepare('SELECT * FROM products WHERE id = ?').get(createdId) as Record<
        string,
        unknown
      >;
      res.status(201).json({ product: enrichProduct(row) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('products.barcode')) {
        res.status(409).json({ error: `Există deja un produs cu codul de bare "${d.barcode}".` });
        return;
      }
      if (msg.includes('products.sku')) {
        res.status(409).json({ error: `Există deja un produs cu codul SKU "${skuVal}".` });
        return;
      }
      throw err;
    }
  }
);

// Update product
router.put(
  '/:id',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Produsul nu a fost găsit.' });
      return;
    }

    const parsed = productSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    const nextBarcode = d.barcode ?? String(existing.barcode);
    const nextFormat = d.barcode_format ?? String(existing.barcode_format);

    if (nextFormat === 'EAN13' && !isValidEan13(nextBarcode)) {
      res.status(400).json({
        error: 'Codul EAN-13 nu este valid (13 cifre + cifră de control corectă).',
      });
      return;
    }

    const nextSku =
      d.sku !== undefined ? (d.sku && d.sku.trim() !== '' ? d.sku.trim().toUpperCase() : null) : existing.sku;

    try {
      db.transaction(() => {
        db.prepare(
          `UPDATE products
           SET barcode = ?, barcode_format = ?, sku = ?, name = ?, description = ?, unit = ?,
               unit_price = ?, currency = ?, is_active = ?,
               nato_class = ?, accounting_category = ?, regime = ?, quality_status = ?,
               is_serialized = ?, norm_lifespan_months = ?, required_qty = ?,
               expiry_date = ?, metrology_due_date = ?,
               classification_code = ?, depreciation_years = ?, commissioning_date = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          nextBarcode,
          nextFormat,
          nextSku,
          d.name ?? existing.name,
          d.description ?? existing.description,
          d.unit ?? existing.unit,
          d.unit_price ?? existing.unit_price,
          d.currency ?? existing.currency,
          d.is_active !== undefined ? (d.is_active ? 1 : 0) : existing.is_active,
          d.nato_class ?? existing.nato_class ?? 'CLASA_II',
          d.accounting_category ?? existing.accounting_category ?? 'obiect_inventar',
          d.regime ?? existing.regime ?? 'serviciu',
          d.quality_status ?? existing.quality_status ?? 'nou',
          d.is_serialized !== undefined ? (d.is_serialized ? 1 : 0) : (existing.is_serialized ?? 0),
          d.norm_lifespan_months ?? existing.norm_lifespan_months ?? 0,
          d.required_qty ?? existing.required_qty ?? 0,
          d.expiry_date ?? existing.expiry_date ?? '',
          d.metrology_due_date ?? existing.metrology_due_date ?? '',
          d.classification_code ?? existing.classification_code ?? '',
          d.depreciation_years ?? existing.depreciation_years ?? 0,
          d.commissioning_date ?? existing.commissioning_date ?? '',
          id
        );

        if (d.global_option_values) {
          const upsertGlobal = db.prepare(
            `INSERT INTO product_global_option_values (product_id, option_id, value)
             VALUES (?, ?, ?)
             ON CONFLICT(product_id, option_id) DO UPDATE SET value = excluded.value`
          );
          for (const [optIdStr, val] of Object.entries(d.global_option_values)) {
            const optId = Number(optIdStr);
            if (Number.isInteger(optId) && optId > 0) {
              upsertGlobal.run(id, optId, String(val));
            }
          }
        }

        if (d.custom_options !== undefined) {
          db.prepare('DELETE FROM product_custom_options WHERE product_id = ?').run(id);
          const insertCustom = db.prepare(
            `INSERT INTO product_custom_options (product_id, option_key, option_value, option_unit, sort_order)
             VALUES (?, ?, ?, ?, ?)`
          );
          d.custom_options.forEach((c, idx) => {
            insertCustom.run(id, c.option_key, c.option_value, c.option_unit, idx);
          });
        }
        syncSequenceFromBarcode(nextBarcode, nextFormat as BarcodeFormat);
      })();

      const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<
        string,
        unknown
      >;
      res.json({ product: enrichProduct(updated) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('products.barcode')) {
        res.status(409).json({ error: `Codul de bare "${nextBarcode}" este deja alocat altui produs.` });
        return;
      }
      if (msg.includes('products.sku')) {
        res.status(409).json({ error: `Codul SKU "${nextSku}" este deja alocat altui produs.` });
        return;
      }
      throw err;
    }
  }
);

// Delete product
router.delete(
  '/:id',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Produsul nu a fost găsit.' });
      return;
    }
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    res.json({ ok: true, message: 'Produsul a fost șters definitiv.' });
  }
);

export default router;
