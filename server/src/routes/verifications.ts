import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';

const router = Router();

const assignScopeSchema = z.object({
  warehouse_ids: z.array(z.number().int().positive()).default([]),
  person_ids: z.array(z.number().int().positive()).default([]),
});

const scanWarehouseAuditSchema = z.object({
  code: z.string().trim().min(1, 'Codul scanat nu poate fi gol.').max(160),
  source: z.enum(['hid', 'serial', 'manual']).optional().default('hid'),
});

const updateWarehouseAuditItemSchema = z.object({
  scanned_qty: z.number().min(0, 'Cantitatea nu poate fi negativă.').optional(),
  notes: z.string().trim().max(500).optional(),
});

const completeWarehouseAuditSchema = z.object({
  notes: z.string().trim().max(1000).optional().default(''),
  status: z.enum(['completed', 'cancelled']).optional().default('completed'),
});

interface WarehouseAuditItemRow {
  id: number;
  audit_id: number;
  product_id: number | null;
  barcode: string;
  product_name: string;
  unit: string;
  shelf_location: string;
  expected_qty: number;
  scanned_qty: number;
  item_type: 'expected' | 'unexpected' | 'unknown';
  notes: string;
  last_scanned_at: string | null;
}

function hydrateWarehouseAudit(auditId: number) {
  const audit = db
    .prepare(
      `SELECT wa.*, u.full_name as started_by_name,
              w.code as warehouse_code, w.name as warehouse_name,
              w.location as warehouse_location, w.manager_name as warehouse_manager
       FROM warehouse_audits wa
       JOIN warehouses w ON w.id = wa.warehouse_id
       LEFT JOIN users u ON u.id = wa.started_by
       WHERE wa.id = ?`
    )
    .get(auditId) as Record<string, unknown> | undefined;

  if (!audit) return null;

  const items = db
    .prepare(
      `SELECT *
       FROM warehouse_audit_items
       WHERE audit_id = ?
       ORDER BY
         CASE item_type WHEN 'expected' THEN 0 WHEN 'unexpected' THEN 1 ELSE 2 END,
         shelf_location ASC,
         product_name ASC`
    )
    .all(auditId) as WarehouseAuditItemRow[];

  let expectedUnits = 0;
  let verifiedUnits = 0;
  let matchedLines = 0;
  let partialLines = 0;
  let missingLines = 0;
  let overLines = 0;
  let unexpectedLines = 0;
  let unknownLines = 0;

  const enrichedItems = items.map((item) => {
    let check_status: 'pending' | 'partial' | 'matched' | 'over' | 'unexpected' | 'unknown';
    if (item.item_type === 'unexpected') {
      check_status = 'unexpected';
      unexpectedLines += 1;
    } else if (item.item_type === 'unknown') {
      check_status = 'unknown';
      unknownLines += 1;
    } else {
      expectedUnits += Number(item.expected_qty);
      verifiedUnits += Math.min(Number(item.scanned_qty), Number(item.expected_qty));
      if (Number(item.scanned_qty) === 0) {
        check_status = 'pending';
        missingLines += 1;
      } else if (Number(item.scanned_qty) < Number(item.expected_qty)) {
        check_status = 'partial';
        partialLines += 1;
      } else if (Number(item.scanned_qty) === Number(item.expected_qty)) {
        check_status = 'matched';
        matchedLines += 1;
      } else {
        check_status = 'over';
        overLines += 1;
      }
    }
    return { ...item, check_status };
  });

  const expectedLines = matchedLines + partialLines + missingLines + overLines;
  const progressPct =
    expectedUnits > 0 ? Math.min(100, Math.round((verifiedUnits / expectedUnits) * 100)) : 100;

  return {
    ...audit,
    items: enrichedItems,
    summary: {
      expected_lines: expectedLines,
      expected_units: expectedUnits,
      verified_units: verifiedUnits,
      matched_lines: matchedLines,
      partial_lines: partialLines,
      missing_lines: missingLines,
      over_lines: overLines,
      unexpected_lines: unexpectedLines,
      unknown_lines: unknownLines,
      progress_pct: progressPct,
    },
  };
}

function canVerifyWarehouse(userId: number, role: string, warehouseId: number): boolean {
  if (role === 'administrator' || role === 'gestionar') return true;
  if (role !== 'verificator') return false;
  const row = db
    .prepare('SELECT id FROM verifier_warehouse_scopes WHERE user_id = ? AND warehouse_id = ?')
    .get(userId, warehouseId);
  return Boolean(row);
}

// 1. Portal Verificator: returnează gestiunile și persoanele arondate utilizatorului curent
// (pentru Administrator / Gestionar returnează toate gestiunile și persoanele active)
router.get(
  '/my-scope',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const isVerifierOnly = req.user!.role === 'verificator';

    const warehousesQuery = `
      SELECT w.id, w.code, w.name, w.location, w.manager_name,
             COUNT(DISTINCT CASE WHEN sl.quantity > 0 THEN sl.product_id END) as product_count,
             COALESCE(SUM(CASE WHEN sl.quantity > 0 THEN sl.quantity ELSE 0 END), 0) as total_units,
             (SELECT id FROM warehouse_audits WHERE warehouse_id = w.id AND status = 'in_progress' ORDER BY id DESC LIMIT 1) as active_audit_id,
             (SELECT completed_at FROM warehouse_audits WHERE warehouse_id = w.id AND status = 'completed' ORDER BY id DESC LIMIT 1) as last_audit_at
      FROM warehouses w
      ${isVerifierOnly ? 'JOIN verifier_warehouse_scopes vws ON vws.warehouse_id = w.id AND vws.user_id = ?' : ''}
      LEFT JOIN stock_levels sl ON sl.warehouse_id = w.id
      LEFT JOIN products p ON p.id = sl.product_id AND p.is_active = 1
      WHERE w.is_active = 1
      GROUP BY w.id
      ORDER BY w.code ASC
    `;

    const personsQuery = `
      SELECT pe.id, pe.employee_code, pe.full_name, pe.department, pe.job_title, pe.room_location,
             COUNT(CASE WHEN pa.status = 'active' THEN 1 END) as active_assignments_count,
             COALESCE(SUM(CASE WHEN pa.status = 'active' THEN pa.quantity ELSE 0 END), 0) as active_units,
             (SELECT id FROM person_audits WHERE person_id = pe.id AND status = 'in_progress' ORDER BY id DESC LIMIT 1) as active_audit_id,
             (SELECT completed_at FROM person_audits WHERE person_id = pe.id AND status = 'completed' ORDER BY id DESC LIMIT 1) as last_audit_at
      FROM persons pe
      ${isVerifierOnly ? 'JOIN verifier_person_scopes vps ON vps.person_id = pe.id AND vps.user_id = ?' : ''}
      LEFT JOIN person_assignments pa ON pa.person_id = pe.id
      WHERE pe.is_active = 1
      GROUP BY pe.id
      ORDER BY pe.full_name ASC
    `;

    const warehouses = isVerifierOnly
      ? db.prepare(warehousesQuery).all(req.user!.id)
      : db.prepare(warehousesQuery).all();

    const persons = isVerifierOnly
      ? db.prepare(personsQuery).all(req.user!.id)
      : db.prepare(personsQuery).all();

    // Recent completed audits done by this user (or all recent for admin/gestionar)
    const recentWarehouseAudits = db
      .prepare(
        `SELECT wa.id, 'warehouse' as audit_kind, wa.warehouse_id as target_id,
                w.code || ' — ' || w.name as target_name,
                wa.status, wa.started_at, wa.completed_at, wa.notes,
                u.full_name as started_by_name,
                (SELECT COUNT(*) FROM warehouse_audit_items WHERE audit_id = wa.id AND item_type = 'expected') as expected_lines,
                (SELECT COUNT(*) FROM warehouse_audit_items WHERE audit_id = wa.id AND item_type = 'expected' AND scanned_qty >= expected_qty) as verified_lines,
                (SELECT COUNT(*) FROM warehouse_audit_items WHERE audit_id = wa.id AND item_type IN ('unexpected', 'unknown')) as extra_lines
         FROM warehouse_audits wa
         JOIN warehouses w ON w.id = wa.warehouse_id
         LEFT JOIN users u ON u.id = wa.started_by
         ${isVerifierOnly ? 'WHERE wa.started_by = ?' : ''}
         ORDER BY wa.id DESC
         LIMIT 15`
      )
      .all(...(isVerifierOnly ? [req.user!.id] : []));

    const recentPersonAudits = db
      .prepare(
        `SELECT pa.id, 'person' as audit_kind, pa.person_id as target_id,
                pe.full_name || CASE WHEN pe.department != '' THEN ' (' || pe.department || ')' ELSE '' END as target_name,
                pa.status, pa.started_at, pa.completed_at, pa.notes,
                u.full_name as started_by_name,
                (SELECT COUNT(*) FROM person_audit_items WHERE audit_id = pa.id AND item_type = 'expected') as expected_lines,
                (SELECT COUNT(*) FROM person_audit_items WHERE audit_id = pa.id AND item_type = 'expected' AND scanned_qty >= expected_qty) as verified_lines,
                (SELECT COUNT(*) FROM person_audit_items WHERE audit_id = pa.id AND item_type IN ('unexpected', 'unknown')) as extra_lines
         FROM person_audits pa
         JOIN persons pe ON pe.id = pa.person_id
         LEFT JOIN users u ON u.id = pa.started_by
         ${isVerifierOnly ? 'WHERE pa.started_by = ?' : ''}
         ORDER BY pa.id DESC
         LIMIT 15`
      )
      .all(...(isVerifierOnly ? [req.user!.id] : []));

    res.json({
      warehouses,
      persons,
      recent_audits: [...recentWarehouseAudits, ...recentPersonAudits].sort((a, b) =>
        String((b as { started_at: string }).started_at).localeCompare(
          String((a as { started_at: string }).started_at)
        )
      ),
    });
  }
);

// 2. Administrare arondări verificatori (Admin & Gestionar)
router.get(
  '/assignments',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (_req: Request, res: Response) => {
    const verifiers = db
      .prepare(
        `SELECT id, username, full_name, email, department, role, status
         FROM users
         WHERE status = 'approved' AND role = 'verificator'
         ORDER BY full_name ASC`
      )
      .all() as {
      id: number;
      username: string;
      full_name: string;
      email: string;
      department: string;
      role: string;
      status: string;
    }[];

    const whScopes = db
      .prepare('SELECT user_id, warehouse_id FROM verifier_warehouse_scopes')
      .all() as { user_id: number; warehouse_id: number }[];
    const personScopes = db
      .prepare('SELECT user_id, person_id FROM verifier_person_scopes')
      .all() as { user_id: number; person_id: number }[];

    const warehouses = db
      .prepare('SELECT id, code, name, location, manager_name FROM warehouses WHERE is_active = 1 ORDER BY code ASC')
      .all();
    const persons = db
      .prepare('SELECT id, employee_code, full_name, department, room_location FROM persons WHERE is_active = 1 ORDER BY full_name ASC')
      .all();

    const enrichedVerifiers = verifiers.map((v) => ({
      ...v,
      warehouse_ids: whScopes.filter((s) => s.user_id === v.id).map((s) => s.warehouse_id),
      person_ids: personScopes.filter((s) => s.user_id === v.id).map((s) => s.person_id),
    }));

    res.json({
      verifiers: enrichedVerifiers,
      warehouses,
      persons,
    });
  }
);

// 3. Salvare arondări (gestiuni & persoane) pentru un verificator
router.put(
  '/assignments/:userId',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const userId = Number(req.params.userId);
    const targetUser = db
      .prepare("SELECT id, full_name, role, status FROM users WHERE id = ? AND status = 'approved'")
      .get(userId) as { id: number; full_name: string; role: string; status: string } | undefined;

    if (!targetUser) {
      res.status(404).json({ error: 'Utilizatorul nu a fost găsit sau nu este aprobat.' });
      return;
    }

    const parsed = assignScopeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Lista de arondări nu este validă.' });
      return;
    }

    const uniqueWh = Array.from(new Set(parsed.data.warehouse_ids));
    const uniquePer = Array.from(new Set(parsed.data.person_ids));

    db.transaction(() => {
      db.prepare('DELETE FROM verifier_warehouse_scopes WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM verifier_person_scopes WHERE user_id = ?').run(userId);

      const insWh = db.prepare(
        'INSERT OR IGNORE INTO verifier_warehouse_scopes (user_id, warehouse_id, assigned_by) VALUES (?, ?, ?)'
      );
      for (const wid of uniqueWh) {
        insWh.run(userId, wid, req.user!.id);
      }

      const insPer = db.prepare(
        'INSERT OR IGNORE INTO verifier_person_scopes (user_id, person_id, assigned_by) VALUES (?, ?, ?)'
      );
      for (const pid of uniquePer) {
        insPer.run(userId, pid, req.user!.id);
      }
    })();

    res.json({
      ok: true,
      message: `Arondările pentru ${targetUser.full_name} au fost salvate (${uniqueWh.length} gestiuni, ${uniquePer.length} persoane).`,
      warehouse_ids: uniqueWh,
      person_ids: uniquePer,
    });
  }
);

// ============================================================================
// VERIFICARE / INVENTARIERE GESTIUNE ÎNTREAGĂ CU CHECKLIST PRIN SCANARE
// ============================================================================

// 4. Pornește sau reia sesiunea de verificare pentru o gestiune întreagă
router.post(
  '/warehouses/:warehouseId/audits',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const warehouseId = Number(req.params.warehouseId);
    if (!canVerifyWarehouse(req.user!.id, req.user!.role, warehouseId)) {
      res.status(403).json({ error: 'Această gestiune nu este arondată contului tău de verificator.' });
      return;
    }

    const wh = db
      .prepare('SELECT id, code, name FROM warehouses WHERE id = ? AND is_active = 1')
      .get(warehouseId) as { id: number; code: string; name: string } | undefined;
    if (!wh) {
      res.status(404).json({ error: 'Gestiunea nu există sau este inactivă.' });
      return;
    }

    const existingActive = db
      .prepare("SELECT id FROM warehouse_audits WHERE warehouse_id = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1")
      .get(warehouseId) as { id: number } | undefined;

    if (existingActive) {
      res.json({ audit: hydrateWarehouseAudit(existingActive.id), resumed: true });
      return;
    }

    const stockRows = db
      .prepare(
        `SELECT sl.product_id, sl.quantity, sl.shelf_location,
                p.barcode, p.name as product_name, p.unit
         FROM stock_levels sl
         JOIN products p ON p.id = sl.product_id AND p.is_active = 1
         WHERE sl.warehouse_id = ? AND sl.quantity > 0
         ORDER BY sl.shelf_location ASC, p.name ASC`
      )
      .all(warehouseId) as {
      product_id: number;
      quantity: number;
      shelf_location: string;
      barcode: string;
      product_name: string;
      unit: string;
    }[];

    const auditId = db.transaction(() => {
      const info = db
        .prepare("INSERT INTO warehouse_audits (warehouse_id, status, started_by) VALUES (?, 'in_progress', ?)")
        .run(warehouseId, req.user!.id);
      const newAuditId = info.lastInsertRowid as number;

      const insItem = db.prepare(`
        INSERT INTO warehouse_audit_items (
          audit_id, product_id, barcode, product_name, unit, shelf_location, expected_qty, scanned_qty, item_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'expected')
      `);

      for (const row of stockRows) {
        insItem.run(
          newAuditId,
          row.product_id,
          row.barcode,
          row.product_name,
          row.unit,
          row.shelf_location || '',
          row.quantity
        );
      }

      return newAuditId;
    })();

    res.status(201).json({ audit: hydrateWarehouseAudit(auditId), resumed: false });
  }
);

// 5. Detalii verificare gestiune
router.get(
  '/warehouse-audits/:auditId',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const auditId = Number(req.params.auditId);
    const raw = db.prepare('SELECT id, warehouse_id FROM warehouse_audits WHERE id = ?').get(auditId) as
      | { id: number; warehouse_id: number }
      | undefined;
    if (!raw) {
      res.status(404).json({ error: 'Sesiunea de verificare gestiune nu a fost găsită.' });
      return;
    }
    if (!canVerifyWarehouse(req.user!.id, req.user!.role, raw.warehouse_id)) {
      res.status(403).json({ error: 'Nu ai acces la această gestiune.' });
      return;
    }
    res.json({ audit: hydrateWarehouseAudit(auditId) });
  }
);

// 6. Scanare cod de bare în cadrul verificării unei gestiuni întregi
router.post(
  '/warehouse-audits/:auditId/scan',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const auditId = Number(req.params.auditId);
    const parsed = scanWarehouseAuditSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Cod invalid.' });
      return;
    }

    const { code, source } = parsed.data;
    const auditRow = db
      .prepare(
        `SELECT wa.*, w.code as warehouse_code, w.name as warehouse_name
         FROM warehouse_audits wa
         JOIN warehouses w ON w.id = wa.warehouse_id
         WHERE wa.id = ?`
      )
      .get(auditId) as
      | { id: number; warehouse_id: number; status: string; warehouse_code: string; warehouse_name: string }
      | undefined;

    if (!auditRow) {
      res.status(404).json({ error: 'Sesiunea de verificare gestiune nu există.' });
      return;
    }
    if (!canVerifyWarehouse(req.user!.id, req.user!.role, auditRow.warehouse_id)) {
      res.status(403).json({ error: 'Nu ai drept de verificare pentru această gestiune.' });
      return;
    }
    if (auditRow.status !== 'in_progress') {
      res.status(400).json({ error: 'Această sesiune de verificare este deja închisă.' });
      return;
    }

    const normalized = code.trim().toLowerCase();
    const expectedItems = db
      .prepare("SELECT * FROM warehouse_audit_items WHERE audit_id = ? AND item_type = 'expected'")
      .all(auditId) as WarehouseAuditItemRow[];

    const matched = expectedItems.find((it) => it.barcode.trim().toLowerCase() === normalized);

    if (matched) {
      const nextQty = Number(matched.scanned_qty) + 1;
      db.prepare(
        "UPDATE warehouse_audit_items SET scanned_qty = ?, last_scanned_at = datetime('now') WHERE id = ?"
      ).run(nextQty, matched.id);

      db.prepare(
        'INSERT INTO scan_logs (scanned_code, found, product_id, source, user_id) VALUES (?, 1, ?, ?, ?)'
      ).run(code, matched.product_id, `wh_audit:${source}`, req.user!.id);

      let outcome: 'matched' | 'partial' | 'over';
      let message: string;
      if (nextQty === Number(matched.expected_qty)) {
        outcome = 'matched';
        message = `Verificat complet: ${matched.product_name} (${nextQty}/${matched.expected_qty} ${matched.unit}).`;
      } else if (nextQty < Number(matched.expected_qty)) {
        outcome = 'partial';
        message = `Bifat: ${matched.product_name} (${nextQty}/${matched.expected_qty} ${matched.unit}).`;
      } else {
        outcome = 'over';
        message = `ATENȚIE: ${matched.product_name} depășește scripticul (${nextQty}/${matched.expected_qty} ${matched.unit} — plus +${nextQty - Number(matched.expected_qty)}).`;
      }

      res.json({
        outcome,
        message,
        scanned_code: code,
        matched_item_id: matched.id,
        audit: hydrateWarehouseAudit(auditId),
      });
      return;
    }

    // Produs existent în catalog, dar nu figura cu stoc în această gestiune
    const catalogProduct = db
      .prepare('SELECT id, barcode, name, unit FROM products WHERE barcode = ? COLLATE NOCASE AND is_active = 1')
      .get(code) as { id: number; barcode: string; name: string; unit: string } | undefined;

    if (catalogProduct) {
      const otherWh = db
        .prepare(
          `SELECT w.code, w.name, sl.quantity
           FROM stock_levels sl
           JOIN warehouses w ON w.id = sl.warehouse_id
           WHERE sl.product_id = ? AND sl.warehouse_id != ? AND sl.quantity > 0
           LIMIT 1`
        )
        .get(catalogProduct.id, auditRow.warehouse_id) as
        | { code: string; name: string; quantity: number }
        | undefined;

      const noteText = otherWh
        ? `Scriptic în altă gestiune: ${otherWh.code} (${otherWh.name}, ${otherWh.quantity} ${catalogProduct.unit})`
        : `Nu figurează cu stoc scriptic în gestiunea ${auditRow.warehouse_code}`;

      const existingUnexpected = db
        .prepare(
          "SELECT id FROM warehouse_audit_items WHERE audit_id = ? AND item_type = 'unexpected' AND product_id = ?"
        )
        .get(auditId, catalogProduct.id) as { id: number } | undefined;

      let itemId: number;
      if (existingUnexpected) {
        itemId = existingUnexpected.id;
        db.prepare(
          "UPDATE warehouse_audit_items SET scanned_qty = scanned_qty + 1, notes = ?, last_scanned_at = datetime('now') WHERE id = ?"
        ).run(noteText, itemId);
      } else {
        const info = db
          .prepare(
            `INSERT INTO warehouse_audit_items (audit_id, product_id, barcode, product_name, unit, expected_qty, scanned_qty, item_type, notes, last_scanned_at)
             VALUES (?, ?, ?, ?, ?, 0, 1, 'unexpected', ?, datetime('now'))`
          )
          .run(auditId, catalogProduct.id, catalogProduct.barcode, catalogProduct.name, catalogProduct.unit, noteText);
        itemId = info.lastInsertRowid as number;
      }

      db.prepare(
        'INSERT INTO scan_logs (scanned_code, found, product_id, source, user_id) VALUES (?, 1, ?, ?, ?)'
      ).run(code, catalogProduct.id, `wh_audit:${source}`, req.user!.id);

      res.json({
        outcome: 'unexpected',
        message: `ATENȚIE: Produsul "${catalogProduct.name}" NU figurează în gestiunea ${auditRow.warehouse_code}! (${noteText})`,
        scanned_code: code,
        matched_item_id: itemId,
        audit: hydrateWarehouseAudit(auditId),
      });
      return;
    }

    // Cod de bare complet neînregistrat
    const existingUnknown = db
      .prepare(
        "SELECT id FROM warehouse_audit_items WHERE audit_id = ? AND item_type = 'unknown' AND barcode = ? COLLATE NOCASE"
      )
      .get(auditId, code) as { id: number } | undefined;

    let unknownId: number;
    if (existingUnknown) {
      unknownId = existingUnknown.id;
      db.prepare(
        "UPDATE warehouse_audit_items SET scanned_qty = scanned_qty + 1, last_scanned_at = datetime('now') WHERE id = ?"
      ).run(unknownId);
    } else {
      const info = db
        .prepare(
          `INSERT INTO warehouse_audit_items (audit_id, barcode, product_name, unit, expected_qty, scanned_qty, item_type, notes, last_scanned_at)
           VALUES (?, ?, 'Produs neînregistrat în sistem', 'buc', 0, 1, 'unknown', 'Codul de bare nu există în catalogul aplicației', datetime('now'))`
        )
        .run(auditId, code);
      unknownId = info.lastInsertRowid as number;
    }

    db.prepare(
      'INSERT INTO scan_logs (scanned_code, found, product_id, source, user_id) VALUES (?, 0, NULL, ?, ?)'
    ).run(code, `wh_audit:${source}`, req.user!.id);

    res.json({
      outcome: 'unknown',
      message: `EROARE: Produsul cu codul de bare "${code}" nu este introdus în aplicație!`,
      scanned_code: code,
      matched_item_id: unknownId,
      audit: hydrateWarehouseAudit(auditId),
    });
  }
);

// 7. Ajustare manuală pe o linie din verificarea gestiunii (ex. introducere cantitate faptică / bifare)
router.patch(
  '/warehouse-audits/:auditId/items/:itemId',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const auditId = Number(req.params.auditId);
    const itemId = Number(req.params.itemId);
    const parsed = updateWarehouseAuditItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }

    const audit = db
      .prepare('SELECT id, warehouse_id, status FROM warehouse_audits WHERE id = ?')
      .get(auditId) as { id: number; warehouse_id: number; status: string } | undefined;
    if (!audit || audit.status !== 'in_progress') {
      res.status(400).json({ error: 'Sesiunea de verificare gestiune nu este activă.' });
      return;
    }
    if (!canVerifyWarehouse(req.user!.id, req.user!.role, audit.warehouse_id)) {
      res.status(403).json({ error: 'Nu ai drept de verificare pentru această gestiune.' });
      return;
    }

    const item = db
      .prepare('SELECT id, scanned_qty, notes FROM warehouse_audit_items WHERE id = ? AND audit_id = ?')
      .get(itemId, auditId) as { id: number; scanned_qty: number; notes: string } | undefined;
    if (!item) {
      res.status(404).json({ error: 'Elementul din checklist nu există.' });
      return;
    }

    const d = parsed.data;
    db.prepare(
      `UPDATE warehouse_audit_items
       SET scanned_qty = ?, notes = ?, last_scanned_at = datetime('now')
       WHERE id = ?`
    ).run(
      d.scanned_qty !== undefined ? d.scanned_qty : item.scanned_qty,
      d.notes !== undefined ? d.notes : item.notes,
      itemId
    );

    res.json({ audit: hydrateWarehouseAudit(auditId) });
  }
);

// 8. Finalizare sau anulare verificare gestiune
router.post(
  '/warehouse-audits/:auditId/complete',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const auditId = Number(req.params.auditId);
    const parsed = completeWarehouseAuditSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Date invalide.' });
      return;
    }

    const audit = db
      .prepare('SELECT id, warehouse_id, status FROM warehouse_audits WHERE id = ?')
      .get(auditId) as { id: number; warehouse_id: number; status: string } | undefined;
    if (!audit) {
      res.status(404).json({ error: 'Sesiunea de verificare nu există.' });
      return;
    }
    if (!canVerifyWarehouse(req.user!.id, req.user!.role, audit.warehouse_id)) {
      res.status(403).json({ error: 'Nu ai drept de verificare pentru această gestiune.' });
      return;
    }

    db.prepare(
      `UPDATE warehouse_audits
       SET status = ?, notes = ?, completed_at = datetime('now')
       WHERE id = ?`
    ).run(parsed.data.status, parsed.data.notes, auditId);

    res.json({ audit: hydrateWarehouseAudit(auditId) });
  }
);

export default router;
