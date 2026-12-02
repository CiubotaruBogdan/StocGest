import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { db, getSetting } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { toCsv } from '../utils/csv';

const router = Router();

const personSchema = z.object({
  employee_code: z.string().trim().max(40).optional().default(''),
  full_name: z.string().trim().min(2, 'Numele complet al persoanei este obligatoriu.').max(120),
  department: z.string().trim().max(120).optional().default(''),
  job_title: z.string().trim().max(120).optional().default(''),
  room_location: z.string().trim().max(120).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  email: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  mission_status: z.enum(['prezent', 'misiune_externa', 'detasat', 'concediu_lung']).optional().default('prezent'),
  mission_details: z.string().trim().max(240).optional().default(''),
  is_active: z.boolean().optional(),
});

const assignSchema = z.object({
  product_id: z.number().int().positive('Selectați un produs valid.'),
  warehouse_id: z.number().int().positive('Selectați gestiunea de origine.'),
  quantity: z.number().positive('Cantitatea trebuie să fie mai mare ca 0.'),
  inventory_number: z.string().trim().max(80).optional().default(''),
  condition_status: z.string().trim().max(60).optional().default('Bună'),
  document_no: z.string().trim().max(80).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
});

const returnSchema = z.object({
  quantity: z.number().positive('Cantitatea restituită trebuie să fie mai mare ca 0.').optional(),
  return_warehouse_id: z.number().int().positive().optional(),
  document_no: z.string().trim().max(80).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
});

const transferSchema = z.object({
  target_person_id: z.number().int().positive('Selectați persoana destinatară.'),
  quantity: z.number().positive('Cantitatea transferată trebuie să fie mai mare ca 0.').optional(),
  document_no: z.string().trim().max(80).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
});

const scanAuditSchema = z.object({
  code: z.string().trim().min(1, 'Codul scanat nu poate fi gol.').max(160),
  source: z.enum(['hid', 'serial', 'manual']).optional().default('hid'),
});

const updateAuditItemSchema = z.object({
  scanned_qty: z.number().min(0, 'Cantitatea scanată nu poate fi negativă.').optional(),
  notes: z.string().trim().max(500).optional(),
});

const completeAuditSchema = z.object({
  notes: z.string().trim().max(1000).optional().default(''),
  status: z.enum(['completed', 'cancelled']).optional().default('completed'),
});

interface AuditRow {
  id: number;
  person_id: number;
  status: 'in_progress' | 'completed' | 'cancelled';
  started_by: number | null;
  started_by_name?: string | null;
  started_at: string;
  completed_at: string | null;
  notes: string;
}

interface AuditItemRow {
  id: number;
  audit_id: number;
  assignment_id: number | null;
  product_id: number | null;
  barcode: string;
  product_name: string;
  unit: string;
  warehouse_name: string;
  inventory_number: string;
  expected_qty: number;
  scanned_qty: number;
  item_type: 'expected' | 'unexpected' | 'unknown';
  notes: string;
  last_scanned_at: string | null;
}

function hydrateAudit(auditId: number) {
  const audit = db
    .prepare(
      `SELECT pa.*, u.full_name as started_by_name,
              p.full_name as person_name, p.employee_code as person_code, p.department as person_department
       FROM person_audits pa
       JOIN persons p ON p.id = pa.person_id
       LEFT JOIN users u ON u.id = pa.started_by
       WHERE pa.id = ?`
    )
    .get(auditId) as (AuditRow & { person_name: string; person_code: string | null; person_department: string }) | undefined;

  if (!audit) return null;

  const items = db
    .prepare(
      `SELECT *
       FROM person_audit_items
       WHERE audit_id = ?
       ORDER BY
         CASE item_type WHEN 'expected' THEN 0 WHEN 'unexpected' THEN 1 ELSE 2 END,
         id ASC`
    )
    .all(auditId) as AuditItemRow[];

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

function getPersonAssignments(personId: number, status?: 'active' | 'returned') {
  const where = status ? 'AND pa.status = ?' : '';
  const params: unknown[] = status ? [personId, status] : [personId];
  return db
    .prepare(
      `SELECT pa.*,
              p.name as product_name, p.barcode as product_barcode, p.barcode_format,
              p.sku as product_sku, p.unit as product_unit, p.unit_price, p.currency,
              w.code as warehouse_code, w.name as warehouse_name,
              rw.code as return_warehouse_code, rw.name as return_warehouse_name,
              u1.full_name as assigned_by_name,
              u2.full_name as returned_by_name
       FROM person_assignments pa
       JOIN products p ON p.id = pa.product_id
       JOIN warehouses w ON w.id = pa.warehouse_id
       LEFT JOIN warehouses rw ON rw.id = pa.return_warehouse_id
       LEFT JOIN users u1 ON u1.id = pa.assigned_by
       LEFT JOIN users u2 ON u2.id = pa.returned_by
       WHERE pa.person_id = ? ${where}
       ORDER BY pa.status ASC, pa.assigned_at DESC, pa.id DESC`
    )
    .all(...params);
}

// 1. Listare toate persoanele cu statistici inventar personal
router.get('/', authenticate, (req: Request, res: Response) => {
  const includeInactive = req.query.includeInactive === 'true';
  const search = String(req.query.q || '').trim().toLowerCase();

  let rows = db
    .prepare(
      `SELECT pe.*,
              COUNT(CASE WHEN pa.status = 'active' THEN 1 END) as active_assignments_count,
              COALESCE(SUM(CASE WHEN pa.status = 'active' THEN pa.quantity ELSE 0 END), 0) as active_units,
              COALESCE(SUM(CASE WHEN pa.status = 'active' THEN pa.quantity * pr.unit_price ELSE 0 END), 0) as active_value,
              (SELECT id FROM person_audits WHERE person_id = pe.id AND status = 'in_progress' ORDER BY id DESC LIMIT 1) as active_audit_id,
              (SELECT completed_at FROM person_audits WHERE person_id = pe.id AND status = 'completed' ORDER BY id DESC LIMIT 1) as last_audit_at
       FROM persons pe
       LEFT JOIN person_assignments pa ON pa.person_id = pe.id
       LEFT JOIN products pr ON pr.id = pa.product_id
       ${includeInactive ? '' : 'WHERE pe.is_active = 1'}
       GROUP BY pe.id
       ORDER BY pe.is_active DESC, pe.full_name ASC`
    )
    .all() as Record<string, unknown>[];

  if (search) {
    rows = rows.filter((r) =>
      [r.full_name, r.employee_code, r.department, r.job_title, r.room_location, r.email]
        .map((v) => String(v || '').toLowerCase())
        .some((v) => v.includes(search))
    );
  }

  res.json({ persons: rows });
});

// 2. Creare persoană nouă
router.post(
  '/',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = personSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date persoană invalide.' });
      return;
    }
    const d = parsed.data;
    const empCode = d.employee_code ? d.employee_code.toUpperCase() : null;

    if (empCode) {
      const exists = db.prepare('SELECT id FROM persons WHERE employee_code = ?').get(empCode);
      if (exists) {
        res.status(409).json({ error: `Există deja o persoană cu codul/marca "${empCode}".` });
        return;
      }
    }

    const info = db
      .prepare(
        `INSERT INTO persons (employee_code, full_name, department, job_title, room_location, phone, email, notes, mission_status, mission_details)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(empCode, d.full_name, d.department, d.job_title, d.room_location, d.phone, d.email, d.notes, d.mission_status, d.mission_details);

    const person = db.prepare('SELECT * FROM persons WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ person });
  }
);

// 3. Detalii complete persoană (fișă inventar activ, istoric restituiri, inventarieri)
router.get('/:id', authenticate, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const person = db.prepare('SELECT * FROM persons WHERE id = ?').get(id);
  if (!person) {
    res.status(404).json({ error: 'Persoana nu a fost găsită.' });
    return;
  }

  const activeAssignments = getPersonAssignments(id, 'active');
  const returnedAssignments = getPersonAssignments(id, 'returned');

  const auditsRaw = db
    .prepare(
      `SELECT pa.id, pa.status, pa.started_at, pa.completed_at, pa.notes,
              u.full_name as started_by_name,
              (SELECT COUNT(*) FROM person_audit_items WHERE audit_id = pa.id AND item_type = 'expected') as expected_lines,
              (SELECT COUNT(*) FROM person_audit_items WHERE audit_id = pa.id AND item_type = 'expected' AND scanned_qty >= expected_qty) as verified_lines,
              (SELECT COUNT(*) FROM person_audit_items WHERE audit_id = pa.id AND item_type IN ('unexpected', 'unknown')) as extra_lines
       FROM person_audits pa
       LEFT JOIN users u ON u.id = pa.started_by
       WHERE pa.person_id = ?
       ORDER BY pa.id DESC
       LIMIT 25`
    )
    .all(id) as { id: number; status: string }[];

  const activeAuditMeta = auditsRaw.find((a) => a.status === 'in_progress');
  const activeAudit = activeAuditMeta ? hydrateAudit(activeAuditMeta.id) : null;

  res.json({
    person,
    active_assignments: activeAssignments,
    returned_assignments: returnedAssignments,
    active_audit: activeAudit,
    audits: auditsRaw,
  });
});

// 4. Export CSV fișă inventar activ pe persoană (UTF-8 BOM)
router.get('/:id/export.csv', authenticate, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const person = db.prepare('SELECT * FROM persons WHERE id = ?').get(id) as
    | { id: number; full_name: string; employee_code: string | null; department: string }
    | undefined;
  if (!person) {
    res.status(404).json({ error: 'Persoana nu a fost găsită.' });
    return;
  }

  const items = getPersonAssignments(id, 'active') as Record<string, unknown>[];
  const headers = [
    'Persoană',
    'Marcă',
    'Departament',
    'Cod bare',
    'Produs',
    'Nr. inventar / Serie',
    'Cantitate',
    'UM',
    'Preț unitar (RON)',
    'Valoare totală (RON)',
    'Gestiune origine',
    'Stare',
    'Document PV',
    'Data predării',
    'Observații',
  ];
  const rows = items.map((it) => [
    person.full_name,
    person.employee_code || '',
    person.department || '',
    String(it.product_barcode || ''),
    String(it.product_name || ''),
    String(it.inventory_number || ''),
    Number(it.quantity || 0),
    String(it.product_unit || ''),
    Number(it.unit_price || 0).toFixed(2),
    (Number(it.quantity || 0) * Number(it.unit_price || 0)).toFixed(2),
    `${it.warehouse_code} - ${it.warehouse_name}`,
    String(it.condition_status || ''),
    String(it.document_no || ''),
    String(it.assigned_at || ''),
    String(it.notes || ''),
  ]);

  const safeName = (person.employee_code || `persoana-${person.id}`).replace(/[^a-zA-Z0-9_-]/g, '');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="inventar-${safeName}.csv"`);
  res.send(toCsv(headers, rows));
});

// 5. Actualizare persoană
router.put(
  '/:id',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM persons WHERE id = ?').get(id) as
      | { id: number; is_active: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Persoana nu a fost găsită.' });
      return;
    }

    const parsed = personSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    const empCode = d.employee_code ? d.employee_code.toUpperCase() : null;

    if (empCode) {
      const dup = db
        .prepare('SELECT id FROM persons WHERE employee_code = ? AND id != ?')
        .get(empCode, id);
      if (dup) {
        res.status(409).json({ error: `Există deja altă persoană cu codul/marca "${empCode}".` });
        return;
      }
    }

    db.prepare(
      `UPDATE persons
       SET employee_code = ?, full_name = ?, department = ?, job_title = ?, room_location = ?,
           phone = ?, email = ?, notes = ?, mission_status = ?, mission_details = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      empCode,
      d.full_name,
      d.department,
      d.job_title,
      d.room_location,
      d.phone,
      d.email,
      d.notes,
      d.mission_status,
      d.mission_details,
      d.is_active !== undefined ? (d.is_active ? 1 : 0) : existing.is_active,
      id
    );

    const person = db.prepare('SELECT * FROM persons WHERE id = ?').get(id);
    res.json({ person });
  }
);

// 6. Dezactivare persoană (numai dacă nu mai are bunuri active în custodie)
router.delete(
  '/:id',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const activeCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM person_assignments WHERE person_id = ? AND status = 'active'")
        .get(id) as { c: number }
    ).c;

    if (activeCount > 0) {
      res.status(400).json({
        error: `Persoana are încă ${activeCount} poziții active în gestiune personală. Restituiți sau transferați bunurile înainte de dezactivare.`,
      });
      return;
    }

    db.prepare("UPDATE persons SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
    res.json({ message: 'Persoana a fost dezactivată.' });
  }
);

// 7. Predare bun din gestiune în inventarul personal al persoanei
router.post(
  '/:id/assign',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const personId = Number(req.params.id);
    const person = db
      .prepare('SELECT id, full_name, department, is_active FROM persons WHERE id = ?')
      .get(personId) as
      | { id: number; full_name: string; department: string; is_active: number }
      | undefined;
    if (!person || !person.is_active) {
      res.status(404).json({ error: 'Persoana nu există sau este inactivă.' });
      return;
    }

    const parsed = assignSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date de predare invalide.' });
      return;
    }
    const d = parsed.data;

    const product = db
      .prepare('SELECT id, name, barcode, unit, unit_price FROM products WHERE id = ? AND is_active = 1')
      .get(d.product_id) as
      | { id: number; name: string; barcode: string; unit: string; unit_price: number }
      | undefined;
    if (!product) {
      res.status(404).json({ error: 'Produsul nu există sau este inactiv.' });
      return;
    }

    const warehouse = db
      .prepare('SELECT id, code, name FROM warehouses WHERE id = ? AND is_active = 1')
      .get(d.warehouse_id) as { id: number; code: string; name: string } | undefined;
    if (!warehouse) {
      res.status(404).json({ error: 'Gestiunea selectată nu există.' });
      return;
    }

    const allowNegative = getSetting('allow_negative_stock', 'false') === 'true';

    try {
      const result = db.transaction(() => {
        const level = db
          .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
          .get(d.product_id, d.warehouse_id) as { id: number; quantity: number } | undefined;

        const prevQty = level ? Number(level.quantity) : 0;
        const newQty = prevQty - d.quantity;

        if (!allowNegative && newQty < 0) {
          throw new Error(
            `Stoc insuficient în gestiunea ${warehouse.code} (${warehouse.name}). Disponibil: ${prevQty} ${product.unit}, solicitat: ${d.quantity} ${product.unit}.`
          );
        }

        if (level) {
          db.prepare(
            "UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?"
          ).run(newQty, level.id);
        } else {
          db.prepare(
            'INSERT INTO stock_levels (product_id, warehouse_id, quantity) VALUES (?, ?, ?)'
          ).run(d.product_id, d.warehouse_id, newQty);
        }

        const docNo = d.document_no || `PV-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
        const moveNotes = [
          `Predare gestiune personală: ${person.full_name}${person.department ? ` (${person.department})` : ''}`,
          d.inventory_number ? `Nr. inv: ${d.inventory_number}` : '',
          d.notes,
        ]
          .filter(Boolean)
          .join(' | ');

        db.prepare(
          `INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, notes, user_id)
           VALUES ('OUT', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          d.product_id,
          d.warehouse_id,
          d.quantity,
          prevQty,
          newQty,
          product.unit_price,
          docNo,
          moveNotes,
          req.user!.id
        );

        const assignInfo = db
          .prepare(
            `INSERT INTO person_assignments (person_id, product_id, warehouse_id, quantity, inventory_number, condition_status, document_no, notes, status, assigned_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
          )
          .run(
            personId,
            d.product_id,
            d.warehouse_id,
            d.quantity,
            d.inventory_number,
            d.condition_status,
            docNo,
            d.notes,
            req.user!.id
          );

        return { assignment_id: assignInfo.lastInsertRowid, new_warehouse_stock: newQty };
      })();

      res.status(201).json({
        message: `${d.quantity} ${product.unit} × ${product.name} a fost predat către ${person.full_name}.`,
        ...result,
      });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Eroare la predarea bunului.' });
    }
  }
);

// 8. Restituire bun din gestiunea personală înapoi în gestiune
router.post(
  '/assignments/:assignmentId/return',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const assignmentId = Number(req.params.assignmentId);
    const parsed = returnSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;

    const assignment = db
      .prepare(
        `SELECT pa.*, p.name as product_name, p.unit as product_unit, p.unit_price,
                pe.full_name as person_name
         FROM person_assignments pa
         JOIN products p ON p.id = pa.product_id
         JOIN persons pe ON pe.id = pa.person_id
         WHERE pa.id = ? AND pa.status = 'active'`
      )
      .get(assignmentId) as
      | {
          id: number;
          person_id: number;
          product_id: number;
          warehouse_id: number;
          quantity: number;
          inventory_number: string;
          condition_status: string;
          document_no: string;
          notes: string;
          product_name: string;
          product_unit: string;
          unit_price: number;
          person_name: string;
        }
      | undefined;

    if (!assignment) {
      res.status(404).json({ error: 'Poziția de inventar nu există sau a fost deja restituită.' });
      return;
    }

    const returnQty = d.quantity ?? Number(assignment.quantity);
    if (returnQty > Number(assignment.quantity)) {
      res.status(400).json({
        error: `Cantitatea de restituit (${returnQty}) depășește cantitatea aflată la persoană (${assignment.quantity}).`,
      });
      return;
    }

    const targetWarehouseId = d.return_warehouse_id ?? assignment.warehouse_id;
    const targetWarehouse = db
      .prepare('SELECT id, code, name FROM warehouses WHERE id = ?')
      .get(targetWarehouseId) as { id: number; code: string; name: string } | undefined;
    if (!targetWarehouse) {
      res.status(404).json({ error: 'Gestiunea de restituire nu există.' });
      return;
    }

    db.transaction(() => {
      const level = db
        .prepare('SELECT id, quantity FROM stock_levels WHERE product_id = ? AND warehouse_id = ?')
        .get(assignment.product_id, targetWarehouseId) as { id: number; quantity: number } | undefined;

      const prevQty = level ? Number(level.quantity) : 0;
      const newQty = prevQty + returnQty;

      if (level) {
        db.prepare(
          "UPDATE stock_levels SET quantity = ?, updated_at = datetime('now') WHERE id = ?"
        ).run(newQty, level.id);
      } else {
        db.prepare(
          'INSERT INTO stock_levels (product_id, warehouse_id, quantity) VALUES (?, ?, ?)'
        ).run(assignment.product_id, targetWarehouseId, newQty);
      }

      const docNo = d.document_no || `RET-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
      const moveNotes = [
        `Restituire din gestiune personală: ${assignment.person_name}`,
        assignment.inventory_number ? `Nr. inv: ${assignment.inventory_number}` : '',
        d.notes,
      ]
        .filter(Boolean)
        .join(' | ');

      db.prepare(
        `INSERT INTO stock_movements (movement_type, product_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, notes, user_id)
         VALUES ('IN', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        assignment.product_id,
        targetWarehouseId,
        returnQty,
        prevQty,
        newQty,
        assignment.unit_price,
        docNo,
        moveNotes,
        req.user!.id
      );

      if (returnQty >= Number(assignment.quantity)) {
        db.prepare(
          `UPDATE person_assignments
           SET status = 'returned', returned_at = datetime('now'), returned_by = ?,
               return_warehouse_id = ?, return_notes = ?
           WHERE id = ?`
        ).run(req.user!.id, targetWarehouseId, d.notes, assignmentId);
      } else {
        // Restituire parțială: scădem cantitatea activă și salvăm o înregistrare istorică de retur
        db.prepare('UPDATE person_assignments SET quantity = ? WHERE id = ?').run(
          Number(assignment.quantity) - returnQty,
          assignmentId
        );
        db.prepare(
          `INSERT INTO person_assignments (person_id, product_id, warehouse_id, quantity, inventory_number, condition_status, document_no, notes, status, assigned_by, returned_at, returned_by, return_warehouse_id, return_notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'returned', ?, datetime('now'), ?, ?, ?)`
        ).run(
          assignment.person_id,
          assignment.product_id,
          assignment.warehouse_id,
          returnQty,
          assignment.inventory_number,
          assignment.condition_status,
          docNo,
          assignment.notes,
          req.user!.id,
          req.user!.id,
          targetWarehouseId,
          d.notes || 'Restituire parțială'
        );
      }
    })();

    res.json({
      message: `${returnQty} ${assignment.product_unit} × ${assignment.product_name} a fost restituit în gestiunea ${targetWarehouse.code}.`,
    });
  }
);

// 9. Transfer bun direct către o altă persoană
router.post(
  '/assignments/:assignmentId/transfer',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const assignmentId = Number(req.params.assignmentId);
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date de transfer invalide.' });
      return;
    }
    const d = parsed.data;

    const assignment = db
      .prepare(
        `SELECT pa.*, p.name as product_name, p.unit as product_unit, pe.full_name as source_person_name
         FROM person_assignments pa
         JOIN products p ON p.id = pa.product_id
         JOIN persons pe ON pe.id = pa.person_id
         WHERE pa.id = ? AND pa.status = 'active'`
      )
      .get(assignmentId) as
      | {
          id: number;
          person_id: number;
          product_id: number;
          warehouse_id: number;
          quantity: number;
          inventory_number: string;
          condition_status: string;
          product_name: string;
          product_unit: string;
          source_person_name: string;
        }
      | undefined;

    if (!assignment) {
      res.status(404).json({ error: 'Poziția de inventar nu există sau nu este activă.' });
      return;
    }

    if (d.target_person_id === assignment.person_id) {
      res.status(400).json({ error: 'Selectați o altă persoană destinatară.' });
      return;
    }

    const targetPerson = db
      .prepare('SELECT id, full_name FROM persons WHERE id = ? AND is_active = 1')
      .get(d.target_person_id) as { id: number; full_name: string } | undefined;
    if (!targetPerson) {
      res.status(404).json({ error: 'Persoana destinatară nu există sau este inactivă.' });
      return;
    }

    const qty = d.quantity ?? Number(assignment.quantity);
    if (qty > Number(assignment.quantity)) {
      res.status(400).json({ error: 'Cantitatea de transfer depășește cantitatea disponibilă.' });
      return;
    }

    const docNo = d.document_no || `TR-P-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;

    db.transaction(() => {
      if (qty >= Number(assignment.quantity)) {
        db.prepare(
          `UPDATE person_assignments
           SET status = 'returned', returned_at = datetime('now'), returned_by = ?,
               return_notes = ?
           WHERE id = ?`
        ).run(
          req.user!.id,
          `Transferat către ${targetPerson.full_name}${d.notes ? ` · ${d.notes}` : ''}`,
          assignmentId
        );
      } else {
        db.prepare('UPDATE person_assignments SET quantity = ? WHERE id = ?').run(
          Number(assignment.quantity) - qty,
          assignmentId
        );
      }

      db.prepare(
        `INSERT INTO person_assignments (person_id, product_id, warehouse_id, quantity, inventory_number, condition_status, document_no, notes, status, assigned_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
      ).run(
        targetPerson.id,
        assignment.product_id,
        assignment.warehouse_id,
        qty,
        assignment.inventory_number,
        assignment.condition_status,
        docNo,
        `Transferat de la ${assignment.source_person_name}${d.notes ? ` · ${d.notes}` : ''}`,
        req.user!.id
      );
    })();

    res.json({
      message: `${qty} ${assignment.product_unit} × ${assignment.product_name} a fost transferat către ${targetPerson.full_name}.`,
    });
  }
);

// ============================================================================
// INVENTARIERE PE PERSOANĂ CU CHECKLIST PRIN SCANARE COD DE BARE
// ============================================================================

// 10. Pornește o sesiune de inventariere pe persoană (sau returnează sesiunea activă)
router.post(
  '/:id/audits',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const personId = Number(req.params.id);
    if (req.user!.role === 'verificator') {
      const allowed = db
        .prepare('SELECT id FROM verifier_person_scopes WHERE user_id = ? AND person_id = ?')
        .get(req.user!.id, personId);
      if (!allowed) {
        res.status(403).json({ error: 'Această persoană nu este arondată contului tău de verificator.' });
        return;
      }
    }
    const person = db.prepare('SELECT id, full_name FROM persons WHERE id = ?').get(personId) as
      | { id: number; full_name: string }
      | undefined;
    if (!person) {
      res.status(404).json({ error: 'Persoana nu există.' });
      return;
    }

    const existingActive = db
      .prepare("SELECT id FROM person_audits WHERE person_id = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1")
      .get(personId) as { id: number } | undefined;

    if (existingActive) {
      res.json({ audit: hydrateAudit(existingActive.id), resumed: true });
      return;
    }

    const activeAssignments = getPersonAssignments(personId, 'active') as {
      id: number;
      product_id: number;
      product_barcode: string;
      product_name: string;
      product_unit: string;
      warehouse_code: string;
      warehouse_name: string;
      inventory_number: string;
      quantity: number;
    }[];

    const auditId = db.transaction(() => {
      const info = db
        .prepare("INSERT INTO person_audits (person_id, status, started_by) VALUES (?, 'in_progress', ?)")
        .run(personId, req.user!.id);
      const newAuditId = info.lastInsertRowid as number;

      const insertItem = db.prepare(`
        INSERT INTO person_audit_items (
          audit_id, assignment_id, product_id, barcode, product_name, unit,
          warehouse_name, inventory_number, expected_qty, scanned_qty, item_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'expected')
      `);

      for (const a of activeAssignments) {
        insertItem.run(
          newAuditId,
          a.id,
          a.product_id,
          a.product_barcode,
          a.product_name,
          a.product_unit,
          `${a.warehouse_code} · ${a.warehouse_name}`,
          a.inventory_number || '',
          a.quantity
        );
      }

      return newAuditId;
    })();

    res.status(201).json({ audit: hydrateAudit(auditId), resumed: false });
  }
);

// 11. Detalii sesiune inventariere
router.get('/audits/:auditId', authenticate, (req: Request, res: Response) => {
  const auditId = Number(req.params.auditId);
  const audit = hydrateAudit(auditId);
  if (!audit) {
    res.status(404).json({ error: 'Sesiunea de inventariere nu a fost găsită.' });
    return;
  }
  res.json({ audit });
});

// 12. Scanare cod de bare în cadrul sesiunii de inventariere pe persoană
router.post(
  '/audits/:auditId/scan',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const auditId = Number(req.params.auditId);
    const parsed = scanAuditSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Cod invalid.' });
      return;
    }

    const { code, source } = parsed.data;
    const auditRow = db
      .prepare(
        `SELECT pa.*, p.full_name as person_name
         FROM person_audits pa
         JOIN persons p ON p.id = pa.person_id
         WHERE pa.id = ?`
      )
      .get(auditId) as (AuditRow & { person_name: string }) | undefined;

    if (!auditRow) {
      res.status(404).json({ error: 'Sesiunea de inventariere nu există.' });
      return;
    }
    if (req.user!.role === 'verificator') {
      const allowed = db
        .prepare('SELECT id FROM verifier_person_scopes WHERE user_id = ? AND person_id = ?')
        .get(req.user!.id, auditRow.person_id);
      if (!allowed) {
        res.status(403).json({ error: 'Nu ai drept de verificare pentru această persoană.' });
        return;
      }
    }
    if (auditRow.status !== 'in_progress') {
      res.status(400).json({ error: 'Această sesiune de inventariere este deja închisă.' });
      return;
    }

    const expectedItems = db
      .prepare("SELECT * FROM person_audit_items WHERE audit_id = ? AND item_type = 'expected' ORDER BY id ASC")
      .all(auditId) as AuditItemRow[];

    const normalized = code.trim().toLowerCase();

    // Caută potrivire exactă pe nr. inventar individual SAU pe codul de bare al produsului
    const matchingExpected = expectedItems.filter(
      (it) =>
        (it.inventory_number && it.inventory_number.trim().toLowerCase() === normalized) ||
        it.barcode.trim().toLowerCase() === normalized
    );

    if (matchingExpected.length > 0) {
      // Preferă prima linie care nu a atins încă expected_qty
      const target =
        matchingExpected.find((it) => Number(it.scanned_qty) < Number(it.expected_qty)) ||
        matchingExpected[matchingExpected.length - 1];

      const nextQty = Number(target.scanned_qty) + 1;

      db.prepare(
        "UPDATE person_audit_items SET scanned_qty = ?, last_scanned_at = datetime('now') WHERE id = ?"
      ).run(nextQty, target.id);

      db.prepare(
        'INSERT INTO scan_logs (scanned_code, found, product_id, source, user_id) VALUES (?, 1, ?, ?, ?)'
      ).run(code, target.product_id, `audit:${source}`, req.user!.id);

      let outcome: 'matched' | 'partial' | 'over';
      let message: string;
      if (nextQty === Number(target.expected_qty)) {
        outcome = 'matched';
        message = `Verificat complet: ${target.product_name} (${nextQty}/${target.expected_qty} ${target.unit}).`;
      } else if (nextQty < Number(target.expected_qty)) {
        outcome = 'partial';
        message = `Bifat parțial: ${target.product_name} (${nextQty}/${target.expected_qty} ${target.unit}). Scanați restul.`;
      } else {
        outcome = 'over';
        message = `ATENȚIE: ${target.product_name} era deja verificat (${target.expected_qty}/${target.expected_qty}) · înregistrat plus (+${nextQty - Number(target.expected_qty)}).`;
      }

      res.json({
        outcome,
        message,
        scanned_code: code,
        matched_item_id: target.id,
        audit: hydrateAudit(auditId),
      });
      return;
    }

    // Nu este în lista așteptată a persoanei: verificăm dacă produsul există în catalogul general
    const catalogProduct = db
      .prepare('SELECT id, barcode, name, unit FROM products WHERE barcode = ? COLLATE NOCASE AND is_active = 1')
      .get(code) as { id: number; barcode: string; name: string; unit: string } | undefined;

    if (catalogProduct) {
      // Verificăm dacă produsul aparține altui angajat activ
      const otherHolder = db
        .prepare(
          `SELECT pe.full_name, pe.department
           FROM person_assignments pa
           JOIN persons pe ON pe.id = pa.person_id
           WHERE pa.product_id = ? AND pa.status = 'active' AND pa.person_id != ?
           LIMIT 1`
        )
        .get(catalogProduct.id, auditRow.person_id) as { full_name: string; department: string } | undefined;

      const existingUnexpected = db
        .prepare(
          "SELECT id, scanned_qty FROM person_audit_items WHERE audit_id = ? AND item_type = 'unexpected' AND product_id = ?"
        )
        .get(auditId, catalogProduct.id) as { id: number; scanned_qty: number } | undefined;

      const noteText = otherHolder
        ? `Figurează în inventarul lui ${otherHolder.full_name}${otherHolder.department ? ` (${otherHolder.department})` : ''}`
        : 'Nu figurează în inventarul acestei persoane';

      let itemId: number;
      if (existingUnexpected) {
        itemId = existingUnexpected.id;
        db.prepare(
          "UPDATE person_audit_items SET scanned_qty = scanned_qty + 1, notes = ?, last_scanned_at = datetime('now') WHERE id = ?"
        ).run(noteText, itemId);
      } else {
        const info = db
          .prepare(
            `INSERT INTO person_audit_items (audit_id, product_id, barcode, product_name, unit, expected_qty, scanned_qty, item_type, notes, last_scanned_at)
             VALUES (?, ?, ?, ?, ?, 0, 1, 'unexpected', ?, datetime('now'))`
          )
          .run(auditId, catalogProduct.id, catalogProduct.barcode, catalogProduct.name, catalogProduct.unit, noteText);
        itemId = info.lastInsertRowid as number;
      }

      db.prepare(
        'INSERT INTO scan_logs (scanned_code, found, product_id, source, user_id) VALUES (?, 1, ?, ?, ?)'
      ).run(code, catalogProduct.id, `audit:${source}`, req.user!.id);

      res.json({
        outcome: 'unexpected',
        message: `ATENȚIE: Produsul "${catalogProduct.name}" NU figurează în inventarul lui ${auditRow.person_name}!${otherHolder ? ` (${noteText})` : ''}`,
        scanned_code: code,
        matched_item_id: itemId,
        product_id: catalogProduct.id,
        audit: hydrateAudit(auditId),
      });
      return;
    }

    // Produs complet neînregistrat în aplicație -> EROARE
    const existingUnknown = db
      .prepare(
        "SELECT id FROM person_audit_items WHERE audit_id = ? AND item_type = 'unknown' AND barcode = ? COLLATE NOCASE"
      )
      .get(auditId, code) as { id: number } | undefined;

    let unknownId: number;
    if (existingUnknown) {
      unknownId = existingUnknown.id;
      db.prepare(
        "UPDATE person_audit_items SET scanned_qty = scanned_qty + 1, last_scanned_at = datetime('now') WHERE id = ?"
      ).run(unknownId);
    } else {
      const info = db
        .prepare(
          `INSERT INTO person_audit_items (audit_id, barcode, product_name, unit, expected_qty, scanned_qty, item_type, notes, last_scanned_at)
           VALUES (?, ?, 'Produs neînregistrat în sistem', 'buc', 0, 1, 'unknown', 'Codul de bare nu există în catalogul aplicației', datetime('now'))`
        )
        .run(auditId, code);
      unknownId = info.lastInsertRowid as number;
    }

    db.prepare(
      'INSERT INTO scan_logs (scanned_code, found, product_id, source, user_id) VALUES (?, 0, NULL, ?, ?)'
    ).run(code, `audit:${source}`, req.user!.id);

    res.json({
      outcome: 'unknown',
      message: `EROARE: Produsul cu codul de bare "${code}" nu este introdus în aplicație!`,
      scanned_code: code,
      matched_item_id: unknownId,
      audit: hydrateAudit(auditId),
    });
  }
);

// 13. Ajustare manuală pe o linie din checklist (bifare manuală / reset / observații)
router.patch(
  '/audits/:auditId/items/:itemId',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const auditId = Number(req.params.auditId);
    const itemId = Number(req.params.itemId);

    const parsed = updateAuditItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }

    const audit = db.prepare('SELECT id, person_id, status FROM person_audits WHERE id = ?').get(auditId) as
      | { id: number; person_id: number; status: string }
      | undefined;
    if (!audit || audit.status !== 'in_progress') {
      res.status(400).json({ error: 'Sesiunea de inventariere nu este activă.' });
      return;
    }
    if (req.user!.role === 'verificator') {
      const allowed = db
        .prepare('SELECT id FROM verifier_person_scopes WHERE user_id = ? AND person_id = ?')
        .get(req.user!.id, audit.person_id);
      if (!allowed) {
        res.status(403).json({ error: 'Nu ai drept de verificare pentru această persoană.' });
        return;
      }
    }

    const item = db
      .prepare('SELECT id, scanned_qty, notes FROM person_audit_items WHERE id = ? AND audit_id = ?')
      .get(itemId, auditId) as { id: number; scanned_qty: number; notes: string } | undefined;
    if (!item) {
      res.status(404).json({ error: 'Elementul din checklist nu există.' });
      return;
    }

    const d = parsed.data;
    db.prepare(
      `UPDATE person_audit_items
       SET scanned_qty = ?, notes = ?, last_scanned_at = datetime('now')
       WHERE id = ?`
    ).run(
      d.scanned_qty !== undefined ? d.scanned_qty : item.scanned_qty,
      d.notes !== undefined ? d.notes : item.notes,
      itemId
    );

    res.json({ audit: hydrateAudit(auditId) });
  }
);

// 14. Finalizare sau anulare sesiune de inventariere
router.post(
  '/audits/:auditId/complete',
  authenticate,
  requireRole('administrator', 'gestionar', 'verificator'),
  (req: Request, res: Response) => {
    const auditId = Number(req.params.auditId);
    const parsed = completeAuditSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Date invalide.' });
      return;
    }

    const audit = db.prepare('SELECT id, person_id, status FROM person_audits WHERE id = ?').get(auditId) as
      | { id: number; person_id: number; status: string }
      | undefined;
    if (!audit) {
      res.status(404).json({ error: 'Sesiunea de inventariere nu există.' });
      return;
    }
    if (req.user!.role === 'verificator') {
      const allowed = db
        .prepare('SELECT id FROM verifier_person_scopes WHERE user_id = ? AND person_id = ?')
        .get(req.user!.id, audit.person_id);
      if (!allowed) {
        res.status(403).json({ error: 'Nu ai drept de verificare pentru această persoană.' });
        return;
      }
    }

    db.prepare(
      `UPDATE person_audits
       SET status = ?, notes = ?, completed_at = datetime('now')
       WHERE id = ?`
    ).run(parsed.data.status, parsed.data.notes, auditId);

    res.json({ audit: hydrateAudit(auditId) });
  }
);

export default router;
