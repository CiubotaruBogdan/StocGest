import { Router, Request, Response } from 'express';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import { db, getAllSettings } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { generateUniqueBarcode } from '../utils/barcode';
import { createNotificationForUsers } from '../utils/mailAndNotify';

const router = Router();

function addWorkingDays(startDateStr: string, workDays: number): string {
  const base = startDateStr ? new Date(startDateStr) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  let added = 0;
  const d = new Date(base.getTime());
  while (added < workDays) {
    d.setDate(d.getDate() + 1);
    const day = d.getDay();
    if (day !== 0 && day !== 6) {
      added += 1;
    }
  }
  return d.toISOString().slice(0, 10);
}

function addCalendarDays(startDateStr: string, days: number): string {
  const base = startDateStr ? new Date(startDateStr) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(fromDateStr: string, toDate: Date = new Date()): number {
  const d = new Date(fromDateStr);
  if (Number.isNaN(d.getTime())) return 0;
  return Math.floor((d.getTime() - toDate.getTime()) / (1000 * 60 * 60 * 24));
}

// ============================================================================
// 1. CALENDAR AUTOMAT FI.-12 & ALERTE CONFORMITATE MApN
// ============================================================================
router.get('/alerts', authenticate, (_req: Request, res: Response) => {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  // A. Calendar inventarieri pe gestiuni (Fi.-12 Anexele 1 & 2)
  const warehouses = db
    .prepare(
      `SELECT w.id, w.code, w.name, w.manager_name, w.regime, w.inventory_frequency,
              w.inventory_frozen, w.last_inventory_date,
              (SELECT COUNT(*) FROM stock_levels sl WHERE sl.warehouse_id = w.id AND sl.quantity > 0) as active_products
       FROM warehouses w
       WHERE w.is_active = 1
       ORDER BY w.code ASC`
    )
    .all() as Array<{
    id: number;
    code: string;
    name: string;
    manager_name: string;
    regime: string;
    inventory_frequency: string;
    inventory_frozen: number;
    last_inventory_date: string;
    active_products: number;
  }>;

  const year = now.getFullYear();
  const month = now.getMonth();
  const calendar = warehouses.map((w) => {
    let nextDue = `${year}-12-15`;
    let periodLabel = 'Anual (15.09 - 15.12)';
    const freq = w.inventory_frequency || 'anual';

    if (freq === 'lunar') {
      const endOfMonth = new Date(year, month + 1, 0);
      nextDue = endOfMonth.toISOString().slice(0, 10);
      periodLabel = 'Lunar (ultima zi lucrătoare a lunii)';
    } else if (freq === 'trimestrial') {
      const qEndMonth = Math.floor(month / 3) * 3 + 3;
      const endOfQ = new Date(year, qEndMonth, 0);
      nextDue = endOfQ.toISOString().slice(0, 10);
      periodLabel = 'Trimestrial (ultima zi lucrătoare a trimestrului)';
    } else if (freq === 'semestrial') {
      const sEndMonth = month < 6 ? 6 : 12;
      const endOfS = new Date(year, sEndMonth, 0);
      nextDue = endOfS.toISOString().slice(0, 10);
      periodLabel = 'Semestrial (ultima zi lucrătoare a semestrului)';
    } else if (freq === 'bienal') {
      const lastYear = w.last_inventory_date ? Number(w.last_inventory_date.slice(0, 4)) : year - 2;
      const targetYear = lastYear + 2;
      nextDue = `${targetYear}-${w.regime === 'stoc' ? '08-30' : '12-15'}`;
      periodLabel = w.regime === 'stoc' ? 'La 2 ani (01.05 - 30.08, stoc)' : 'La 2 ani (15.09 - 15.12)';
    }

    const daysLeft = daysBetween(nextDue, now);
    const ozuNoticeDate = addCalendarDays(nextDue, -15);
    let status: 'overdue' | 'ozu_required' | 'upcoming' | 'ok' = 'ok';
    if (daysLeft < 0) status = 'overdue';
    else if (daysLeft <= 15) status = 'ozu_required';
    else if (daysLeft <= 45) status = 'upcoming';

    return {
      ...w,
      inventory_frozen: Boolean(w.inventory_frozen),
      period_label: periodLabel,
      next_due_date: nextDue,
      ozu_recommended_by: ozuNoticeDate,
      days_left: daysLeft,
      status,
    };
  });

  // B. Expirări valabilitate (< 60 zile sau expirate) - M.25/2012 art. 41 alin. 2
  const expiringProducts = db
    .prepare(
      `SELECT p.id, p.barcode, p.name, p.nato_class, p.expiry_date,
              COALESCE((SELECT SUM(sl.quantity) FROM stock_levels sl WHERE sl.product_id = p.id), 0) as total_qty
       FROM products p
       WHERE p.is_active = 1 AND p.expiry_date != '' AND date(p.expiry_date) <= date('now', '+60 days')
       ORDER BY p.expiry_date ASC`
    )
    .all() as Array<Record<string, unknown>>;

  // C. Verificări metrologice scadente (< 45 zile sau expirate) - Fi.-12 Anexa 3 pct. 4
  const metrologyProducts = db
    .prepare(
      `SELECT 'product' as source, p.id, p.barcode as code, p.name, p.metrology_due_date
       FROM products p
       WHERE p.is_active = 1 AND p.metrology_due_date != '' AND date(p.metrology_due_date) <= date('now', '+45 days')
       UNION ALL
       SELECT 'serial' as source, su.id, su.serial_number as code, p.name || ' (S/N ' || su.serial_number || ')' as name, su.metrology_due_date
       FROM product_serial_units su
       JOIN products p ON p.id = su.product_id
       WHERE su.metrology_due_date != '' AND su.quality_status != 'casat'
         AND date(su.metrology_due_date) <= date('now', '+45 days')
       ORDER BY metrology_due_date ASC`
    )
    .all();

  // D. Bunuri fără mișcare > 180 zile (M.25/2012 art. 41 alin. 1)
  const slowMoving = db
    .prepare(
      `SELECT p.id, p.barcode, p.name, p.nato_class,
              COALESCE(SUM(sl.quantity), 0) as total_qty,
              COALESCE(MAX(sm.created_at), p.created_at) as last_movement_at
       FROM products p
       JOIN stock_levels sl ON sl.product_id = p.id AND sl.quantity > 0
       LEFT JOIN stock_movements sm ON sm.product_id = p.id
       WHERE p.is_active = 1
       GROUP BY p.id
       HAVING date(COALESCE(MAX(sm.created_at), p.created_at)) <= date('now', '-180 days')
       ORDER BY last_movement_at ASC
       LIMIT 30`
    )
    .all();

  // E. Durate de folosință depășite (Ordin M.87/2009) la bunurile predate pe persoană
  const lifespanAlerts = db
    .prepare(
      `SELECT pa.id as assignment_id, per.full_name as person_name, p.name as product_name,
              p.norm_lifespan_months, pa.assigned_at, pa.inventory_number,
              date(pa.assigned_at, '+' || p.norm_lifespan_months || ' months') as norm_end_date
       FROM person_assignments pa
       JOIN products p ON p.id = pa.product_id
       JOIN persons per ON per.id = pa.person_id
       WHERE pa.status = 'active' AND p.norm_lifespan_months > 0
         AND date(pa.assigned_at, '+' || p.norm_lifespan_months || ' months') <= date('now', '+60 days')
       ORDER BY norm_end_date ASC`
    )
    .all();

  // F. Termene predare-primire (30 zile) / suplinire (60 zile) - M.25/2012
  const activeHandovers = db
    .prepare(
      `SELECT h.*, w.code as warehouse_code, w.name as warehouse_name
       FROM warehouse_handovers h
       JOIN warehouses w ON w.id = h.warehouse_id
       WHERE h.status != 'aprobat'
       ORDER BY h.deadline_date ASC`
    )
    .all()
    .map((h: any) => ({
      ...h,
      days_left: daysBetween(h.deadline_date, now),
    }));

  // G. Termene casare / declasare (15 zile propunere / 20 zile executare) - M.207/2021
  const pendingDisposals = db
    .prepare(
      `SELECT d.*, p.name as product_name, p.barcode as product_barcode, w.code as warehouse_code
       FROM disposal_proposals d
       JOIN products p ON p.id = d.product_id
       LEFT JOIN warehouses w ON w.id = d.warehouse_id
       WHERE d.status NOT IN ('casat', 'respins')
       ORDER BY d.created_at DESC`
    )
    .all()
    .map((d: any) => {
      const refDeadline = d.status === 'aprobat' ? d.scrapping_deadline : d.proposal_deadline;
      return {
        ...d,
        active_deadline: refDeadline,
        days_left: refDeadline ? daysBetween(refDeadline, now) : null,
      };
    });

  // H. Statistici de rezumat
  const totalSerials = (db.prepare("SELECT COUNT(*) as c FROM product_serial_units WHERE quality_status != 'casat'").get() as { c: number }).c;
  const openInventories = (db.prepare("SELECT COUNT(*) as c FROM official_inventories WHERE status != 'aprobata'").get() as { c: number }).c;
  const openDamages = (db.prepare("SELECT COUNT(*) as c FROM damage_cases WHERE status != 'solutionat'").get() as { c: number }).c;
  const guaranteesCount = (db.prepare("SELECT COUNT(*) as c FROM manager_guarantees WHERE status IN ('in_constituire', 'constituita')").get() as { c: number }).c;

  res.json({
    today: todayStr,
    summary: {
      total_serials: totalSerials,
      open_inventories: openInventories,
      active_handovers: activeHandovers.length,
      pending_disposals: pendingDisposals.length,
      open_damages: openDamages,
      active_guarantees: guaranteesCount,
      expiring_count: expiringProducts.length,
      metrology_count: metrologyProducts.length,
      slow_moving_count: slowMoving.length,
      lifespan_count: lifespanAlerts.length,
    },
    calendar,
    expiring_products: expiringProducts,
    metrology_alerts: metrologyProducts,
    slow_moving: slowMoving,
    lifespan_alerts: lifespanAlerts,
    active_handovers: activeHandovers,
    pending_disposals: pendingDisposals,
  });
});

// ============================================================================
// 2. EVIDENȚĂ NOMINALĂ PE SERII INDIVIDUALE (Fi.-12 art. 59)
// ============================================================================
const serialSchema = z.object({
  product_id: z.number().int().positive(),
  serial_number: z.string().trim().min(1, 'Seria individuală este obligatorie.').max(100),
  inventory_number: z.string().trim().max(80).optional().default(''),
  unit_barcode: z.string().trim().max(80).optional().default(''),
  auto_barcode: z.boolean().optional().default(false),
  warehouse_id: z.number().int().positive().nullable().optional(),
  person_id: z.number().int().positive().nullable().optional(),
  quality_status: z
    .enum(['nou', 'in_folosinta', 'necesita_reparatii', 'propus_declasare', 'casat', 'custodie'])
    .optional()
    .default('nou'),
  regime: z.enum(['serviciu', 'stoc']).optional().default('serviciu'),
  put_in_use_date: z.string().trim().max(20).optional().default(''),
  metrology_due_date: z.string().trim().max(20).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
});

router.get('/serials', authenticate, (req: Request, res: Response) => {
  const productId = req.query.product_id ? Number(req.query.product_id) : null;
  const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : null;
  const status = typeof req.query.quality_status === 'string' ? req.query.quality_status : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const where: string[] = [];
  const params: unknown[] = [];
  if (productId) {
    where.push('su.product_id = ?');
    params.push(productId);
  }
  if (warehouseId) {
    where.push('su.warehouse_id = ?');
    params.push(warehouseId);
  }
  if (status) {
    where.push('su.quality_status = ?');
    params.push(status);
  }
  if (search) {
    where.push('(LOWER(su.serial_number) LIKE ? OR LOWER(su.inventory_number) LIKE ? OR LOWER(COALESCE(su.unit_barcode, "")) LIKE ? OR LOWER(p.name) LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }

  const sql = `
    SELECT su.*, p.name as product_name, p.barcode as product_barcode, p.nato_class, p.accounting_category,
           p.unit_price, w.code as warehouse_code, w.name as warehouse_name,
           per.full_name as person_name, per.department as person_department
    FROM product_serial_units su
    JOIN products p ON p.id = su.product_id
    LEFT JOIN warehouses w ON w.id = su.warehouse_id
    LEFT JOIN persons per ON per.id = su.person_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY su.id DESC
    LIMIT 500
  `;
  const serials = db.prepare(sql).all(...params);
  res.json({ serials });
});

router.post(
  '/serials',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = serialSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    const prod = db.prepare('SELECT id, barcode_format FROM products WHERE id = ?').get(d.product_id) as
      | { id: number; barcode_format: string }
      | undefined;
    if (!prod) {
      res.status(404).json({ error: 'Produsul nu există.' });
      return;
    }

    let unitBarcode: string | null = d.unit_barcode ? d.unit_barcode.trim() : null;
    if (!unitBarcode && d.auto_barcode) {
      const gen = generateUniqueBarcode('CODE128', 'SER');
      unitBarcode = gen.barcode;
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO product_serial_units
           (product_id, serial_number, inventory_number, unit_barcode, warehouse_id, person_id,
            quality_status, regime, put_in_use_date, metrology_due_date, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.product_id,
          d.serial_number,
          d.inventory_number,
          unitBarcode,
          d.warehouse_id ?? null,
          d.person_id ?? null,
          d.quality_status,
          d.regime,
          d.put_in_use_date,
          d.metrology_due_date,
          d.notes
        );

      db.prepare('UPDATE products SET is_serialized = 1 WHERE id = ?').run(d.product_id);
      const created = db.prepare('SELECT * FROM product_serial_units WHERE id = ?').get(info.lastInsertRowid);
      res.status(201).json({ serial: created });
    } catch (err: any) {
      if (String(err?.message || '').includes('UNIQUE')) {
        res.status(409).json({ error: 'Seria sau codul de bare individual există deja în baza de date.' });
        return;
      }
      throw err;
    }
  }
);

router.put(
  '/serials/:id',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM product_serial_units WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Exemplarul serializat nu există.' });
      return;
    }
    const parsed = serialSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    try {
      db.prepare(
        `UPDATE product_serial_units
         SET serial_number = ?, inventory_number = ?, unit_barcode = ?, warehouse_id = ?, person_id = ?,
             quality_status = ?, regime = ?, put_in_use_date = ?, metrology_due_date = ?, notes = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        d.serial_number ?? existing.serial_number,
        d.inventory_number ?? existing.inventory_number,
        d.unit_barcode !== undefined ? (d.unit_barcode || null) : existing.unit_barcode,
        d.warehouse_id !== undefined ? d.warehouse_id : existing.warehouse_id,
        d.person_id !== undefined ? d.person_id : existing.person_id,
        d.quality_status ?? existing.quality_status,
        d.regime ?? existing.regime,
        d.put_in_use_date ?? existing.put_in_use_date,
        d.metrology_due_date ?? existing.metrology_due_date,
        d.notes ?? existing.notes,
        id
      );
      const updated = db.prepare('SELECT * FROM product_serial_units WHERE id = ?').get(id);
      res.json({ serial: updated });
    } catch (err: any) {
      if (String(err?.message || '').includes('UNIQUE')) {
        res.status(409).json({ error: 'Seria sau codul de bare individual este deja utilizat.' });
        return;
      }
      throw err;
    }
  }
);

router.delete(
  '/serials/:id',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM product_serial_units WHERE id = ?').run(id);
    res.json({ ok: true });
  }
);

// ============================================================================
// 3. INVENTARIERI OFICIALE FI.-12 (ORDIN M.150/2012, PUBLICAT M.OF. 769/2025)
// ============================================================================
const createInventorySchema = z.object({
  ozu_number: z.string().trim().min(1, 'Numărul OZU este obligatoriu.').max(60),
  ozu_date: z.string().trim().min(8, 'Data OZU este obligatorie.').max(20),
  title: z.string().trim().min(3, 'Denumirea sesiunii de inventariere este obligatorie.').max(200),
  inventory_type: z.enum(['anuala', 'predare_primire', 'inopinata', 'reorganizare']).default('anuala'),
  warehouse_id: z.number().int().positive().nullable().optional(),
  period_start: z.string().trim().min(8).max(20),
  period_end: z.string().trim().min(8).max(20),
  freeze_movements: z.boolean().optional().default(true),
  members: z
    .array(
      z.object({
        user_id: z.number().int().positive().nullable().optional(),
        full_name: z.string().trim().min(2),
        rank_title: z.string().trim().optional().default(''),
        member_role: z.enum(['presedinte', 'membru', 'specialist_tehnic']).default('membru'),
      })
    )
    .optional()
    .default([]),
});

function enrichInventory(inv: any) {
  const members = db
    .prepare(
      `SELECT m.*, u.username, u.role as user_role
       FROM official_inventory_members m
       LEFT JOIN users u ON u.id = m.user_id
       WHERE m.inventory_id = ?
       ORDER BY CASE m.member_role WHEN 'presedinte' THEN 0 WHEN 'membru' THEN 1 ELSE 2 END, m.id ASC`
    )
    .all(inv.id);

  let declaration: Record<string, unknown> = {};
  try {
    declaration = JSON.parse(inv.manager_declaration_json || '{}');
  } catch {
    declaration = {};
  }

  // Auto-detect last IN and OUT document for this warehouse (or whole unit)
  const whCondIn = inv.warehouse_id ? 'AND to_warehouse_id = ?' : '';
  const whCondOut = inv.warehouse_id ? 'AND from_warehouse_id = ?' : '';
  const lastIn = db
    .prepare(
      `SELECT document_no, created_at, movement_type FROM stock_movements
       WHERE movement_type IN ('IN', 'TRANSFER') ${whCondIn}
       ORDER BY id DESC LIMIT 1`
    )
    .get(...(inv.warehouse_id ? [inv.warehouse_id] : [])) as { document_no: string; created_at: string } | undefined;

  const lastOut = db
    .prepare(
      `SELECT document_no, created_at, movement_type FROM stock_movements
       WHERE movement_type IN ('OUT', 'TRANSFER') ${whCondOut}
       ORDER BY id DESC LIMIT 1`
    )
    .get(...(inv.warehouse_id ? [inv.warehouse_id] : [])) as { document_no: string; created_at: string } | undefined;

  return {
    ...inv,
    freeze_movements: Boolean(inv.freeze_movements),
    members,
    manager_declaration: declaration,
    last_in_doc: lastIn || null,
    last_out_doc: lastOut || null,
  };
}

router.get('/inventories', authenticate, (_req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT oi.*, w.code as warehouse_code, w.name as warehouse_name, w.manager_name as warehouse_manager
       FROM official_inventories oi
       LEFT JOIN warehouses w ON w.id = oi.warehouse_id
       ORDER BY oi.id DESC`
    )
    .all();
  res.json({ inventories: rows.map(enrichInventory) });
});

router.post(
  '/inventories',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const parsed = createInventorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;

    // Fi.-12 art. 13: Validare incompatibilități comisie (gestionarul gestiunii nu poate fi membru în comisie!)
    if (d.warehouse_id && d.members.length > 0) {
      const wh = db
        .prepare('SELECT id, name, manager_name, manager_user_id FROM warehouses WHERE id = ?')
        .get(d.warehouse_id) as { id: number; name: string; manager_name: string; manager_user_id: number | null } | undefined;
      if (wh) {
        for (const m of d.members) {
          const sameUserId = m.user_id && wh.manager_user_id && m.user_id === wh.manager_user_id;
          const sameName =
            wh.manager_name &&
            m.full_name.trim().toLowerCase() === wh.manager_name.trim().toLowerCase();
          if (sameUserId || sameName) {
            res.status(400).json({
              error: `Incompatibilitate Fi.-12 art. 13: gestionarul gestiunii "${wh.name}" (${m.full_name}) nu poate face parte din comisia de inventariere.`,
            });
            return;
          }
        }
      }
    }

    // Fi.-12 art. 13 & M.25/2012: Contabilii și Comandantul unității nu pot face parte din comisia de inventariere
    if (d.members.length > 0) {
      for (const m of d.members) {
        const matchedUser = m.user_id
          ? (db.prepare('SELECT id, full_name, role FROM users WHERE id = ?').get(m.user_id) as { id: number; full_name: string; role: string } | undefined)
          : (db.prepare('SELECT id, full_name, role FROM users WHERE LOWER(full_name) = LOWER(?)').get(m.full_name.trim()) as { id: number; full_name: string; role: string } | undefined);
        if (matchedUser && (matchedUser.role === 'contabil' || matchedUser.role === 'comandant')) {
          const roleTxt = matchedUser.role === 'contabil' ? 'Contabil / Financiar' : 'Comandant';
          res.status(400).json({
            error: `Incompatibilitate Fi.-12 art. 13: ${matchedUser.full_name} are rolul ${roleTxt} și nu poate face parte din comisia de inventariere.`,
          });
          return;
        }
      }
    }

    const createdId = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO official_inventories
           (ozu_number, ozu_date, title, inventory_type, warehouse_id, period_start, period_end, freeze_movements, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.ozu_number,
          d.ozu_date,
          d.title,
          d.inventory_type,
          d.warehouse_id ?? null,
          d.period_start,
          d.period_end,
          d.freeze_movements ? 1 : 0,
          req.user!.id
        );
      const invId = info.lastInsertRowid as number;

      const insMember = db.prepare(
        `INSERT INTO official_inventory_members (inventory_id, user_id, full_name, rank_title, member_role)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const m of d.members) {
        insMember.run(invId, m.user_id ?? null, m.full_name, m.rank_title, m.member_role);
      }

      if (d.freeze_movements && d.warehouse_id) {
        db.prepare('UPDATE warehouses SET inventory_frozen = 1 WHERE id = ?').run(d.warehouse_id);
      }
      return invId;
    })();

    const row = db
      .prepare(
        `SELECT oi.*, w.code as warehouse_code, w.name as warehouse_name, w.manager_name as warehouse_manager
         FROM official_inventories oi
         LEFT JOIN warehouses w ON w.id = oi.warehouse_id
         WHERE oi.id = ?`
      )
      .get(createdId);
    res.status(201).json({ inventory: enrichInventory(row) });
  }
);

// Declarație prealabilă gestionar (Fi.-12 Anexa 3 pct. 1)
router.post(
  '/inventories/:id/declaration',
  authenticate,
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const inv = db.prepare('SELECT * FROM official_inventories WHERE id = ?').get(id) as any;
    if (!inv) {
      res.status(404).json({ error: 'Sesiunea de inventariere nu există.' });
      return;
    }

    const declaration = {
      manager_name: String(req.body?.manager_name || ''),
      other_storage_places: String(req.body?.other_storage_places || 'Nu dețin valori în alte locuri de depozitare.'),
      third_party_goods: String(req.body?.third_party_goods || 'Nu dețin bunuri aparținând terților.'),
      known_discrepancies: String(req.body?.known_discrepancies || 'Nu am cunoștință de plusuri sau lipsuri în gestiune.'),
      undocumented_ops: String(req.body?.undocumented_ops || 'Nu am primit și nu am eliberat bunuri fără documente legale.'),
      unreceived_or_undispatched: String(req.body?.unreceived_or_undispatched || 'Nu am bunuri nerecepționate sau neexpediate.'),
      cash_or_valuables: String(req.body?.cash_or_valuables || 'Nu dețin numerar sau alte valori rezultate din valorificare.'),
      unregistered_docs: String(req.body?.unregistered_docs || 'Toate documentele justificative au fost înregistrate la zi.'),
      last_in_doc: String(req.body?.last_in_doc || ''),
      last_out_doc: String(req.body?.last_out_doc || ''),
      signed_date: String(req.body?.signed_date || new Date().toISOString().slice(0, 10)),
    };

    const nextStatus = inv.status === 'planificata' ? 'declaratie_luata' : inv.status;
    db.prepare(
      `UPDATE official_inventories
       SET manager_declaration_json = ?, manager_declaration_at = datetime('now'), status = ?
       WHERE id = ?`
    ).run(JSON.stringify(declaration), nextStatus, id);

    const updated = db
      .prepare(
        `SELECT oi.*, w.code as warehouse_code, w.name as warehouse_name, w.manager_name as warehouse_manager
         FROM official_inventories oi LEFT JOIN warehouses w ON w.id = oi.warehouse_id WHERE oi.id = ?`
      )
      .get(id);
    res.json({ inventory: enrichInventory(updated) });
  }
);

// Actualizare status inventariere oficială (pornire / finalizare / aprobare comandant + dezghețare gestiune)
router.put(
  '/inventories/:id/status',
  authenticate,
  requireRole('administrator', 'comandant', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const inv = db.prepare('SELECT * FROM official_inventories WHERE id = ?').get(id) as any;
    if (!inv) {
      res.status(404).json({ error: 'Sesiunea de inventariere nu există.' });
      return;
    }

    const status = String(req.body?.status || inv.status);
    const valid = ['planificata', 'declaratie_luata', 'in_desfasurare', 'finalizata', 'aprobata'];
    if (!valid.includes(status)) {
      res.status(400).json({ error: 'Status invalid.' });
      return;
    }

    const pvNumber = req.body?.pv_number !== undefined ? String(req.body.pv_number) : inv.pv_number;
    const findingsSummary =
      req.body?.findings_summary !== undefined ? String(req.body.findings_summary) : inv.findings_summary;
    const approvedByName =
      req.body?.approved_by_name !== undefined ? String(req.body.approved_by_name) : inv.approved_by_name;
    const freezeMovements =
      req.body?.freeze_movements !== undefined ? (req.body.freeze_movements ? 1 : 0) : inv.freeze_movements;

    const nowDate = new Date().toISOString().slice(0, 10);
    const approvedAt = status === 'aprobata' ? (inv.approved_at || nowDate) : inv.approved_at;
    const accountingDeadline = status === 'aprobata' ? addWorkingDays(nowDate, 3) : inv.accounting_deadline;

    db.transaction(() => {
      db.prepare(
        `UPDATE official_inventories
         SET status = ?, pv_number = ?, findings_summary = ?, approved_by_name = ?,
             approved_at = ?, accounting_deadline = ?, freeze_movements = ?
         WHERE id = ?`
      ).run(status, pvNumber, findingsSummary, approvedByName, approvedAt, accountingDeadline, freezeMovements, id);

      if (inv.warehouse_id) {
        if (status === 'aprobata' || status === 'finalizata' || !freezeMovements) {
          db.prepare('UPDATE warehouses SET inventory_frozen = 0 WHERE id = ?').run(inv.warehouse_id);
        } else if (freezeMovements) {
          db.prepare('UPDATE warehouses SET inventory_frozen = 1 WHERE id = ?').run(inv.warehouse_id);
        }
        if (status === 'aprobata') {
          db.prepare('UPDATE warehouses SET last_inventory_date = ? WHERE id = ?').run(nowDate, inv.warehouse_id);
        }
      }
    })();

    const updated = db
      .prepare(
        `SELECT oi.*, w.code as warehouse_code, w.name as warehouse_name, w.manager_name as warehouse_manager
         FROM official_inventories oi LEFT JOIN warehouses w ON w.id = oi.warehouse_id WHERE oi.id = ?`
      )
      .get(id);
    res.json({ inventory: enrichInventory(updated) });
  }
);

// Dosar complet al inventarierii Fi.-12 (consolidare într-un singur pachet oficial printabil)
router.get('/inventories/:id/dossier', authenticate, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const invRow = db
    .prepare(
      `SELECT oi.*, w.code as warehouse_code, w.name as warehouse_name, w.manager_name as warehouse_manager
       FROM official_inventories oi
       LEFT JOIN warehouses w ON w.id = oi.warehouse_id
       WHERE oi.id = ?`
    )
    .get(id) as any;
  if (!invRow) {
    res.status(404).json({ error: 'Sesiunea de inventariere nu există.' });
    return;
  }
  const inventory = enrichInventory(invRow);
  const whFilter = invRow.warehouse_id ? 'AND sl.warehouse_id = ?' : '';
  const whParams = invRow.warehouse_id ? [invRow.warehouse_id] : [];

  const depotGoods = db
    .prepare(
      `SELECT p.barcode, p.name, p.unit, p.unit_price, p.nato_class, p.regime, p.quality_status,
              sl.quantity, sl.shelf_location, w.code as warehouse_code, w.name as warehouse_name
       FROM stock_levels sl
       JOIN products p ON p.id = sl.product_id
       JOIN warehouses w ON w.id = sl.warehouse_id
       WHERE sl.quantity > 0 ${whFilter}
       ORDER BY p.nato_class, p.name`
    )
    .all(...whParams);

  const inUseGoods = db
    .prepare(
      `SELECT pa.inventory_number, pa.quantity, pa.condition_status, pa.assigned_at,
              p.barcode, p.name as product_name, p.unit, p.unit_price,
              per.full_name as person_name, per.department, per.mission_status, per.mission_details,
              w.code as warehouse_code
       FROM person_assignments pa
       JOIN products p ON p.id = pa.product_id
       JOIN persons per ON per.id = pa.person_id
       JOIN warehouses w ON w.id = pa.warehouse_id
       WHERE pa.status = 'active' ${invRow.warehouse_id ? 'AND pa.warehouse_id = ?' : ''}
       ORDER BY per.full_name, p.name`
    )
    .all(...whParams);

  const cardBars = db
    .prepare(
      `SELECT b.*, p.name as product_name, p.barcode as product_barcode, w.code as warehouse_code
       FROM warehouse_card_bars b
       JOIN products p ON p.id = b.product_id
       JOIN warehouses w ON w.id = b.warehouse_id
       WHERE b.inventory_id = ? ${invRow.warehouse_id ? 'OR b.warehouse_id = ?' : ''}
       ORDER BY b.created_at DESC LIMIT 100`
    )
    .all(...(invRow.warehouse_id ? [id, invRow.warehouse_id] : [id]));

  const damages = db
    .prepare(
      `SELECT dc.*, p.name as product_name, w.code as warehouse_code
       FROM damage_cases dc
       LEFT JOIN products p ON p.id = dc.product_id
       LEFT JOIN warehouses w ON w.id = dc.warehouse_id
       WHERE dc.inventory_id = ? ${invRow.warehouse_id ? 'OR dc.warehouse_id = ?' : ''}
       ORDER BY dc.id DESC`
    )
    .all(...(invRow.warehouse_id ? [id, invRow.warehouse_id] : [id]));

  const disposals = db
    .prepare(
      `SELECT dp.*, p.name as product_name, w.code as warehouse_code
       FROM disposal_proposals dp
       JOIN products p ON p.id = dp.product_id
       LEFT JOIN warehouses w ON w.id = dp.warehouse_id
      WHERE dp.inventory_id = ? ${invRow.warehouse_id ? 'OR dp.warehouse_id = ?' : ''}
      ORDER BY dp.id DESC`
    )
    .all(...(invRow.warehouse_id ? [id, invRow.warehouse_id] : [id]));

  const duringInvMovements = db
    .prepare(
      `SELECT sm.created_at, sm.movement_type, sm.document_no, sm.quantity, p.name as product_name
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       WHERE sm.during_inventory = 1
         ${invRow.warehouse_id ? 'AND (sm.from_warehouse_id = ? OR sm.to_warehouse_id = ?)' : ''}
       ORDER BY sm.created_at DESC LIMIT 100`
    )
    .all(...(invRow.warehouse_id ? [invRow.warehouse_id, invRow.warehouse_id] : []));

  const allSettings = getAllSettings();
  const totalUnits = (depotGoods as any[]).reduce((acc, g) => acc + Number(g.quantity || 0), 0);
  const totalValue = (depotGoods as any[]).reduce(
    (acc, g) => acc + Number(g.quantity || 0) * Number(g.unit_price || 0),
    0
  );

  res.json({
    generated_at: new Date().toISOString(),
    templates: {
      echelon: allSettings.doc_header_echelon || 'MINISTERUL APĂRĂRII NAȚIONALE',
      institution_name: allSettings.institution_name || 'Unitatea Militară',
      commander_title: allSettings.doc_commander_title || 'COMANDANTUL UNITĂȚII',
      commander_name: allSettings.doc_commander_name || allSettings.institution_director || '',
      logistics_chief: allSettings.doc_logistics_chief || '',
      chief_accountant: allSettings.doc_chief_accountant || '',
      footer_note: allSettings.doc_footer_note || '',
    },
    inventory,
    settings: allSettings,
    depot_goods: depotGoods,
    stock_snapshot: depotGoods,
    in_use_goods: inUseGoods,
    mission_goods: (inUseGoods as any[]).filter((x) => x.mission_status && x.mission_status !== 'prezent'),
    during_inventory_movements: duringInvMovements,
    card_bars: cardBars,
    damages,
    disposals,
    totals: {
      total_positions: depotGoods.length,
      total_units: totalUnits,
      total_value: totalValue,
    },
  });
});

// Liste separate de inventariere generate automat conform Fi.-12 (art. 31, 32, 38, 40, 59)
router.get('/inventories/:id/separate-lists', authenticate, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const inv = db
    .prepare(
      `SELECT oi.*, w.code as warehouse_code, w.name as warehouse_name, w.manager_name as warehouse_manager
       FROM official_inventories oi LEFT JOIN warehouses w ON w.id = oi.warehouse_id WHERE oi.id = ?`
    )
    .get(id) as any;
  if (!inv) {
    res.status(404).json({ error: 'Sesiunea de inventariere nu există.' });
    return;
  }

  const whFilterSl = inv.warehouse_id ? 'AND sl.warehouse_id = ?' : '';
  const whFilterPa = inv.warehouse_id ? 'AND pa.warehouse_id = ?' : '';
  const whFilterSu = inv.warehouse_id ? 'AND su.warehouse_id = ?' : '';
  const pArr = inv.warehouse_id ? [inv.warehouse_id] : [];

  // 1. Bunuri în magazie / depozit (bune)
  const depotGoods = db
    .prepare(
      `SELECT p.id, p.barcode, p.name, p.unit, p.unit_price, p.nato_class, p.accounting_category, p.regime, p.quality_status,
              w.code as warehouse_code, w.name as warehouse_name, sl.quantity, sl.shelf_location
       FROM stock_levels sl
       JOIN products p ON p.id = sl.product_id
       JOIN warehouses w ON w.id = sl.warehouse_id
       WHERE sl.quantity > 0 AND p.quality_status NOT IN ('necesita_reparatii', 'propus_declasare', 'casat', 'custodie')
       ${whFilterSl}
       ORDER BY w.code, p.name`
    )
    .all(...pArr);

  // 2. Bunuri în folosință individuală (persoane prezente) - Fi.-12 art. 31 alin. 2
  const personalUse = db
    .prepare(
      `SELECT pa.id, per.full_name as person_name, per.employee_code, per.department, per.mission_status,
              p.barcode, p.name as product_name, p.unit, p.unit_price, pa.quantity, pa.inventory_number, pa.condition_status,
              w.code as warehouse_code
       FROM person_assignments pa
       JOIN persons per ON per.id = pa.person_id
       JOIN products p ON p.id = pa.product_id
       JOIN warehouses w ON w.id = pa.warehouse_id
       WHERE pa.status = 'active' AND COALESCE(per.mission_status, 'prezent') = 'prezent'
       ${whFilterPa}
       ORDER BY per.full_name, p.name`
    )
    .all(...pArr);

  // 3. Personal plecat în misiuni > 60 zile sau detașat - Fi.-12 art. 32
  const missionPersonnel = db
    .prepare(
      `SELECT pa.id, per.full_name as person_name, per.employee_code, per.department, per.mission_status, per.mission_details,
              p.barcode, p.name as product_name, p.unit, pa.quantity, pa.inventory_number, pa.document_no,
              w.code as warehouse_code
       FROM person_assignments pa
       JOIN persons per ON per.id = pa.person_id
       JOIN products p ON p.id = pa.product_id
       JOIN warehouses w ON w.id = pa.warehouse_id
       WHERE pa.status = 'active' AND COALESCE(per.mission_status, 'prezent') != 'prezent'
       ${whFilterPa}
       ORDER BY per.full_name, p.name`
    )
    .all(...pArr);

  // 4. Bunuri depreciate, cu nevoi de reparații sau propuse declasare/casare - Fi.-12 art. 40
  const degradedGoods = db
    .prepare(
      `SELECT p.id, p.barcode, p.name, p.unit, p.unit_price, p.quality_status,
              w.code as warehouse_code, sl.quantity
       FROM stock_levels sl
       JOIN products p ON p.id = sl.product_id
       JOIN warehouses w ON w.id = sl.warehouse_id
       WHERE sl.quantity > 0 AND p.quality_status IN ('necesita_reparatii', 'propus_declasare')
       ${whFilterSl}
       ORDER BY p.quality_status, p.name`
    )
    .all(...pArr);

  // 5. Bunuri în custodie - Fi.-12 art. 33
  const custodyGoods = db
    .prepare(
      `SELECT p.id, p.barcode, p.name, p.unit, p.unit_price, w.code as warehouse_code, sl.quantity
       FROM stock_levels sl
       JOIN products p ON p.id = sl.product_id
       JOIN warehouses w ON w.id = sl.warehouse_id
       WHERE sl.quantity > 0 AND p.quality_status = 'custodie'
       ${whFilterSl}
       ORDER BY p.name`
    )
    .all(...pArr);

  // 6. Bunuri pe serii individuale (bucată cu bucată) - Fi.-12 art. 59
  const serializedUnits = db
    .prepare(
      `SELECT su.id, su.serial_number, su.inventory_number, su.unit_barcode, su.quality_status, su.regime,
              p.name as product_name, p.barcode as product_barcode, p.nato_class,
              w.code as warehouse_code, per.full_name as person_name
       FROM product_serial_units su
       JOIN products p ON p.id = su.product_id
       LEFT JOIN warehouses w ON w.id = su.warehouse_id
       LEFT JOIN persons per ON per.id = su.person_id
       WHERE su.quality_status != 'casat'
       ${whFilterSu}
       ORDER BY p.name, su.serial_number`
    )
    .all(...pArr);

  // 7. Mișcări efectuate în timpul inventarierii - Fi.-12 art. 23 alin. 2
  const duringMovements = db
    .prepare(
      `SELECT sm.id, sm.movement_type, sm.quantity, sm.document_no, sm.notes, sm.created_at,
              p.name as product_name, p.barcode as product_barcode
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       WHERE sm.during_inventory = 1
         AND date(sm.created_at) >= date(?)
         AND date(sm.created_at) <= date(?)
       ORDER BY sm.id DESC`
    )
    .all(inv.period_start, inv.period_end);

  res.json({
    inventory: enrichInventory(inv),
    settings: getAllSettings(),
    lists: {
      depot_goods: depotGoods,
      personal_use: personalUse,
      mission_personnel: missionPersonnel,
      degraded_goods: degradedGoods,
      custody_goods: custodyGoods,
      serialized_units: serializedUnits,
      during_inventory_movements: duringMovements,
    },
  });
});

// ============================================================================
// 4. PREDARE-PRIMIRE GESTIUNI & REGISTRU GARANȚII (ORDIN M.25/2012)
// ============================================================================
const handoverSchema = z.object({
  warehouse_id: z.number().int().positive(),
  ozu_number: z.string().trim().min(1, 'Numărul OZU este obligatoriu.').max(60),
  ozu_date: z.string().trim().min(8).max(20),
  order_ref: z.string().trim().max(100).optional().default(''),
  handover_type: z.enum(['predare_primire', 'suplinire_temporara']).default('predare_primire'),
  from_manager_name: z.string().trim().min(2, 'Numele predătorului este obligatoriu.').max(120),
  from_user_id: z.number().int().positive().nullable().optional(),
  to_manager_name: z.string().trim().min(2, 'Numele primitorului/delegatului este obligatoriu.').max(120),
  to_user_id: z.number().int().positive().nullable().optional(),
  delegate_name: z.string().trim().max(120).optional().default(''),
  start_date: z.string().trim().min(8).max(20),
  inventory_id: z.number().int().positive().nullable().optional(),
  seals_applied: z.boolean().optional().default(true),
  discrepancies_notes: z.string().trim().max(1000).optional().default(''),
});

router.get('/handovers', authenticate, (_req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT h.*, w.code as warehouse_code, w.name as warehouse_name,
              oi.ozu_number as inventory_ozu, oi.status as inventory_status
       FROM warehouse_handovers h
       JOIN warehouses w ON w.id = h.warehouse_id
       LEFT JOIN official_inventories oi ON oi.id = h.inventory_id
       ORDER BY h.id DESC`
    )
    .all()
    .map((h: any) => ({
      ...h,
      seals_applied: Boolean(h.seals_applied),
      days_left: daysBetween(h.deadline_date, new Date()),
      days_elapsed: Math.max(0, -daysBetween(h.start_date, new Date())),
      exceeded_60_days:
        h.handover_type === 'suplinire_temporara' &&
        h.status !== 'aprobat' &&
        daysBetween(h.deadline_date, new Date()) < 0,
    }));
  res.json({ handovers: rows });
});

router.post(
  '/handovers',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = handoverSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    // M.25/2012 art. 46: max 30 zile predare-primire; art. 24 & 36: max 60 zile suplinire temporară
    const maxDays = d.handover_type === 'suplinire_temporara' ? 60 : 30;
    const deadlineDate = addCalendarDays(d.start_date, maxDays);

    const info = db
      .prepare(
        `INSERT INTO warehouse_handovers
         (warehouse_id, ozu_number, ozu_date, order_ref, handover_type, from_manager_name, from_user_id,
          to_manager_name, to_user_id, delegate_name, start_date, deadline_date, inventory_id, seals_applied,
          discrepancies_notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        d.warehouse_id,
        d.ozu_number,
        d.ozu_date,
        d.order_ref,
        d.handover_type,
        d.from_manager_name,
        d.from_user_id ?? null,
        d.to_manager_name,
        d.to_user_id ?? null,
        d.delegate_name,
        d.start_date,
        deadlineDate,
        d.inventory_id ?? null,
        d.seals_applied ? 1 : 0,
        d.discrepancies_notes,
        req.user!.id
      );

    const created = db
      .prepare(
        `SELECT h.*, w.code as warehouse_code, w.name as warehouse_name
         FROM warehouse_handovers h JOIN warehouses w ON w.id = h.warehouse_id WHERE h.id = ?`
      )
      .get(info.lastInsertRowid);
    res.status(201).json({ handover: created });
  }
);

router.put(
  '/handovers/:id/status',
  authenticate,
  requireRole('administrator', 'comandant', 'gestionar'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM warehouse_handovers WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Fișa de predare-primire nu există.' });
      return;
    }

    const status = String(req.body?.status || existing.status);
    // M.25/2012 art. 26 & art. 31 alin. 5: predarea-primirea nu se poate semna/aproba fără inventariere asociată (pt. predare_primire)
    const inventoryId = req.body?.inventory_id !== undefined ? req.body.inventory_id : existing.inventory_id;
    if (
      existing.handover_type === 'predare_primire' &&
      (status === 'semnat' || status === 'aprobat') &&
      !inventoryId
    ) {
      res.status(400).json({
        error: 'Conform Ordinului M.25/2012 art. 26 și 31, predarea-primirea nu poate fi finalizată fără asocierea unei sesiuni de inventariere.',
      });
      return;
    }

    const pvNumber = req.body?.pv_number !== undefined ? String(req.body.pv_number) : existing.pv_number;
    const approvedBy =
      req.body?.approved_by_name !== undefined ? String(req.body.approved_by_name) : existing.approved_by_name;
    const discrepancies =
      req.body?.discrepancies_notes !== undefined
        ? String(req.body.discrepancies_notes)
        : existing.discrepancies_notes;
    const approvedAt = status === 'aprobat' ? new Date().toISOString().slice(0, 10) : existing.approved_at;

    db.transaction(() => {
      db.prepare(
        `UPDATE warehouse_handovers
         SET status = ?, inventory_id = ?, pv_number = ?, approved_by_name = ?, approved_at = ?, discrepancies_notes = ?
         WHERE id = ?`
      ).run(status, inventoryId ?? null, pvNumber, approvedBy, approvedAt, discrepancies, id);

      // La aprobarea predării-primirii, actualizăm titularul gestiunii!
      if (status === 'aprobat' && existing.handover_type === 'predare_primire') {
        db.prepare(
          'UPDATE warehouses SET manager_name = ?, manager_user_id = ?, updated_at = datetime(\'now\') WHERE id = ?'
        ).run(existing.to_manager_name, existing.to_user_id ?? null, existing.warehouse_id);

        // M.25/2012: termen legal de 10 zile lucrătoare pentru restituirea garanției predătorului
        const refundDeadline = addWorkingDays(new Date().toISOString().slice(0, 10), 10);
        db.prepare(
          `UPDATE manager_guarantees
           SET refund_deadline = ?, updated_at = datetime('now')
           WHERE (warehouse_id = ? OR LOWER(full_name) = LOWER(?)) AND status IN ('constituita', 'in_constituire')`
        ).run(refundDeadline, existing.warehouse_id, existing.from_manager_name);
      }
    })();

    const updated = db
      .prepare(
        `SELECT h.*, w.code as warehouse_code, w.name as warehouse_name
         FROM warehouse_handovers h JOIN warehouses w ON w.id = h.warehouse_id WHERE h.id = ?`
      )
      .get(id);
    res.json({ handover: updated });
  }
);

// Registrul garanțiilor gestionarilor (M.25/2012 Anexele 1, 2, 3)
const guaranteeSchema = z.object({
  user_id: z.number().int().positive().nullable().optional(),
  full_name: z.string().trim().min(2, 'Numele gestionarului este obligatoriu.').max(120),
  role_category: z.enum(['anexa_1_gestionar', 'anexa_2_negestionar']).default('anexa_1_gestionar'),
  function_title: z.string().trim().min(2).max(120),
  warehouse_id: z.number().int().positive().nullable().optional(),
  contract_no: z.string().trim().max(60).optional().default(''),
  contract_date: z.string().trim().max(20).optional().default(''),
  base_salary_net: z.number().min(0).default(0),
  guarantee_multiplier: z.number().min(0.5).max(3).default(1),
  retained_amount: z.number().min(0).default(0),
  bank_name: z.string().trim().max(100).optional().default(''),
  status: z.enum(['in_constituire', 'constituita', 'restituita', 'executata']).default('in_constituire'),
  notes: z.string().trim().max(500).optional().default(''),
});

router.get('/guarantees', authenticate, (_req: Request, res: Response) => {
  const guarantees = db
    .prepare(
      `SELECT g.*, w.code as warehouse_code, w.name as warehouse_name
       FROM manager_guarantees g
       LEFT JOIN warehouses w ON w.id = g.warehouse_id
       ORDER BY g.id DESC`
    )
    .all();
  res.json({ guarantees });
});

router.post(
  '/guarantees',
  authenticate,
  requireRole('administrator'),
  (req: Request, res: Response) => {
    const parsed = guaranteeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    const requiredAmount = Math.round(d.base_salary_net * d.guarantee_multiplier * 100) / 100;
    const info = db
      .prepare(
        `INSERT INTO manager_guarantees
         (user_id, full_name, role_category, function_title, warehouse_id, contract_no, contract_date,
          base_salary_net, guarantee_multiplier, required_amount, retained_amount, bank_name, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        d.user_id ?? null,
        d.full_name,
        d.role_category,
        d.function_title,
        d.warehouse_id ?? null,
        d.contract_no,
        d.contract_date,
        d.base_salary_net,
        d.guarantee_multiplier,
        requiredAmount,
        d.retained_amount,
        d.bank_name,
        d.status,
        d.notes
      );
    const created = db.prepare('SELECT * FROM manager_guarantees WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ guarantee: created });
  }
);

router.put(
  '/guarantees/:id',
  authenticate,
  requireRole('administrator'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const ex = db.prepare('SELECT * FROM manager_guarantees WHERE id = ?').get(id) as any;
    if (!ex) {
      res.status(404).json({ error: 'Înregistrarea de garanție nu există.' });
      return;
    }
    const baseSal = req.body?.base_salary_net !== undefined ? Number(req.body.base_salary_net) : ex.base_salary_net;
    const mult =
      req.body?.guarantee_multiplier !== undefined ? Number(req.body.guarantee_multiplier) : ex.guarantee_multiplier;
    const reqAmt = Math.round(baseSal * mult * 100) / 100;

    db.prepare(
      `UPDATE manager_guarantees
       SET retained_amount = ?, base_salary_net = ?, guarantee_multiplier = ?, required_amount = ?,
           status = ?, bank_name = ?, contract_no = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      req.body?.retained_amount !== undefined ? Number(req.body.retained_amount) : ex.retained_amount,
      baseSal,
      mult,
      reqAmt,
      req.body?.status ?? ex.status,
      req.body?.bank_name ?? ex.bank_name,
      req.body?.contract_no ?? ex.contract_no,
      req.body?.notes ?? ex.notes,
      id
    );
    const updated = db.prepare('SELECT * FROM manager_guarantees WHERE id = ?').get(id);
    res.json({ guarantee: updated });
  }
);

router.delete(
  '/guarantees/:id',
  authenticate,
  requireRole('administrator'),
  (req: Request, res: Response) => {
    db.prepare('DELETE FROM manager_guarantees WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  }
);

// ============================================================================
// 5. SCOATERE DIN FUNCȚIUNE, DECLASARE ȘI CASARE (M.92/2013 & M.207/2021)
// ============================================================================
const disposalSchema = z.object({
  proposal_no: z.string().trim().min(1, 'Numărul propunerii este obligatoriu.').max(60),
  proposal_type: z.enum(['scoatere_functiune', 'declasare', 'casare']).default('declasare'),
  product_id: z.number().int().positive(),
  serial_unit_id: z.number().int().positive().nullable().optional(),
  warehouse_id: z.number().int().positive().nullable().optional(),
  quantity: z.number().positive().default(1),
  reason: z.string().trim().min(3, 'Motivația tehnică este obligatorie.').max(1000),
  inventory_id: z.number().int().positive().nullable().optional(),
  inventory_approved_date: z.string().trim().max(20).optional().default(''),
  approval_level: z.enum(['comandant_um', 'ordonator_secundar', 'ordonator_principal']).default('comandant_um'),
  legal_opinion_no: z.string().trim().max(80).optional().default(''),
  cfp_visa_no: z.string().trim().max(80).optional().default(''),
});

router.get('/disposals', authenticate, (_req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT d.*, p.name as product_name, p.barcode as product_barcode, p.unit as product_unit,
              p.accounting_category, w.code as warehouse_code, w.name as warehouse_name,
              su.serial_number
       FROM disposal_proposals d
       JOIN products p ON p.id = d.product_id
       LEFT JOIN warehouses w ON w.id = d.warehouse_id
       LEFT JOIN product_serial_units su ON su.id = d.serial_unit_id
       ORDER BY d.id DESC`
    )
    .all()
    .map((d: any) => ({
      ...d,
      proposal_days_left: d.proposal_deadline ? daysBetween(d.proposal_deadline, new Date()) : null,
      scrapping_days_left: d.scrapping_deadline ? daysBetween(d.scrapping_deadline, new Date()) : null,
    }));
  res.json({ disposals: rows });
});

router.post(
  '/disposals',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = disposalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    const prod = db.prepare('SELECT id, unit_price FROM products WHERE id = ?').get(d.product_id) as
      | { id: number; unit_price: number }
      | undefined;
    if (!prod) {
      res.status(404).json({ error: 'Produsul nu există.' });
      return;
    }

    // M.207/2021 art. 4 alin. 1^1 și art. 16 alin. 1^1: 15 zile lucrătoare de la aprobarea PV inventariere
    const proposalDeadline = d.inventory_approved_date ? addWorkingDays(d.inventory_approved_date, 15) : '';

    const createdId = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO disposal_proposals
           (proposal_no, proposal_type, product_id, serial_unit_id, warehouse_id, quantity, unit_price, reason,
            inventory_id, inventory_approved_date, proposal_deadline, approval_level, legal_opinion_no, cfp_visa_no, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.proposal_no,
          d.proposal_type,
          d.product_id,
          d.serial_unit_id ?? null,
          d.warehouse_id ?? null,
          d.quantity,
          prod.unit_price,
          d.reason,
          d.inventory_id ?? null,
          d.inventory_approved_date,
          proposalDeadline,
          d.approval_level,
          d.legal_opinion_no,
          d.cfp_visa_no,
          req.user!.id
        );

      if (d.serial_unit_id) {
        db.prepare("UPDATE product_serial_units SET quality_status = 'propus_declasare', updated_at = datetime('now') WHERE id = ?").run(
          d.serial_unit_id
        );
      }
      return info.lastInsertRowid as number;
    })();

    const created = db.prepare('SELECT * FROM disposal_proposals WHERE id = ?').get(createdId);
    res.status(201).json({ disposal: created });
  }
);

router.put(
  '/disposals/:id/status',
  authenticate,
  requireRole('administrator', 'comandant', 'gestionar'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const ex = db.prepare('SELECT * FROM disposal_proposals WHERE id = ?').get(id) as any;
    if (!ex) {
      res.status(404).json({ error: 'Propunerea de declasare/casare nu există.' });
      return;
    }

    const status = String(req.body?.status || ex.status);
    const legalOpinion = req.body?.legal_opinion_no !== undefined ? String(req.body.legal_opinion_no) : ex.legal_opinion_no;
    const cfpVisa = req.body?.cfp_visa_no !== undefined ? String(req.body.cfp_visa_no) : ex.cfp_visa_no;
    const recovered =
      req.body?.recovered_materials !== undefined ? String(req.body.recovered_materials) : ex.recovered_materials;

    // M.207/2021 art. 2 alin. 3 & art. 18: ordonator principal necesită aviz juridic și CFP
    if (status === 'aprobat' && ex.approval_level === 'ordonator_principal' && (!legalOpinion || !cfpVisa)) {
      res.status(400).json({
        error: 'Conform Ordinului M.207/2021, aprobarea la nivelul ordonatorului principal necesită nr. aviz juridic și nr. viză CFP.',
      });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const approvedDate = status === 'aprobat' ? (ex.approved_date || today) : ex.approved_date;
    // M.207/2021 art. 19 alin. 8: 20 zile lucrătoare de la primirea documentelor aprobate pentru executarea casării
    const scrappingDeadline = status === 'aprobat' ? addWorkingDays(today, 20) : ex.scrapping_deadline;
    const scrappedAt = status === 'casat' ? today : ex.scrapped_at;

    db.transaction(() => {
      db.prepare(
        `UPDATE disposal_proposals
         SET status = ?, legal_opinion_no = ?, cfp_visa_no = ?, approved_date = ?,
             scrapping_deadline = ?, scrapped_at = ?, recovered_materials = ?
         WHERE id = ?`
      ).run(status, legalOpinion, cfpVisa, approvedDate, scrappingDeadline, scrappedAt, recovered, id);

      if (status === 'casat' && ex.status !== 'casat') {
        if (ex.serial_unit_id) {
          db.prepare("UPDATE product_serial_units SET quality_status = 'casat', updated_at = datetime('now') WHERE id = ?").run(
            ex.serial_unit_id
          );
        }
        // Scădere automată din stocul gestiunii cu document PV_CASARE
        if (ex.warehouse_id) {
          const sl = db
            .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
            .get(ex.product_id, ex.warehouse_id) as { id: number; quantity: number } | undefined;
          if (sl) {
            const newQty = Math.max(0, Number(sl.quantity) - Number(ex.quantity));
            db.prepare("UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(
              newQty,
              sl.id
            );
            db.prepare(
              `INSERT INTO stock_movements
               (movement_type, product_id, from_warehouse_id, quantity, previous_quantity, new_quantity,
                unit_price, document_no, doc_type, notes, user_id)
               VALUES ('OUT', ?, ?, ?, ?, ?, ?, ?, 'PV_CASARE', ?, ?)`
            ).run(
              ex.product_id,
              ex.warehouse_id,
              ex.quantity,
              sl.quantity,
              newQty,
              ex.unit_price,
              `CAS-${ex.proposal_no}`,
              `Casare aprobată conform M.92/2013 (${ex.reason})${recovered ? ` | Materiale recuperate: ${recovered}` : ''}`,
              req.user!.id
            );
          }
        }
      }
    })();

    const updated = db.prepare('SELECT * FROM disposal_proposals WHERE id = ?').get(id);
    res.json({ disposal: updated });
  }
);

router.delete(
  '/disposals/:id',
  authenticate,
  requireRole('administrator'),
  (req: Request, res: Response) => {
    db.prepare('DELETE FROM disposal_proposals WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  }
);

// ============================================================================
// 6. DOSARE DIFERENȚE ȘI RĂSPUNDERE MATERIALĂ (O.G. 121/1998 & ORDIN M.64/2024)
// ============================================================================
const damageSchema = z.object({
  case_no: z.string().trim().min(1, 'Numărul dosarului este obligatoriu.').max(60),
  inventory_id: z.number().int().positive().nullable().optional(),
  warehouse_id: z.number().int().positive().nullable().optional(),
  product_id: z.number().int().positive().nullable().optional(),
  serial_unit_id: z.number().int().positive().nullable().optional(),
  discrepancy_type: z.enum(['minus', 'degradare', 'uzura_prematura', 'plus']).default('minus'),
  quantity: z.number().positive().default(1),
  accounting_value: z.number().min(0).default(0),
  replacement_value: z.number().min(0).default(0),
  market_offers: z.array(z.number().positive()).max(10).optional().default([]),
  responsible_name: z.string().trim().max(120).optional().default(''),
  manager_explanation: z.string().trim().max(1000).optional().default(''),
  commission_notes: z.string().trim().max(1000).optional().default(''),
  payment_commitment_no: z.string().trim().max(80).optional().default(''),
});

router.get('/damages', authenticate, (_req: Request, res: Response) => {
  const damages = db
    .prepare(
      `SELECT dc.*, w.code as warehouse_code, w.name as warehouse_name,
              p.name as product_name, p.barcode as product_barcode, su.serial_number
       FROM damage_cases dc
       LEFT JOIN warehouses w ON w.id = dc.warehouse_id
       LEFT JOIN products p ON p.id = dc.product_id
       LEFT JOIN product_serial_units su ON su.id = dc.serial_unit_id
       ORDER BY dc.id DESC`
    )
    .all()
    .map((d: any) => {
      let offers: number[] = [];
      try {
        offers = JSON.parse(d.market_offers_json || '[]');
      } catch {
        offers = [];
      }
      return { ...d, market_offers: offers };
    });
  res.json({ damages });
});

router.post(
  '/damages',
  authenticate,
  requireRole('administrator', 'comandant', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const parsed = damageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    // M.64/2024: calcul automat valoare de înlocuire din minim 3 oferte piață, niciodată sub valoarea de procurare/contabilă
    let computedReplacement = d.replacement_value;
    if (d.market_offers.length > 0) {
      const avgOffer = d.market_offers.reduce((a, b) => a + b, 0) / d.market_offers.length;
      computedReplacement = Number(Math.max(avgOffer * d.quantity, d.accounting_value).toFixed(2));
    } else if (computedReplacement < d.accounting_value) {
      computedReplacement = d.accounting_value;
    }
    const info = db
      .prepare(
        `INSERT INTO damage_cases
         (case_no, inventory_id, warehouse_id, product_id, serial_unit_id, discrepancy_type, quantity,
          accounting_value, replacement_value, market_offers_json, responsible_name, manager_explanation, commission_notes,
          payment_commitment_no, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        d.case_no,
        d.inventory_id ?? null,
        d.warehouse_id ?? null,
        d.product_id ?? null,
        d.serial_unit_id ?? null,
        d.discrepancy_type,
        d.quantity,
        d.accounting_value,
        computedReplacement,
        JSON.stringify(d.market_offers),
        d.responsible_name,
        d.manager_explanation,
        d.commission_notes,
        d.payment_commitment_no,
        req.user!.id
      );
    const created = db.prepare('SELECT * FROM damage_cases WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ damage: created });
  }
);

router.put(
  '/damages/:id',
  authenticate,
  requireRole('administrator', 'comandant', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const ex = db.prepare('SELECT * FROM damage_cases WHERE id = ?').get(id) as any;
    if (!ex) {
      res.status(404).json({ error: 'Dosarul nu există.' });
      return;
    }
    let nextOffersJson = ex.market_offers_json || '[]';
    let nextReplacement = req.body?.replacement_value !== undefined ? Number(req.body.replacement_value) : ex.replacement_value;
    if (Array.isArray(req.body?.market_offers)) {
      const offers = req.body.market_offers.map(Number).filter((n: number) => Number.isFinite(n) && n > 0);
      nextOffersJson = JSON.stringify(offers);
      if (offers.length > 0) {
        const avgOffer = offers.reduce((a: number, b: number) => a + b, 0) / offers.length;
        nextReplacement = Number(Math.max(avgOffer * Number(ex.quantity || 1), Number(ex.accounting_value || 0)).toFixed(2));
      }
    }
    db.prepare(
      `UPDATE damage_cases
       SET status = ?, replacement_value = ?, market_offers_json = ?, responsible_name = ?, manager_explanation = ?,
           commission_notes = ?, payment_commitment_no = ?
       WHERE id = ?`
    ).run(
      req.body?.status ?? ex.status,
      nextReplacement,
      nextOffersJson,
      req.body?.responsible_name ?? ex.responsible_name,
      req.body?.manager_explanation ?? ex.manager_explanation,
      req.body?.commission_notes ?? ex.commission_notes,
      req.body?.payment_commitment_no ?? ex.payment_commitment_no,
      id
    );
    const updated = db.prepare('SELECT * FROM damage_cases WHERE id = ?').get(id);
    res.json({ damage: updated });
  }
);

// ============================================================================
// 7. EXPORT NATIV EXCEL "SITUAȚIA INFORMATIVĂ CU EXISTENTUL LA 31.12"
//    Conform Fi.-12 Anexa nr. 4 (Times New Roman, Clasele I-V, Serviciu / Stoc)
// ============================================================================
const NATO_CLASSES = [
  { key: 'CLASA_I', label: 'Clasa I de materiale (apă și rații individuale de hrană)' },
  { key: 'CLASA_II', label: 'Clasa a II-a de materiale (echipament, armament, CIS, tehnică, medical)' },
  { key: 'CLASA_III', label: 'Clasa a III-a de materiale (carburanți, uleiuri și lubrifianți)' },
  { key: 'CLASA_III_A', label: 'Clasa a III-a A de materiale (carburanți și lubrifianți aviație)' },
  { key: 'CLASA_IV', label: 'Clasa a IV-a de materiale (imobile și materiale construcții/încălzire)' },
  { key: 'CLASA_V', label: 'Clasa a V-a de materiale (muniții, rachete, explozivi)' },
];

router.get('/export/situatie-31-12', authenticate, async (req: Request, res: Response) => {
  const regime = req.query.regime === 'stoc' ? 'stoc' : 'serviciu';
  const year = Number(req.query.year) || new Date().getFullYear();
  const settings = getAllSettings();
  const unitName = settings.institution_name || 'Unitatea Militară';
  const echelonHeader = settings.doc_header_echelon || 'MINISTERUL APĂRĂRII NAȚIONALE';
  const commanderTitle = settings.doc_commander_title || `Comandantul / Șeful ${unitName}`;
  const commanderName = settings.doc_commander_name || settings.institution_director || '................................';
  const logisticsChief = settings.doc_logistics_chief || '................................';
  const chiefAccountant = settings.doc_chief_accountant || '................................';

  // Excludere automată bunuri propuse/aprobate pentru scoatere din funcțiune/declasare (Fi.-12 Anexa 4 pct. 7)
  const products = db
    .prepare(
      `SELECT p.id, p.name, p.unit, p.nato_class, p.regime, p.quality_status, p.required_qty,
              COALESCE((SELECT SUM(sl.quantity) FROM stock_levels sl WHERE sl.product_id = p.id), 0) as depot_qty,
              COALESCE((SELECT SUM(pa.quantity) FROM person_assignments pa WHERE pa.product_id = p.id AND pa.status = 'active'), 0) as person_qty
       FROM products p
       WHERE p.is_active = 1
         AND COALESCE(p.regime, 'serviciu') = ?
         AND COALESCE(p.quality_status, 'nou') NOT IN ('propus_declasare', 'casat')
         AND NOT EXISTS (
           SELECT 1 FROM disposal_proposals dp
           WHERE dp.product_id = p.id AND dp.serial_unit_id IS NULL AND dp.status IN ('propus', 'avizat_cfp_juridic', 'aprobat')
         )
       ORDER BY p.nato_class ASC, p.name ASC`
    )
    .all(regime) as Array<{
    id: number;
    name: string;
    unit: string;
    nato_class: string;
    regime: string;
    quality_status: string;
    required_qty: number;
    depot_qty: number;
    person_qty: number;
  }>;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'StocGest';
  wb.created = new Date();
  const ws = wb.addWorksheet(regime === 'stoc' ? 'Situatie 31.12 Stoc' : 'Situatie 31.12 Serviciu', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const fontBase = { name: 'Times New Roman', size: 11 };
  const fontBold = { name: 'Times New Roman', size: 11, bold: true };
  const fontTitle = { name: 'Times New Roman', size: 13, bold: true };
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin' },
    left: { style: 'thin' },
    bottom: { style: 'thin' },
    right: { style: 'thin' },
  };

  ws.columns = [
    { width: 8 },
    { width: 42 },
    { width: 10 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 14 },
    { width: 18 },
    { width: 24 },
  ];

  // Header oficial Aprob Comandant
  ws.mergeCells('A1:D1');
  ws.getCell('A1').value = echelonHeader;
  ws.getCell('A1').font = fontBold;
  ws.getCell('A1').alignment = { horizontal: 'left' };

  ws.mergeCells('A2:D2');
  ws.getCell('A2').value = unitName;
  ws.getCell('A2').font = fontBase;
  ws.getCell('A2').alignment = { horizontal: 'left' };

  ws.mergeCells('G1:I1');
  ws.getCell('G1').value = 'APROB';
  ws.getCell('G1').font = fontBold;
  ws.getCell('G1').alignment = { horizontal: 'center' };

  ws.mergeCells('G2:I2');
  ws.getCell('G2').value = commanderTitle;
  ws.getCell('G2').font = fontBase;
  ws.getCell('G2').alignment = { horizontal: 'center' };

  ws.mergeCells('G3:I3');
  ws.getCell('G3').value = commanderName;
  ws.getCell('G3').font = fontBold;
  ws.getCell('G3').alignment = { horizontal: 'center' };

  ws.mergeCells('A5:I5');
  ws.getCell('A5').value = `SITUAȚIA INFORMATIVĂ CU EXISTENTUL LA 31.12.${year}`;
  ws.getCell('A5').font = fontTitle;
  ws.getCell('A5').alignment = { horizontal: 'center' };

  ws.mergeCells('A6:I6');
  ws.getCell('A6').value = `${unitName} | Regim: ${regime === 'stoc' ? 'b) la stoc' : 'a) la serviciu/uz'} (Norme Fi.-12 Anexa nr. 4)`;
  ws.getCell('A6').font = { name: 'Times New Roman', size: 11, italic: true };
  ws.getCell('A6').alignment = { horizontal: 'center' };

  // Tabel header pe 2 rânduri (conform model oficial Fi.-12 Anexa 4)
  const h1 = ws.getRow(8);
  const h2 = ws.getRow(9);
  ws.mergeCells('A8:A9');
  ws.mergeCells('B8:B9');
  ws.mergeCells('C8:C9');
  ws.mergeCells('D8:D9');
  ws.mergeCells('E8:E9');
  ws.mergeCells('F8:H8');
  ws.mergeCells('I8:I9');

  h1.getCell(1).value = 'Nr. crt.';
  h1.getCell(2).value = 'Denumirea bunului material';
  h1.getCell(3).value = 'UM';
  h1.getCell(4).value = 'Necesar';
  h1.getCell(5).value = 'Existent';
  h1.getCell(6).value = 'Categoria bunului material';
  h1.getCell(9).value = 'Observații';

  h2.getCell(6).value = 'Nou';
  h2.getCell(7).value = 'În folosință';
  h2.getCell(8).value = 'Cu nevoi de reparații';

  for (const r of [h1, h2]) {
    r.height = 22;
    for (let c = 1; c <= 9; c++) {
      const cell = r.getCell(c);
      cell.font = fontBold;
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9EEF5' } };
      cell.border = thinBorder;
    }
  }

  let rowIdx = 10;
  for (const cls of NATO_CLASSES) {
    ws.mergeCells(rowIdx, 1, rowIdx, 9);
    const clsRow = ws.getRow(rowIdx);
    clsRow.getCell(1).value = cls.label;
    clsRow.getCell(1).font = fontBold;
    clsRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F7FA' } };
    for (let c = 1; c <= 9; c++) {
      clsRow.getCell(c).border = thinBorder;
    }
    rowIdx += 1;

    const classItems = products.filter((p) => (p.nato_class || 'CLASA_II') === cls.key);
    if (classItems.length === 0) {
      const emptyRow = ws.getRow(rowIdx);
      emptyRow.getCell(1).value = '-';
      emptyRow.getCell(2).value = 'Fără bunuri înregistrate în această clasă';
      for (let c = 1; c <= 9; c++) {
        emptyRow.getCell(c).font = { name: 'Times New Roman', size: 10, italic: true };
        emptyRow.getCell(c).border = thinBorder;
        if (c === 1) emptyRow.getCell(c).alignment = { horizontal: 'center' };
      }
      rowIdx += 1;
    } else {
      classItems.forEach((p, idx) => {
        const existent = Number(p.depot_qty || 0) + Number(p.person_qty || 0);
        // Check serialized units breakdown if present
        const serialCounts = db
          .prepare(
            `SELECT quality_status, COUNT(*) as c FROM product_serial_units
             WHERE product_id = ? AND quality_status NOT IN ('propus_declasare', 'casat')
             GROUP BY quality_status`
          )
          .all(p.id) as Array<{ quality_status: string; c: number }>;

        let qtyNew = 0;
        let qtyInUse = 0;
        let qtyRepair = 0;

        if (serialCounts.length > 0) {
          for (const sc of serialCounts) {
            if (sc.quality_status === 'nou') qtyNew += sc.c;
            else if (sc.quality_status === 'necesita_reparatii') qtyRepair += sc.c;
            else qtyInUse += sc.c;
          }
          const serialSum = qtyNew + qtyInUse + qtyRepair;
          if (existent > serialSum) {
            qtyNew += existent - serialSum;
          }
        } else {
          if (p.quality_status === 'necesita_reparatii') {
            qtyRepair = existent;
          } else {
            qtyInUse = Number(p.person_qty || 0) + (p.quality_status === 'in_folosinta' ? Number(p.depot_qty || 0) : 0);
            qtyNew = Math.max(0, existent - qtyInUse);
          }
        }

        const r = ws.getRow(rowIdx);
        r.getCell(1).value = idx + 1;
        r.getCell(2).value = p.name;
        r.getCell(3).value = p.unit;
        r.getCell(4).value = Number(p.required_qty || existent);
        r.getCell(5).value = existent;
        r.getCell(6).value = qtyNew;
        r.getCell(7).value = qtyInUse;
        r.getCell(8).value = qtyRepair;
        r.getCell(9).value = p.person_qty > 0 ? `${p.person_qty} în folosință individuală` : '';

        for (let c = 1; c <= 9; c++) {
          const cell = r.getCell(c);
          cell.font = fontBase;
          cell.border = thinBorder;
          cell.alignment = {
            horizontal: c === 2 || c === 9 ? 'left' : 'center',
            vertical: 'middle',
            wrapText: true,
          };
        }
        rowIdx += 1;
      });
    }
  }

  // Bloc semnături final (Avizat Șef Logistică, Contabil-șef, Întocmit)
  rowIdx += 2;
  ws.mergeCells(rowIdx, 1, rowIdx, 4);
  ws.getCell(rowIdx, 1).value = 'AVIZAT';
  ws.getCell(rowIdx, 1).font = fontBold;
  ws.getCell(rowIdx, 1).alignment = { horizontal: 'center' };

  rowIdx += 1;
  ws.mergeCells(rowIdx, 1, rowIdx, 3);
  ws.getCell(rowIdx, 1).value = 'Șeful Structurii de logistică,';
  ws.getCell(rowIdx, 1).font = fontBase;
  ws.getCell(rowIdx, 1).alignment = { horizontal: 'center' };

  ws.mergeCells(rowIdx, 4, rowIdx, 6);
  ws.getCell(rowIdx, 4).value = 'Contabil-șef,';
  ws.getCell(rowIdx, 4).font = fontBase;
  ws.getCell(rowIdx, 4).alignment = { horizontal: 'center' };

  ws.mergeCells(rowIdx, 7, rowIdx, 9);
  ws.getCell(rowIdx, 7).value = 'Întocmit,';
  ws.getCell(rowIdx, 7).font = fontBase;
  ws.getCell(rowIdx, 7).alignment = { horizontal: 'center' };

  rowIdx += 1;
  ws.mergeCells(rowIdx, 1, rowIdx, 3);
  ws.getCell(rowIdx, 1).value = logisticsChief;
  ws.getCell(rowIdx, 1).font = fontBold;
  ws.getCell(rowIdx, 1).alignment = { horizontal: 'center' };

  ws.mergeCells(rowIdx, 4, rowIdx, 6);
  ws.getCell(rowIdx, 4).value = chiefAccountant;
  ws.getCell(rowIdx, 4).font = fontBold;
  ws.getCell(rowIdx, 4).alignment = { horizontal: 'center' };

  ws.mergeCells(rowIdx, 7, rowIdx, 9);
  ws.getCell(rowIdx, 7).value = 'Compartiment logistică / gestiuni';
  ws.getCell(rowIdx, 7).font = fontBase;
  ws.getCell(rowIdx, 7).alignment = { horizontal: 'center' };

  const filename = `situatie_informativa_31_12_${year}_${regime}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  await wb.xlsx.write(res);
  res.end();
});

// ============================================================================
// 10. NOMENCLATOR OFICIAL AMORTIZARE (HG nr. 2139/2004 & M.87/2009)
//     ȘI SITUAȚIE ECHIPAMENTE ELIGIBILE PENTRU CASARE (OG nr. 81/2003)
// ============================================================================

const nomenclatureSchema = z.object({
  code: z.string().trim().min(1, 'Codul de clasificare este obligatoriu.').max(30),
  group_no: z.number().int().min(1).max(4).default(2),
  name: z.string().trim().min(2, 'Denumirea mijlocului fix este obligatorie.').max(300),
  min_years: z.number().int().min(1).max(100),
  max_years: z.number().int().min(1).max(100),
  default_years: z.number().int().min(1).max(100).optional(),
  source_norm: z.string().trim().max(80).optional().default('HG 2139/2004'),
  notes: z.string().trim().max(300).optional().default(''),
});

router.get('/nomenclature', authenticate, (req: Request, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const group = req.query.group ? Number(req.query.group) : null;
  const limit = Math.min(Number(req.query.limit || 600), 1000);

  const where: string[] = [];
  const params: unknown[] = [];
  if (group && [1, 2, 3, 4].includes(group)) {
    where.push('group_no = ?');
    params.push(group);
  }
  if (search) {
    where.push('(code LIKE ? OR name LIKE ? OR source_norm LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const items = db
    .prepare(
      `SELECT id, code, group_no, name, min_years, max_years, default_years, source_norm, notes, is_custom
       FROM depreciation_nomenclature
       ${whereSql}
       ORDER BY group_no ASC, code ASC
       LIMIT ?`
    )
    .all(...params, limit);

  const groupRows = db
    .prepare('SELECT group_no, COUNT(*) as c FROM depreciation_nomenclature GROUP BY group_no')
    .all() as Array<{ group_no: number; c: number }>;

  const countsByGroup: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let total = 0;
  for (const r of groupRows) {
    countsByGroup[r.group_no] = r.c;
    total += r.c;
  }

  res.json({ items, counts_by_group: countsByGroup, total });
});

router.post(
  '/nomenclature',
  authenticate,
  requireRole('administrator', 'contabil'),
  (req: Request, res: Response) => {
    const parsed = nomenclatureSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    const minY = Math.min(d.min_years, d.max_years);
    const maxY = Math.max(d.min_years, d.max_years);
    const defY = d.default_years && d.default_years >= minY && d.default_years <= maxY
      ? d.default_years
      : Math.round((minY + maxY) / 2);

    try {
      const info = db
        .prepare(
          `INSERT INTO depreciation_nomenclature (code, group_no, name, min_years, max_years, default_years, source_norm, notes, is_custom)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(d.code, d.group_no, d.name, minY, maxY, defY, d.source_norm, d.notes);
      const item = db
        .prepare('SELECT * FROM depreciation_nomenclature WHERE id = ?')
        .get(info.lastInsertRowid);
      res.status(201).json({ item, message: 'Cod adăugat în nomenclatorul de amortizare.' });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Acest cod de clasificare există deja în nomenclator.' });
        return;
      }
      throw err;
    }
  }
);

router.put(
  '/nomenclature/:id',
  authenticate,
  requireRole('administrator', 'contabil'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM depreciation_nomenclature WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Poziția din nomenclator nu a fost găsită.' });
      return;
    }
    const parsed = nomenclatureSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    const minY = Math.min(d.min_years, d.max_years);
    const maxY = Math.max(d.min_years, d.max_years);
    const defY = d.default_years && d.default_years >= minY && d.default_years <= maxY
      ? d.default_years
      : Math.round((minY + maxY) / 2);

    db.prepare(
      `UPDATE depreciation_nomenclature
       SET code = ?, group_no = ?, name = ?, min_years = ?, max_years = ?, default_years = ?, source_norm = ?, notes = ?
       WHERE id = ?`
    ).run(d.code, d.group_no, d.name, minY, maxY, defY, d.source_norm, d.notes, id);
    res.json({ ok: true, message: 'Poziție nomenclator actualizată.' });
  }
);

router.delete(
  '/nomenclature/:id',
  authenticate,
  requireRole('administrator'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const row = db
      .prepare('SELECT id, is_custom FROM depreciation_nomenclature WHERE id = ?')
      .get(id) as { id: number; is_custom: number } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Poziția nu a fost găsită.' });
      return;
    }
    if (!row.is_custom) {
      res.status(400).json({ error: 'Pozițiile oficiale din HG nr. 2139/2004 nu pot fi șterse.' });
      return;
    }
    db.prepare('DELETE FROM depreciation_nomenclature WHERE id = ?').run(id);
    res.json({ ok: true });
  }
);

interface AmortizationItem {
  item_key: string;
  source_type: 'serial' | 'lot';
  product_id: number;
  serial_id: number | null;
  product_name: string;
  barcode: string;
  serial_number: string;
  inventory_number: string;
  warehouse_id: number | null;
  warehouse_code: string;
  warehouse_name: string;
  person_name: string;
  accounting_category: string;
  quality_status: string;
  classification_code: string;
  nomenclature_name: string;
  group_no: number | null;
  min_years: number;
  max_years: number;
  source_norm: string;
  depreciation_years: number;
  total_months: number;
  commissioning_date: string;
  depreciation_end_date: string;
  months_elapsed: number;
  months_remaining: number;
  months_overdue: number;
  depreciation_percent: number;
  quantity: number;
  unit: string;
  unit_price: number;
  inventory_value: number;
  monthly_depreciation: number;
  accumulated_depreciation: number;
  remaining_value: number;
  status: 'eligibil_casare' | 'aproape_amortizat' | 'in_amortizare' | 'neincadrat';
  has_open_disposal: boolean;
}

function computeLinearAmortization(params: {
  asOfDateStr: string;
  warehouseId?: number | null;
  groupNo?: number | null;
  statusFilter?: string;
  search?: string;
}) {
  const asOfStr = /^\d{4}-\d{2}-\d{2}$/.test(params.asOfDateStr)
    ? params.asOfDateStr
    : new Date().toISOString().slice(0, 10);
  const asOf = new Date(`${asOfStr}T00:00:00`);

  const nomRows = db
    .prepare('SELECT code, group_no, name, min_years, max_years, default_years, source_norm FROM depreciation_nomenclature')
    .all() as Array<{
      code: string;
      group_no: number;
      name: string;
      min_years: number;
      max_years: number;
      default_years: number;
      source_norm: string;
    }>;
  const nomMap = new Map(nomRows.map((n) => [n.code.toLowerCase(), n]));

  const openDisposals = db
    .prepare("SELECT product_id, serial_unit_id FROM disposal_proposals WHERE status IN ('propus', 'avizat_comisie', 'aprobat')")
    .all() as Array<{ product_id: number; serial_unit_id: number | null }>;
  const openSerialSet = new Set(openDisposals.filter((d) => d.serial_unit_id).map((d) => Number(d.serial_unit_id)));
  const openProductSet = new Set(openDisposals.filter((d) => !d.serial_unit_id).map((d) => Number(d.product_id)));

  const calcMetrics = (
    pifDate: string,
    years: number,
    normMonths: number,
    invValue: number
  ): {
    totalMonths: number;
    endDate: string;
    monthsElapsed: number;
    monthsRemaining: number;
    monthsOverdue: number;
    percent: number;
    monthlyDep: number;
    accumulatedDep: number;
    remainingVal: number;
    status: 'eligibil_casare' | 'aproape_amortizat' | 'in_amortizare' | 'neincadrat';
  } => {
    const totalMonths = years > 0 ? years * 12 : normMonths > 0 ? normMonths : 0;
    if (!totalMonths || !pifDate || !/^\d{4}-\d{2}-\d{2}/.test(pifDate)) {
      return {
        totalMonths,
        endDate: '',
        monthsElapsed: 0,
        monthsRemaining: totalMonths,
        monthsOverdue: 0,
        percent: 0,
        monthlyDep: totalMonths > 0 ? invValue / totalMonths : 0,
        accumulatedDep: 0,
        remainingVal: invValue,
        status: 'neincadrat',
      };
    }

    const pif = new Date(`${pifDate.slice(0, 10)}T00:00:00`);
    // OG nr. 81/2003 art. 12: amortizarea liniară se calculează începând cu luna următoare punerii în funcțiune
    const rawMonths = (asOf.getFullYear() - pif.getFullYear()) * 12 + (asOf.getMonth() - pif.getMonth());
    const monthsElapsed = Math.max(0, rawMonths);
    const endDt = new Date(pif.getFullYear(), pif.getMonth() + totalMonths, pif.getDate());
    const endDate = endDt.toISOString().slice(0, 10);
    const monthsRemaining = Math.max(0, totalMonths - monthsElapsed);
    const monthsOverdue = Math.max(0, monthsElapsed - totalMonths);
    const effectiveDepMonths = Math.min(monthsElapsed, totalMonths);
    const percent = Math.min(100, Math.round((effectiveDepMonths / totalMonths) * 1000) / 10);
    const monthlyDep = invValue / totalMonths;
    const accumulatedDep = Math.min(invValue, Math.round(monthlyDep * effectiveDepMonths * 100) / 100);
    const remainingVal = Math.max(0, Math.round((invValue - accumulatedDep) * 100) / 100);

    let status: 'eligibil_casare' | 'aproape_amortizat' | 'in_amortizare' | 'neincadrat' = 'in_amortizare';
    if (monthsElapsed >= totalMonths) {
      status = 'eligibil_casare';
    } else if (monthsRemaining <= 12) {
      status = 'aproape_amortizat';
    }

    return {
      totalMonths,
      endDate,
      monthsElapsed,
      monthsRemaining,
      monthsOverdue,
      percent,
      monthlyDep: Math.round(monthlyDep * 100) / 100,
      accumulatedDep,
      remainingVal,
      status,
    };
  };

  const items: AmortizationItem[] = [];

  // 1. Exemplare serializate individuale
  const serialRows = db
    .prepare(
      `SELECT su.*, p.name as product_name, p.barcode as product_barcode, p.unit as product_unit,
              p.unit_price as product_unit_price, p.accounting_category, p.norm_lifespan_months,
              p.classification_code as product_class_code, p.depreciation_years as product_dep_years,
              p.commissioning_date as product_pif_date,
              w.code as warehouse_code, w.name as warehouse_name,
              pe.full_name as person_name
       FROM product_serial_units su
       JOIN products p ON p.id = su.product_id
       LEFT JOIN warehouses w ON w.id = su.warehouse_id
       LEFT JOIN persons pe ON pe.id = su.person_id
       WHERE su.quality_status != 'casat'
       ORDER BY su.id ASC`
    )
    .all() as Array<Record<string, unknown>>;

  for (const s of serialRows) {
    const code = String(s.classification_code || s.product_class_code || '').trim();
    const nom = code ? nomMap.get(code.toLowerCase()) : undefined;
    const depYears =
      Number(s.depreciation_years || 0) ||
      Number(s.product_dep_years || 0) ||
      (nom ? nom.default_years : 0);
    const pifDate = String(s.put_in_use_date || s.product_pif_date || '').trim();
    const unitPrice = Number(s.acquisition_value ?? s.product_unit_price ?? 0);
    const metrics = calcMetrics(pifDate, depYears, Number(s.norm_lifespan_months || 0), unitPrice);

    items.push({
      item_key: `serial-${s.id}`,
      source_type: 'serial',
      product_id: Number(s.product_id),
      serial_id: Number(s.id),
      product_name: String(s.product_name),
      barcode: String(s.unit_barcode || s.product_barcode || ''),
      serial_number: String(s.serial_number || ''),
      inventory_number: String(s.inventory_number || ''),
      warehouse_id: s.warehouse_id ? Number(s.warehouse_id) : null,
      warehouse_code: String(s.warehouse_code || ''),
      warehouse_name: String(s.warehouse_name || ''),
      person_name: String(s.person_name || ''),
      accounting_category: String(s.accounting_category || 'mijloc_fix'),
      quality_status: String(s.quality_status || 'in_folosinta'),
      classification_code: code,
      nomenclature_name: nom ? nom.name : '',
      group_no: nom ? nom.group_no : null,
      min_years: nom ? nom.min_years : depYears,
      max_years: nom ? nom.max_years : depYears,
      source_norm: nom ? nom.source_norm : depYears > 0 ? 'Normă internă' : '',
      depreciation_years: depYears,
      total_months: metrics.totalMonths,
      commissioning_date: pifDate,
      depreciation_end_date: metrics.endDate,
      months_elapsed: metrics.monthsElapsed,
      months_remaining: metrics.monthsRemaining,
      months_overdue: metrics.monthsOverdue,
      depreciation_percent: metrics.percent,
      quantity: 1,
      unit: String(s.product_unit || 'buc'),
      unit_price: unitPrice,
      inventory_value: unitPrice,
      monthly_depreciation: metrics.monthlyDep,
      accumulated_depreciation: metrics.accumulatedDep,
      remaining_value: metrics.remainingVal,
      status: metrics.status,
      has_open_disposal: openSerialSet.has(Number(s.id)),
    });
  }

  // 2. Mijloace fixe / obiecte de inventar ne-serializate aflate în stoc pe gestiuni
  const lotRows = db
    .prepare(
      `SELECT p.id as product_id, p.name as product_name, p.barcode, p.unit, p.unit_price,
              p.accounting_category, p.quality_status, p.norm_lifespan_months,
              p.classification_code, p.depreciation_years, p.commissioning_date,
              sl.warehouse_id, sl.quantity,
              w.code as warehouse_code, w.name as warehouse_name
       FROM products p
       JOIN stock_levels sl ON sl.product_id = p.id AND sl.quantity > 0
       JOIN warehouses w ON w.id = sl.warehouse_id
       WHERE p.is_active = 1
         AND p.is_serialized = 0
         AND p.quality_status != 'casat'
         AND (p.accounting_category IN ('mijloc_fix', 'obiect_inventar') OR p.classification_code != '' OR p.depreciation_years > 0)
       ORDER BY p.id ASC, w.code ASC`
    )
    .all() as Array<Record<string, unknown>>;

  for (const r of lotRows) {
    const code = String(r.classification_code || '').trim();
    const nom = code ? nomMap.get(code.toLowerCase()) : undefined;
    const depYears = Number(r.depreciation_years || 0) || (nom ? nom.default_years : 0);
    const pifDate = String(r.commissioning_date || '').trim();
    const qty = Number(r.quantity || 0);
    const unitPrice = Number(r.unit_price || 0);
    const invValue = Math.round(qty * unitPrice * 100) / 100;
    const metrics = calcMetrics(pifDate, depYears, Number(r.norm_lifespan_months || 0), invValue);

    items.push({
      item_key: `lot-${r.product_id}-${r.warehouse_id}`,
      source_type: 'lot',
      product_id: Number(r.product_id),
      serial_id: null,
      product_name: String(r.product_name),
      barcode: String(r.barcode || ''),
      serial_number: '',
      inventory_number: '',
      warehouse_id: Number(r.warehouse_id),
      warehouse_code: String(r.warehouse_code || ''),
      warehouse_name: String(r.warehouse_name || ''),
      person_name: '',
      accounting_category: String(r.accounting_category || 'obiect_inventar'),
      quality_status: String(r.quality_status || 'in_folosinta'),
      classification_code: code,
      nomenclature_name: nom ? nom.name : '',
      group_no: nom ? nom.group_no : null,
      min_years: nom ? nom.min_years : depYears,
      max_years: nom ? nom.max_years : depYears,
      source_norm: nom ? nom.source_norm : depYears > 0 ? 'Normă internă' : '',
      depreciation_years: depYears,
      total_months: metrics.totalMonths,
      commissioning_date: pifDate,
      depreciation_end_date: metrics.endDate,
      months_elapsed: metrics.monthsElapsed,
      months_remaining: metrics.monthsRemaining,
      months_overdue: metrics.monthsOverdue,
      depreciation_percent: metrics.percent,
      quantity: qty,
      unit: String(r.unit || 'buc'),
      unit_price: unitPrice,
      inventory_value: invValue,
      monthly_depreciation: metrics.monthlyDep,
      accumulated_depreciation: metrics.accumulatedDep,
      remaining_value: metrics.remainingVal,
      status: metrics.status,
      has_open_disposal: openProductSet.has(Number(r.product_id)),
    });
  }

  // Filtre
  let filtered = items;
  if (params.warehouseId) {
    filtered = filtered.filter((i) => i.warehouse_id === params.warehouseId);
  }
  if (params.groupNo && [1, 2, 3, 4].includes(params.groupNo)) {
    filtered = filtered.filter((i) => i.group_no === params.groupNo);
  }
  if (params.statusFilter && params.statusFilter !== 'all') {
    filtered = filtered.filter((i) => i.status === params.statusFilter);
  }
  if (params.search && params.search.trim()) {
    const q = params.search.trim().toLowerCase();
    filtered = filtered.filter(
      (i) =>
        i.product_name.toLowerCase().includes(q) ||
        i.barcode.toLowerCase().includes(q) ||
        i.serial_number.toLowerCase().includes(q) ||
        i.inventory_number.toLowerCase().includes(q) ||
        i.classification_code.toLowerCase().includes(q) ||
        i.nomenclature_name.toLowerCase().includes(q) ||
        i.warehouse_name.toLowerCase().includes(q)
    );
  }

  const rank: Record<string, number> = {
    eligibil_casare: 0,
    aproape_amortizat: 1,
    in_amortizare: 2,
    neincadrat: 3,
  };
  filtered.sort((a, b) => rank[a.status] - rank[b.status] || b.months_overdue - a.months_overdue);

  const summary = {
    total_items: filtered.length,
    eligible_count: filtered.filter((i) => i.status === 'eligibil_casare').length,
    eligible_value: Math.round(
      filtered.filter((i) => i.status === 'eligibil_casare').reduce((s, i) => s + i.inventory_value, 0) * 100
    ) / 100,
    expiring_soon_count: filtered.filter((i) => i.status === 'aproape_amortizat').length,
    in_progress_count: filtered.filter((i) => i.status === 'in_amortizare').length,
    unclassified_count: filtered.filter((i) => i.status === 'neincadrat').length,
    total_inventory_value: Math.round(filtered.reduce((s, i) => s + i.inventory_value, 0) * 100) / 100,
    total_accumulated_depreciation: Math.round(
      filtered.reduce((s, i) => s + i.accumulated_depreciation, 0) * 100
    ) / 100,
    total_remaining_value: Math.round(filtered.reduce((s, i) => s + i.remaining_value, 0) * 100) / 100,
  };

  return { as_of_date: asOfStr, summary, items: filtered };
}

router.get('/amortization/casare', authenticate, (req: Request, res: Response) => {
  const asOf = typeof req.query.as_of_date === 'string' ? req.query.as_of_date : new Date().toISOString().slice(0, 10);
  const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : null;
  const groupNo = req.query.group ? Number(req.query.group) : null;
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search : '';

  const report = computeLinearAmortization({
    asOfDateStr: asOf,
    warehouseId,
    groupNo,
    statusFilter,
    search,
  });
  res.json({ ...report, settings: getAllSettings() });
});

router.get('/amortization/casare/excel', authenticate, async (req: Request, res: Response) => {
  const asOf = typeof req.query.as_of_date === 'string' ? req.query.as_of_date : new Date().toISOString().slice(0, 10);
  const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : null;
  const groupNo = req.query.group ? Number(req.query.group) : null;
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'eligibil_casare';

  const report = computeLinearAmortization({
    asOfDateStr: asOf,
    warehouseId,
    groupNo,
    statusFilter,
  });
  const settings = getAllSettings();
  const echelon = settings.doc_header_echelon || 'MINISTERUL APĂRĂRII NAȚIONALE';
  const instName = settings.institution_name || 'Unitate Militară';
  const commander = settings.doc_commander_name || '....................................';
  const logisticsChief = settings.doc_logistics_chief || '....................................';
  const chiefAccountant = settings.doc_chief_accountant || '....................................';

  const wb = new ExcelJS.Workbook();
  wb.creator = 'StocGest v2.1.0';
  wb.created = new Date();

  const ws = wb.addWorksheet('Situatie Casare Amortizate', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const fontBase = { name: 'Times New Roman', size: 10 };
  const fontBold = { name: 'Times New Roman', size: 10, bold: true };
  const fontTitle = { name: 'Times New Roman', size: 13, bold: true };
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin' },
    left: { style: 'thin' },
    bottom: { style: 'thin' },
    right: { style: 'thin' },
  };

  ws.columns = [
    { width: 6 },
    { width: 30 },
    { width: 16 },
    { width: 15 },
    { width: 11 },
    { width: 26 },
    { width: 12 },
    { width: 10 },
    { width: 12 },
    { width: 9 },
    { width: 14 },
    { width: 14 },
    { width: 13 },
    { width: 16 },
  ];

  ws.mergeCells('A1:G1');
  ws.getCell('A1').value = echelon;
  ws.getCell('A1').font = fontBold;
  ws.mergeCells('A2:G2');
  ws.getCell('A2').value = instName;
  ws.getCell('A2').font = fontBold;

  ws.mergeCells('K1:N1');
  ws.getCell('K1').value = 'APROB,';
  ws.getCell('K1').font = fontBold;
  ws.getCell('K1').alignment = { horizontal: 'center' };
  ws.mergeCells('K2:N2');
  ws.getCell('K2').value = settings.doc_commander_title || 'Comandantul unității';
  ws.getCell('K2').font = fontBase;
  ws.getCell('K2').alignment = { horizontal: 'center' };
  ws.mergeCells('K3:N3');
  ws.getCell('K3').value = commander;
  ws.getCell('K3').font = fontBold;
  ws.getCell('K3').alignment = { horizontal: 'center' };

  ws.mergeCells('A5:N5');
  ws.getCell('A5').value = 'SITUAȚIA ECHIPAMENTELOR ȘI MIJLOACELOR FIXE CE POT FI CASATE';
  ws.getCell('A5').font = fontTitle;
  ws.getCell('A5').alignment = { horizontal: 'center' };

  ws.mergeCells('A6:N6');
  ws.getCell('A6').value = `Calcul amortizare liniară la data de ${report.as_of_date} conform HG nr. 2139/2004, OG nr. 81/2003, M.92/2013 și M.207/2021`;
  ws.getCell('A6').font = { name: 'Times New Roman', size: 10, italic: true };
  ws.getCell('A6').alignment = { horizontal: 'center' };

  const headers = [
    'Nr. crt.',
    'Denumire echipament / mijloc fix',
    'Serie / Nr. inventar',
    'Gestiune',
    'Cod HG 2139',
    'Încadrare nomenclator',
    'Data PIF',
    'DNF (ani)',
    'Expirare DNF',
    'Cant.',
    'Valoare inventar (RON)',
    'Amortizare cumulată (RON)',
    'Valoare rămasă (RON)',
    'Status casare',
  ];

  const headerRow = ws.getRow(8);
  headers.forEach((h, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = h;
    cell.font = fontBold;
    cell.border = thinBorder;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  headerRow.height = 28;

  const statusText: Record<string, string> = {
    eligibil_casare: 'Eligibil casare (100%)',
    aproape_amortizat: 'Expiră în <12 luni',
    in_amortizare: 'În amortizare',
    neincadrat: 'Neîncadrat',
  };

  let rowIdx = 9;
  report.items.forEach((it, idx) => {
    const r = ws.getRow(rowIdx);
    const ident = [it.serial_number, it.inventory_number].filter(Boolean).join(' / ') || it.barcode;
    r.values = [
      idx + 1,
      it.product_name,
      ident,
      it.warehouse_code ? `${it.warehouse_code} ${it.warehouse_name}` : 'Neasignat',
      it.classification_code || '-',
      it.nomenclature_name || it.source_norm || '-',
      it.commissioning_date || '-',
      it.depreciation_years || '-',
      it.depreciation_end_date || '-',
      it.quantity,
      it.inventory_value,
      it.accumulated_depreciation,
      it.remaining_value,
      statusText[it.status] || it.status,
    ];
    for (let c = 1; c <= 14; c++) {
      const cell = r.getCell(c);
      cell.font = fontBase;
      cell.border = thinBorder;
      if (c >= 11 && c <= 13) {
        cell.numFmt = '#,##0.00';
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: c === 2 || c === 6 ? 'left' : 'center', vertical: 'middle', wrapText: true };
      }
    }
    rowIdx += 1;
  });

  const totalRow = ws.getRow(rowIdx);
  totalRow.getCell(2).value = `TOTAL (${report.items.length} poziții)`;
  totalRow.getCell(11).value = report.summary.total_inventory_value;
  totalRow.getCell(12).value = report.summary.total_accumulated_depreciation;
  totalRow.getCell(13).value = report.summary.total_remaining_value;
  for (let c = 1; c <= 14; c++) {
    const cell = totalRow.getCell(c);
    cell.font = fontBold;
    cell.border = thinBorder;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    if (c >= 11 && c <= 13) cell.numFmt = '#,##0.00';
  }

  rowIdx += 3;
  ws.mergeCells(rowIdx, 1, rowIdx, 4);
  ws.getCell(rowIdx, 1).value = `Șeful Structurii de logistică: ${logisticsChief}`;
  ws.getCell(rowIdx, 1).font = fontBold;
  ws.mergeCells(rowIdx, 6, rowIdx, 9);
  ws.getCell(rowIdx, 6).value = `Contabil-șef: ${chiefAccountant}`;
  ws.getCell(rowIdx, 6).font = fontBold;
  ws.mergeCells(rowIdx, 11, rowIdx, 14);
  ws.getCell(rowIdx, 11).value = 'Comisia de inventariere / casare';
  ws.getCell(rowIdx, 11).font = fontBold;

  // Foaia 2: Anexa Nomenclator oficial HG 2139/2004
  const wsNom = wb.addWorksheet('Nomenclator HG 2139-2004');
  wsNom.columns = [
    { width: 10 },
    { width: 14 },
    { width: 58 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 18 },
  ];
  const nomHeader = wsNom.getRow(1);
  ['Grupă', 'Cod', 'Denumire mijloc fix / echipament', 'DNF min (ani)', 'DNF max (ani)', 'Implicit (ani)', 'Act normativ'].forEach((h, i) => {
    const c = nomHeader.getCell(i + 1);
    c.value = h;
    c.font = fontBold;
    c.border = thinBorder;
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  });
  const allNom = db
    .prepare('SELECT group_no, code, name, min_years, max_years, default_years, source_norm FROM depreciation_nomenclature ORDER BY group_no ASC, code ASC')
    .all() as Array<{
      group_no: number;
      code: string;
      name: string;
      min_years: number;
      max_years: number;
      default_years: number;
      source_norm: string;
    }>;
  allNom.forEach((n, idx) => {
    const r = wsNom.getRow(idx + 2);
    r.values = [n.group_no, n.code, n.name, n.min_years, n.max_years, n.default_years, n.source_norm];
    for (let c = 1; c <= 7; c++) {
      r.getCell(c).font = fontBase;
      r.getCell(c).border = thinBorder;
    }
  });

  const filename = `situatie_casare_amortizate_${report.as_of_date}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  await wb.xlsx.write(res);
  res.end();
});

router.post(
  '/amortization/propose-disposal',
  authenticate,
  requireRole('administrator', 'gestionar', 'contabil', 'comandant'),
  async (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : 'Durată normală de funcționare depășită (amortizare integrală 100% conform HG nr. 2139/2004 și OG nr. 81/2003).';

    if (items.length === 0) {
      res.status(400).json({ error: 'Selectați cel puțin un echipament pentru propunerea de casare.' });
      return;
    }

    const year = new Date().getFullYear();
    const createdIds: number[] = [];

    const rawType = typeof req.body?.proposal_type === 'string' ? req.body.proposal_type : 'casare';
    const proposalType = ['scoatere_functiune', 'declasare', 'casare'].includes(rawType) ? rawType : 'casare';

    const ins = db.prepare(
      `INSERT INTO disposal_proposals
       (proposal_no, proposal_type, product_id, serial_unit_id, warehouse_id, quantity, unit_price, reason, approval_level, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'comandant_um', 'propus', ?)`
    );
    const prodPriceStmt = db.prepare('SELECT unit_price FROM products WHERE id = ?');

    db.transaction(() => {
      let seq = (db.prepare('SELECT COUNT(*) as c FROM disposal_proposals').get() as { c: number }).c;
      for (const raw of items) {
        const productId = Number(raw.product_id);
        if (!productId) continue;
        const serialId = raw.serial_id ? Number(raw.serial_id) : null;
        const warehouseId = raw.warehouse_id ? Number(raw.warehouse_id) : null;
        const quantity = Math.max(1, Number(raw.quantity || 1));
        const prodRow = prodPriceStmt.get(productId) as { unit_price?: number } | undefined;
        const unitPrice =
          raw.unit_price !== undefined && Number(raw.unit_price) > 0
            ? Number(raw.unit_price)
            : raw.inventory_value !== undefined && Number(raw.inventory_value) > 0
              ? Number(raw.inventory_value) / quantity
              : Number(prodRow?.unit_price || 0);
        const fullReason = raw.classification_code
          ? `${reason} [Cod HG 2139/2004: ${raw.classification_code}, PIF: ${raw.commissioning_date || 'n/a'}]`
          : reason;
        seq += 1;
        const propNo = `CAS-${year}-${String(seq).padStart(4, '0')}`;
        const info = ins.run(
          propNo,
          proposalType,
          productId,
          serialId,
          warehouseId,
          quantity,
          unitPrice,
          fullReason,
          req.user!.id
        );
        createdIds.push(Number(info.lastInsertRowid));
      }
    })();

    if (createdIds.length > 0) {
      await createNotificationForUsers({
        roles: ['administrator', 'contabil', 'comandant'],
        category: 'disposals_handovers',
        severity: 'info',
        title: `${createdIds.length} propuneri de casare generate (HG 2139/2004)`,
        message: `${req.user!.full_name} a trimis ${createdIds.length} echipamente amortizate în fluxul de casare M.207/2021.`,
        link: '/compliance',
      });
    }

    res.status(201).json({
      ok: true,
      created_count: createdIds.length,
      created_ids: createdIds,
      message: `Au fost create ${createdIds.length} propuneri oficiale de casare (M.207/2021).`,
    });
  }
);

export default router;
