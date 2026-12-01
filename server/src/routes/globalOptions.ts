import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';

const router = Router();

const optionSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, 'Codul opțiunii trebuie să aibă minim 2 caractere.')
    .max(50)
    .regex(/^[a-z0-9_]+$/i, 'Codul poate conține doar litere, cifre și underscore (_)'),
  name: z.string().trim().min(2, 'Denumirea opțiunii este obligatorie.').max(100),
  field_type: z.enum(['text', 'number', 'select', 'boolean', 'date']),
  options: z.array(z.string().trim().min(1)).optional().default([]),
  unit: z.string().trim().max(30).optional().default(''),
  default_value: z.string().trim().max(200).optional().default(''),
  is_required: z.boolean().optional().default(false),
  show_in_table: z.boolean().optional().default(true),
  is_active: z.boolean().optional().default(true),
  sort_order: z.number().int().optional().default(0),
});

function serializeOption(row: Record<string, unknown>) {
  let options: string[] = [];
  try {
    options = JSON.parse(String(row.options_json || '[]'));
  } catch {
    options = [];
  }
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    field_type: row.field_type,
    options,
    unit: row.unit,
    default_value: row.default_value,
    is_required: Boolean(row.is_required),
    show_in_table: Boolean(row.show_in_table),
    is_active: Boolean(row.is_active),
    sort_order: row.sort_order,
    created_at: row.created_at,
  };
}

router.get('/', authenticate, (req: Request, res: Response) => {
  const includeInactive = req.query.include_inactive === 'true';
  const rows = db
    .prepare(
      `SELECT * FROM global_options ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY sort_order ASC, id ASC`
    )
    .all() as Record<string, unknown>[];

  res.json({ options: rows.map(serializeOption) });
});

router.post(
  '/',
  authenticate,
  requireRole('administrator', 'gestionar'),
  (req: Request, res: Response) => {
    const parsed = optionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }
    const d = parsed.data;
    if (d.field_type === 'select' && d.options.length === 0) {
      res.status(400).json({ error: 'Pentru tipul "Listă (Select)" trebuie să adăugați cel puțin o valoare.' });
      return;
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO global_options (code, name, field_type, options_json, unit, default_value, is_required, show_in_table, is_active, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.code.toLowerCase(),
          d.name,
          d.field_type,
          JSON.stringify(d.options),
          d.unit,
          d.default_value,
          d.is_required ? 1 : 0,
          d.show_in_table ? 1 : 0,
          d.is_active ? 1 : 0,
          d.sort_order
        );

      const created = db
        .prepare('SELECT * FROM global_options WHERE id = ?')
        .get(info.lastInsertRowid) as Record<string, unknown>;
      res.status(201).json({ option: serializeOption(created) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: `Există deja o opțiune generală cu codul "${d.code}".` });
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
    const existing = db.prepare('SELECT * FROM global_options WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Opțiunea generală nu a fost găsită.' });
      return;
    }

    const parsed = optionSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
      return;
    }

    const d = parsed.data;
    const nextType = d.field_type ?? String(existing.field_type);
    const nextOptions =
      d.options !== undefined ? JSON.stringify(d.options) : String(existing.options_json);

    if (nextType === 'select' && JSON.parse(nextOptions).length === 0) {
      res.status(400).json({ error: 'Pentru tipul "Listă (Select)" trebuie să existe cel puțin o valoare.' });
      return;
    }

    try {
      db.prepare(
        `UPDATE global_options
         SET code = ?, name = ?, field_type = ?, options_json = ?, unit = ?, default_value = ?,
             is_required = ?, show_in_table = ?, is_active = ?, sort_order = ?
         WHERE id = ?`
      ).run(
        d.code ? d.code.toLowerCase() : existing.code,
        d.name ?? existing.name,
        nextType,
        nextOptions,
        d.unit ?? existing.unit,
        d.default_value ?? existing.default_value,
        d.is_required !== undefined ? (d.is_required ? 1 : 0) : existing.is_required,
        d.show_in_table !== undefined ? (d.show_in_table ? 1 : 0) : existing.show_in_table,
        d.is_active !== undefined ? (d.is_active ? 1 : 0) : existing.is_active,
        d.sort_order ?? existing.sort_order,
        id
      );

      const updated = db.prepare('SELECT * FROM global_options WHERE id = ?').get(id) as Record<
        string,
        unknown
      >;
      res.json({ option: serializeOption(updated) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Codul opțiunii este deja utilizat.' });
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
    const existing = db.prepare('SELECT id FROM global_options WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Opțiunea generală nu a fost găsită.' });
      return;
    }
    db.prepare('DELETE FROM global_options WHERE id = ?').run(id);
    res.json({ ok: true, message: 'Opțiunea generală a fost ștearsă.' });
  }
);

export default router;
