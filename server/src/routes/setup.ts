import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { db, getAllSettings } from '../db/database';
import { config } from '../config';
import { authenticate, AuthUser, requireRole, signToken } from '../middleware/auth';
import { formatPasswordPolicyError, validateStrongPassword } from '../utils/password';
import {
  dispatchAccountWelcomeEmail,
  GeneratedAccountEmailResult,
  generateStrongPassword,
} from '../utils/mailer';

const router = Router();

const buildingItemSchema = z.object({
  id: z.number().int().positive().optional(),
  code: z.string().trim().min(1, 'Codul pavilionului este obligatoriu.').max(30),
  name: z.string().trim().min(2, 'Denumirea pavilionului este obligatorie.').max(120),
  address: z.string().trim().max(250).optional().default(''),
  floors: z.string().trim().max(80).optional().default(''),
  manager_name: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
});

const warehouseTypeItemSchema = z.object({
  id: z.number().int().positive().optional(),
  code: z.string().trim().min(1, 'Codul tipului este obligatoriu.').max(30),
  name: z.string().trim().min(2, 'Denumirea tipului este obligatorie.').max(120),
  color_theme: z.enum(['mint', 'sky', 'lavender', 'peach', 'rose', 'slate']).optional().default('sky'),
  description: z.string().trim().max(300).optional().default(''),
});

const responsibleAccountSchema = z.object({
  id: z.number().int().positive().optional(),
  username: z.string().trim().min(3, 'Username-ul trebuie să aibă minim 3 caractere.').max(50),
  full_name: z.string().trim().min(2, 'Numele responsabilului este obligatoriu.').max(120),
  email: z.string().trim().email('Adresa de email este invalidă.'),
  department: z.string().trim().max(120).optional().default(''),
  role: z
    .enum(['administrator', 'gestionar', 'verificator', 'administrator_cladire', 'utilizator'])
    .default('gestionar'),
  building_code: z.string().trim().max(30).optional().default(''),
  warehouse_type_code: z.string().trim().max(30).optional().default(''),
});

const warehouseItemSchema = z.object({
  id: z.number().int().positive().optional(),
  code: z.string().trim().min(1, 'Codul gestiunii este obligatoriu.').max(30),
  name: z.string().trim().min(2, 'Denumirea gestiunii este obligatorie.').max(120),
  building_code: z.string().trim().max(30).optional().default(''),
  warehouse_type_code: z.string().trim().max(30).optional().default(''),
  room_location: z.string().trim().max(160).optional().default(''),
  location: z.string().trim().max(220).optional().default(''),
  manager_name: z.string().trim().max(120).optional().default(''),
  description: z.string().trim().max(500).optional().default(''),
  verifier_usernames: z.array(z.string().trim()).optional().default([]),
});

const completeSetupSchema = z.object({
  institution: z.object({
    institution_name: z.string().trim().min(2, 'Denumirea instituției este obligatorie.').max(160),
    institution_short_name: z.string().trim().max(40).optional().default('StocGest'),
    institution_cui: z.string().trim().max(40).optional().default(''),
    institution_address: z.string().trim().min(2, 'Adresa instituției este obligatorie.').max(250),
    institution_city: z.string().trim().max(100).optional().default(''),
    institution_phone: z.string().trim().max(50).optional().default(''),
    institution_email: z.string().trim().max(120).optional().default(''),
    institution_director: z.string().trim().max(120).optional().default(''),
  }),
  admin_password_change: z
    .object({
      new_password: z.string().min(1, 'Introduceți noua parolă a administratorului.').max(120),
      full_name: z.string().trim().min(2).max(120).optional(),
      email: z.string().trim().email('Email administrator invalid.').optional(),
      department: z.string().trim().max(120).optional(),
    })
    .optional(),
  admin_account: z
    .object({
      username: z.string().trim().min(3, 'Username administrator minim 3 caractere.').max(50),
      full_name: z.string().trim().min(2, 'Numele administratorului este obligatoriu.').max(120),
      email: z.string().trim().email('Email administrator invalid.'),
      department: z.string().trim().max(120).optional().default('Administrare Sistem'),
      password: z.string().min(12, 'Parola administratorului trebuie să aibă minim 12 caractere.').max(120),
    })
    .optional(),
  buildings: z.array(buildingItemSchema).default([]),
  warehouse_types: z.array(warehouseTypeItemSchema).default([]),
  responsibles: z.array(responsibleAccountSchema).default([]),
  warehouses: z.array(warehouseItemSchema).default([]),
  policies: z
    .object({
      barcode_default_format: z.enum(['CODE128', 'EAN13', 'CODE39', 'QR']).optional().default('CODE128'),
      barcode_prefix: z.string().trim().min(1).max(20).optional().default('INST'),
      ean13_prefix: z
        .string()
        .trim()
        .regex(/^\d{3}$/, 'Prefixul EAN-13 trebuie să aibă exact 3 cifre.')
        .optional()
        .default('200'),
      barcode_next_sequence: z.union([z.number(), z.string()]).optional().default(1),
      allow_self_registration: z.boolean().optional().default(true),
      allow_negative_stock: z.boolean().optional().default(false),
    })
    .optional(),
});

function isSetupCompleted(): boolean {
  const row = db
    .prepare("SELECT value FROM institution_settings WHERE key = 'setup_completed'")
    .get() as { value?: string } | undefined;
  return row?.value === 'true';
}

function hasApprovedAdmin(): boolean {
  const row = db
    .prepare("SELECT id FROM users WHERE role = 'administrator' AND status = 'approved' LIMIT 1")
    .get();
  return Boolean(row);
}

function hasPendingAdminPasswordChange(): boolean {
  const row = db
    .prepare(
      "SELECT id FROM users WHERE role = 'administrator' AND status = 'approved' AND must_change_password = 1 LIMIT 1"
    )
    .get();
  return Boolean(row);
}

function getAuthenticatedAdminFromHeader(req: Request): (AuthUser & { must_change_password: boolean }) | null {
  const authHeader = req.headers.authorization;
  const token =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7)
      : (req.cookies?.stocgest_token as string | undefined);
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as unknown as { sub: number | string };
    const u = db
      .prepare(
        'SELECT id, username, email, full_name, department, role, status, must_change_password FROM users WHERE id = ?'
      )
      .get(Number(decoded.sub)) as
      | (Omit<AuthUser, 'must_change_password'> & { must_change_password?: number })
      | undefined;
    if (u && u.status === 'approved' && u.role === 'administrator') {
      return { ...u, must_change_password: Boolean(u.must_change_password) };
    }
    return null;
  } catch {
    return null;
  }
}

function roleDisplayName(role: string): string {
  switch (role) {
    case 'administrator':
      return 'Administrator Sistem';
    case 'gestionar':
      return 'Gestionar';
    case 'verificator':
      return 'Verificator (Comisie inventariere)';
    case 'administrator_cladire':
    case 'utilizator':
      return 'Administrator clădire';
    default:
      return role;
  }
}

// Public: check whether initial platform setup walkthrough is needed
router.get('/status', (_req: Request, res: Response) => {
  const settings = getAllSettings();
  const completed = settings.setup_completed === 'true';
  const hasAdmin = hasApprovedAdmin();
  const adminMustChangePassword = hasPendingAdminPasswordChange();
  const counts = {
    users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
    buildings: (db.prepare('SELECT COUNT(*) as c FROM buildings WHERE is_active = 1').get() as { c: number }).c,
    warehouse_types: (db.prepare('SELECT COUNT(*) as c FROM warehouse_types WHERE is_active = 1').get() as { c: number }).c,
    warehouses: (db.prepare('SELECT COUNT(*) as c FROM warehouses WHERE is_active = 1').get() as { c: number }).c,
    persons: (db.prepare('SELECT COUNT(*) as c FROM persons WHERE is_active = 1').get() as { c: number }).c,
  };

  res.json({
    setup_completed: completed,
    has_admin: hasAdmin,
    admin_must_change_password: adminMustChangePassword,
    institution_name: settings.institution_name || 'StocGest · Gestiune Stocuri',
    counts,
  });
});

// Structure helper for authenticated users (buildings + warehouse_types)
router.get('/structure', authenticate, (_req: Request, res: Response) => {
  const buildings = db
    .prepare(
      `SELECT b.*,
              (SELECT COUNT(*) FROM warehouses w WHERE w.building_id = b.id AND w.is_active = 1) as warehouse_count
       FROM buildings b
       WHERE b.is_active = 1
       ORDER BY b.code ASC`
    )
    .all();

  const warehouse_types = db
    .prepare(
      `SELECT wt.*,
              (SELECT COUNT(*) FROM warehouses w WHERE w.warehouse_type_id = wt.id AND w.is_active = 1) as warehouse_count
       FROM warehouse_types wt
       WHERE wt.is_active = 1
       ORDER BY wt.sort_order ASC, wt.name ASC`
    )
    .all();

  res.json({ buildings, warehouse_types });
});

// Get full configuration for the Installer Walkthrough
router.get('/config', (req: Request, res: Response) => {
  const completed = isSetupCompleted();
  const hasAdmin = hasApprovedAdmin();
  const admin = getAuthenticatedAdminFromHeader(req);

  if ((completed || hasAdmin) && !admin) {
    res.status(403).json({
      error: 'Autentificați-vă ca Administrator pentru a accesa asistentul de configurare.',
    });
    return;
  }

  const settings = getAllSettings();
  const buildings = db
    .prepare('SELECT * FROM buildings WHERE is_active = 1 ORDER BY code ASC')
    .all();
  const warehouse_types = db
    .prepare('SELECT * FROM warehouse_types WHERE is_active = 1 ORDER BY sort_order ASC, name ASC')
    .all();
  const warehouses = db
    .prepare(
      `SELECT w.*, b.code as building_code, b.name as building_name,
              wt.code as warehouse_type_code, wt.name as warehouse_type_name, wt.color_theme as warehouse_type_color
       FROM warehouses w
       LEFT JOIN buildings b ON b.id = w.building_id
       LEFT JOIN warehouse_types wt ON wt.id = w.warehouse_type_id
       WHERE w.is_active = 1
       ORDER BY w.code ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const verifScopes = db
    .prepare(
      `SELECT vws.warehouse_id, u.username
       FROM verifier_warehouse_scopes vws
       JOIN users u ON u.id = vws.user_id`
    )
    .all() as Array<{ warehouse_id: number; username: string }>;

  const whEnriched = warehouses.map((w) => ({
    ...w,
    verifier_usernames: verifScopes
      .filter((s) => s.warehouse_id === w.id)
      .map((s) => s.username),
  }));

  const responsibles = db
    .prepare(
      `SELECT u.id, u.username, u.email, u.full_name, u.department, u.role, u.status,
              b.code as building_code, b.name as building_name,
              wt.code as warehouse_type_code, wt.name as warehouse_type_name
       FROM users u
       LEFT JOIN buildings b ON b.id = u.building_id
       LEFT JOIN warehouse_types wt ON wt.id = u.warehouse_type_id
       WHERE u.status = 'approved'
       ORDER BY CASE u.role
         WHEN 'administrator' THEN 1
         WHEN 'gestionar' THEN 2
         WHEN 'verificator' THEN 3
         ELSE 4
       END, u.full_name ASC`
    )
    .all();

  res.json({
    setup_completed: completed,
    has_admin: hasAdmin,
    admin_must_change_password: admin ? admin.must_change_password : hasPendingAdminPasswordChange(),
    current_admin: admin
      ? {
          id: admin.id,
          username: admin.username,
          full_name: admin.full_name,
          email: admin.email,
          department: admin.department,
        }
      : null,
    settings,
    buildings,
    warehouse_types,
    warehouses: whEnriched,
    responsibles,
  });
});

// Complete / apply Installer Walkthrough atomically
router.post('/complete', async (req: Request, res: Response) => {
  const completed = isSetupCompleted();
  const hasAdmin = hasApprovedAdmin();
  const currentAdmin = getAuthenticatedAdminFromHeader(req);

  if ((completed || hasAdmin) && !currentAdmin) {
    res.status(403).json({
      error: 'Autentificați-vă ca Administrator pentru a aplica configurarea platformei.',
    });
    return;
  }

  const parsed = completeSetupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date de configurare invalide.' });
    return;
  }

  const data = parsed.data;
  if (!hasAdmin && !data.admin_account) {
    res.status(400).json({
      error: 'La instalarea inițială este obligatorie configurarea contului de Administrator principal.',
    });
    return;
  }

  // Enforce strong password on initial admin creation OR mandatory default admin password change
  if (!hasAdmin && data.admin_account) {
    const check = validateStrongPassword(data.admin_account.password);
    if (!check.valid) {
      res.status(400).json({ error: formatPasswordPolicyError(check) });
      return;
    }
  }

  if (currentAdmin?.must_change_password) {
    if (!data.admin_password_change?.new_password) {
      res.status(400).json({
        error:
          'La prima inițializare este obligatorie schimbarea parolei implicite a administratorului (minim 12 caractere, majuscule, minuscule, cifre și caractere speciale).',
      });
      return;
    }
    const check = validateStrongPassword(data.admin_password_change.new_password);
    if (!check.valid) {
      res.status(400).json({ error: formatPasswordPolicyError(check) });
      return;
    }
    if (data.admin_password_change.new_password.toLowerCase() === 'admin') {
      res.status(400).json({ error: 'Noua parolă nu poate fi "admin".' });
      return;
    }
  } else if (data.admin_password_change?.new_password) {
    const check = validateStrongPassword(data.admin_password_change.new_password);
    if (!check.valid) {
      res.status(400).json({ error: formatPasswordPolicyError(check) });
      return;
    }
  }

  let createdAdminToken: string | null = null;
  let createdAdminUser: Record<string, unknown> | null = null;
  const newlyCreatedResponsibles: Array<{
    username: string;
    email: string;
    full_name: string;
    role: string;
    generatedPassword: string;
  }> = [];

  const summary = {
    buildings_saved: 0,
    warehouse_types_saved: 0,
    responsibles_created: 0,
    warehouses_saved: 0,
    verifier_assignments_created: 0,
  };

  try {
    db.transaction(() => {
      // 1. Institution identity & policies
      const upsertSetting = db.prepare(
        'INSERT INTO institution_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      );

      for (const [k, v] of Object.entries(data.institution)) {
        upsertSetting.run(k, String(v ?? '').trim());
      }

      if (data.policies) {
        upsertSetting.run('barcode_default_format', data.policies.barcode_default_format);
        upsertSetting.run('barcode_prefix', data.policies.barcode_prefix.toUpperCase());
        upsertSetting.run('ean13_prefix', data.policies.ean13_prefix);
        const seq = Math.max(1, Number(data.policies.barcode_next_sequence) || 1);
        upsertSetting.run('barcode_next_sequence', String(seq));
        upsertSetting.run('allow_self_registration', data.policies.allow_self_registration ? 'true' : 'false');
        upsertSetting.run('allow_negative_stock', data.policies.allow_negative_stock ? 'true' : 'false');
      }

      // 2. Primary Administrator account creation or mandatory password update
      let actorAdminId: number | null = currentAdmin?.id ?? null;
      if (!hasAdmin && data.admin_account) {
        const a = data.admin_account;
        const hash = bcrypt.hashSync(a.password, 10);
        const info = db
          .prepare(
            `INSERT INTO users (username, email, full_name, department, password_hash, role, requested_role, status, must_change_password, approved_at)
             VALUES (?, ?, ?, ?, ?, 'administrator', 'administrator', 'approved', 0, datetime('now'))`
          )
          .run(a.username, a.email, a.full_name, a.department || 'Administrare Sistem', hash);
        actorAdminId = info.lastInsertRowid as number;
        const adminRow = db
          .prepare(
            'SELECT id, username, email, full_name, department, role, status, must_change_password, created_at FROM users WHERE id = ?'
          )
          .get(actorAdminId) as AuthUser & { created_at: string };
        createdAdminUser = { ...adminRow, must_change_password: false };
        createdAdminToken = signToken(adminRow);
      } else if (currentAdmin && data.admin_password_change?.new_password) {
        const newHash = bcrypt.hashSync(data.admin_password_change.new_password, 10);
        const nextName = data.admin_password_change.full_name?.trim() || currentAdmin.full_name;
        const nextEmail = data.admin_password_change.email?.trim() || currentAdmin.email;
        const nextDept = data.admin_password_change.department?.trim() || currentAdmin.department;
        db.prepare(
          `UPDATE users
           SET password_hash = ?, full_name = ?, email = ?, department = ?, must_change_password = 0, updated_at = datetime('now')
           WHERE id = ?`
        ).run(newHash, nextName, nextEmail, nextDept, currentAdmin.id);
        const updatedRow = db
          .prepare(
            'SELECT id, username, email, full_name, department, role, status, created_at FROM users WHERE id = ?'
          )
          .get(currentAdmin.id) as AuthUser & { created_at: string };
        createdAdminUser = { ...updatedRow, must_change_password: false };
        createdAdminToken = signToken(updatedRow);
      }

      // 3. Buildings (Pavilioane)
      const buildingCodeToId = new Map<string, number>();
      const findBuildingByCode = db.prepare('SELECT id FROM buildings WHERE code = ?');
      const insertBuilding = db.prepare(`
        INSERT INTO buildings (code, name, address, floors, manager_name, notes, is_active)
        VALUES (?, ?, ?, ?, ?, ?, 1)
      `);
      const updateBuilding = db.prepare(`
        UPDATE buildings
        SET code = ?, name = ?, address = ?, floors = ?, manager_name = ?, notes = ?, is_active = 1, updated_at = datetime('now')
        WHERE id = ?
      `);

      for (const b of data.buildings) {
        const codeUp = b.code.toUpperCase();
        const existingById = b.id
          ? (db.prepare('SELECT id FROM buildings WHERE id = ?').get(b.id) as { id: number } | undefined)
          : undefined;
        const existingByCode = findBuildingByCode.get(codeUp) as { id: number } | undefined;
        const targetId = existingById?.id ?? existingByCode?.id;

        if (targetId) {
          updateBuilding.run(codeUp, b.name, b.address, b.floors, b.manager_name, b.notes, targetId);
          buildingCodeToId.set(codeUp, targetId);
        } else {
          const info = insertBuilding.run(codeUp, b.name, b.address, b.floors, b.manager_name, b.notes);
          buildingCodeToId.set(codeUp, info.lastInsertRowid as number);
        }
        summary.buildings_saved++;
      }

      // 4. Warehouse Types (Tipuri de gestiuni)
      const typeCodeToId = new Map<string, number>();
      const findTypeByCode = db.prepare('SELECT id FROM warehouse_types WHERE code = ?');
      const insertType = db.prepare(`
        INSERT INTO warehouse_types (code, name, color_theme, description, is_active, sort_order)
        VALUES (?, ?, ?, ?, 1, ?)
      `);
      const updateType = db.prepare(`
        UPDATE warehouse_types
        SET code = ?, name = ?, color_theme = ?, description = ?, is_active = 1, sort_order = ?
        WHERE id = ?
      `);

      data.warehouse_types.forEach((wt, idx) => {
        const codeUp = wt.code.toUpperCase();
        const existingById = wt.id
          ? (db.prepare('SELECT id FROM warehouse_types WHERE id = ?').get(wt.id) as { id: number } | undefined)
          : undefined;
        const existingByCode = findTypeByCode.get(codeUp) as { id: number } | undefined;
        const targetId = existingById?.id ?? existingByCode?.id;

        if (targetId) {
          updateType.run(codeUp, wt.name, wt.color_theme, wt.description, idx + 1, targetId);
          typeCodeToId.set(codeUp, targetId);
        } else {
          const info = insertType.run(codeUp, wt.name, wt.color_theme, wt.description, idx + 1);
          typeCodeToId.set(codeUp, info.lastInsertRowid as number);
        }
        summary.warehouse_types_saved++;
      });

      // 5. Additional Responsibles (Gestionar -> tip gestiune din pasul 3, Administrator clădire -> pavilion din pasul 2, Verificator)
      // Automatically generates a strong password and queues welcome email for each new account
      const findUser = db.prepare('SELECT id, role FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)');
      const insertResp = db.prepare(`
        INSERT INTO users (
          username, email, full_name, department, password_hash, role, requested_role,
          status, must_change_password, building_id, warehouse_type_id, approved_by, approved_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', 1, ?, ?, ?, datetime('now'))
      `);

      for (const r of data.responsibles) {
        const normalizedRole = r.role === 'utilizator' ? 'administrator_cladire' : r.role;
        const linkedBuildingId =
          normalizedRole === 'administrator_cladire' && r.building_code
            ? buildingCodeToId.get(r.building_code.toUpperCase()) ??
              ((db.prepare('SELECT id FROM buildings WHERE code = ?').get(r.building_code.toUpperCase()) as { id: number } | undefined)?.id ?? null)
            : null;
        const linkedWhTypeId =
          normalizedRole === 'gestionar' && r.warehouse_type_code
            ? typeCodeToId.get(r.warehouse_type_code.toUpperCase()) ??
              ((db.prepare('SELECT id FROM warehouse_types WHERE code = ?').get(r.warehouse_type_code.toUpperCase()) as { id: number } | undefined)?.id ?? null)
            : null;

        // Derive readable department automatically when not filled explicitly
        let resolvedDept = r.department;
        if (!resolvedDept && linkedBuildingId) {
          const bRow = db.prepare('SELECT name FROM buildings WHERE id = ?').get(linkedBuildingId) as { name: string } | undefined;
          if (bRow) resolvedDept = bRow.name;
        } else if (!resolvedDept && linkedWhTypeId) {
          const wtRow = db.prepare('SELECT name FROM warehouse_types WHERE id = ?').get(linkedWhTypeId) as { name: string } | undefined;
          if (wtRow) resolvedDept = wtRow.name;
        }

        if (r.id) {
          db.prepare(
            `UPDATE users
             SET full_name = ?, department = ?, building_id = ?, warehouse_type_id = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(r.full_name, resolvedDept, linkedBuildingId, linkedWhTypeId, r.id);
          continue;
        }

        const exists = findUser.get(r.username, r.email) as { id: number } | undefined;
        if (exists) continue;

        const generatedPassword = generateStrongPassword(14);
        const hash = bcrypt.hashSync(generatedPassword, 10);
        insertResp.run(
          r.username.toLowerCase(),
          r.email.toLowerCase(),
          r.full_name,
          resolvedDept,
          hash,
          normalizedRole,
          normalizedRole,
          linkedBuildingId,
          linkedWhTypeId,
          actorAdminId
        );

        // If Administrator clădire is linked to a building with empty manager_name, auto-fill it
        if (linkedBuildingId) {
          db.prepare(
            "UPDATE buildings SET manager_name = ? WHERE id = ? AND (manager_name IS NULL OR TRIM(manager_name) = '')"
          ).run(r.full_name, linkedBuildingId);
        }

        newlyCreatedResponsibles.push({
          username: r.username.toLowerCase(),
          email: r.email.toLowerCase(),
          full_name: r.full_name,
          role: normalizedRole,
          generatedPassword,
        });
        summary.responsibles_created++;
      }

      // 6. Warehouses linked to Buildings, Types & Responsibles
      const findWhByCode = db.prepare('SELECT id FROM warehouses WHERE code = ?');
      const insertWh = db.prepare(`
        INSERT INTO warehouses (code, name, location, building_id, warehouse_type_id, room_location, manager_name, description, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
      `);
      const updateWh = db.prepare(`
        UPDATE warehouses
        SET code = ?, name = ?, location = ?, building_id = ?, warehouse_type_id = ?, room_location = ?, manager_name = ?, description = ?, is_active = 1, updated_at = datetime('now')
        WHERE id = ?
      `);
      const findVerifierByUsername = db.prepare(
        "SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND role = 'verificator' AND status = 'approved'"
      );
      const insertWhScope = db.prepare(
        'INSERT OR IGNORE INTO verifier_warehouse_scopes (user_id, warehouse_id, assigned_by) VALUES (?, ?, ?)'
      );

      for (const w of data.warehouses) {
        const codeUp = w.code.toUpperCase();
        const bId = w.building_code
          ? buildingCodeToId.get(w.building_code.toUpperCase()) ??
            ((db.prepare('SELECT id FROM buildings WHERE code = ?').get(w.building_code.toUpperCase()) as { id: number } | undefined)?.id ?? null)
          : null;
        const wtId = w.warehouse_type_code
          ? typeCodeToId.get(w.warehouse_type_code.toUpperCase()) ??
            ((db.prepare('SELECT id FROM warehouse_types WHERE code = ?').get(w.warehouse_type_code.toUpperCase()) as { id: number } | undefined)?.id ?? null)
          : null;

        let computedLocation = w.location;
        if (!computedLocation) {
          const bName = bId
            ? (db.prepare('SELECT name FROM buildings WHERE id = ?').get(bId) as { name: string } | undefined)?.name || ''
            : '';
          computedLocation = [bName, w.room_location].filter(Boolean).join(' · ');
        }

        const existingById = w.id
          ? (db.prepare('SELECT id FROM warehouses WHERE id = ?').get(w.id) as { id: number } | undefined)
          : undefined;
        const existingByCode = findWhByCode.get(codeUp) as { id: number } | undefined;
        const targetId = existingById?.id ?? existingByCode?.id;

        let whId: number;
        if (targetId) {
          updateWh.run(
            codeUp,
            w.name,
            computedLocation,
            bId,
            wtId,
            w.room_location,
            w.manager_name,
            w.description,
            targetId
          );
          whId = targetId;
        } else {
          const info = insertWh.run(
            codeUp,
            w.name,
            computedLocation,
            bId,
            wtId,
            w.room_location,
            w.manager_name,
            w.description
          );
          whId = info.lastInsertRowid as number;
        }
        summary.warehouses_saved++;

        if (w.verifier_usernames && w.verifier_usernames.length > 0) {
          for (const uname of w.verifier_usernames) {
            const verif = findVerifierByUsername.get(uname) as { id: number } | undefined;
            if (verif) {
              const r = insertWhScope.run(verif.id, whId, actorAdminId);
              if (r.changes > 0) summary.verifier_assignments_created++;
            }
          }
        }
      }

      // 7. Starter global option 'Categorie' if fresh install
      const optCount = (db.prepare('SELECT COUNT(*) as c FROM global_options').get() as { c: number }).c;
      if (optCount === 0) {
        const categories =
          data.warehouse_types.length > 0
            ? data.warehouse_types.map((t) => t.name)
            : ['IT și Echipamente', 'Birotică și Papetărie', 'Consumabile', 'Obiecte de inventar'];
        db.prepare(`
          INSERT INTO global_options (code, name, field_type, options_json, unit, default_value, is_required, show_in_table, sort_order)
          VALUES ('categorie', 'Categorie', 'select', ?, '', ?, 1, 1, 1)
        `).run(JSON.stringify(categories), categories[0] || '');
      }

      // 8. Mark setup completed
      upsertSetting.run('setup_completed', 'true');
    })();

    // Dispatch automatic welcome emails with generated passwords for newly created responsibles
    const createdAccounts: GeneratedAccountEmailResult[] = [];
    for (const acc of newlyCreatedResponsibles) {
      const delivery = await dispatchAccountWelcomeEmail({
        institutionName: data.institution.institution_name,
        fullName: acc.full_name,
        username: acc.username,
        email: acc.email,
        roleLabel: roleDisplayName(acc.role),
        generatedPassword: acc.generatedPassword,
      });
      createdAccounts.push({
        username: acc.username,
        email: acc.email,
        full_name: acc.full_name,
        role: acc.role,
        generated_password: acc.generatedPassword,
        email_status: delivery.status,
        email_note: delivery.note,
      });
    }

    if (createdAdminToken) {
      res.cookie('stocgest_token', createdAdminToken, {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 12 * 60 * 60 * 1000,
      });
    }

    res.json({
      ok: true,
      message: 'Configurarea platformei StocGest a fost salvată cu succes!',
      summary,
      created_accounts: createdAccounts,
      token: createdAdminToken,
      user: createdAdminUser,
      settings: getAllSettings(),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Eroare la salvarea configurării.';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({
        error: 'Există coduri, username-uri sau adrese de email duplicate în configurare. Verificați unicitatea lor.',
      });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

// Direct CRUD for Pavilioane (Buildings)
router.post('/buildings', authenticate, requireRole('administrator', 'gestionar'), (req: Request, res: Response) => {
  const parsed = buildingItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
    return;
  }
  const b = parsed.data;
  try {
    const info = db
      .prepare(
        `INSERT INTO buildings (code, name, address, floors, manager_name, notes)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(b.code.toUpperCase(), b.name, b.address, b.floors, b.manager_name, b.notes);
    const building = db.prepare('SELECT * FROM buildings WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ building });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('UNIQUE')) {
      res.status(409).json({ error: `Există deja un pavilion cu codul "${b.code.toUpperCase()}".` });
      return;
    }
    throw err;
  }
});

router.put('/buildings/:id', authenticate, requireRole('administrator', 'gestionar'), (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const parsed = buildingItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
    return;
  }
  const b = parsed.data;
  try {
    db.prepare(
      `UPDATE buildings SET code = ?, name = ?, address = ?, floors = ?, manager_name = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(b.code.toUpperCase(), b.name, b.address, b.floors, b.manager_name, b.notes, id);
    const building = db.prepare('SELECT * FROM buildings WHERE id = ?').get(id);
    res.json({ building });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('UNIQUE')) {
      res.status(409).json({ error: 'Codul pavilionului este deja utilizat.' });
      return;
    }
    throw err;
  }
});

router.delete('/buildings/:id', authenticate, requireRole('administrator'), (req: Request, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM buildings WHERE id = ?').run(id);
  res.json({ ok: true });
});

// Direct CRUD for Tipuri de gestiuni (Warehouse Types)
router.post('/warehouse-types', authenticate, requireRole('administrator', 'gestionar'), (req: Request, res: Response) => {
  const parsed = warehouseTypeItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
    return;
  }
  const wt = parsed.data;
  try {
    const info = db
      .prepare(
        `INSERT INTO warehouse_types (code, name, color_theme, description)
         VALUES (?, ?, ?, ?)`
      )
      .run(wt.code.toUpperCase(), wt.name, wt.color_theme, wt.description);
    const warehouse_type = db.prepare('SELECT * FROM warehouse_types WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ warehouse_type });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('UNIQUE')) {
      res.status(409).json({ error: `Există deja un tip de gestiune cu codul "${wt.code.toUpperCase()}".` });
      return;
    }
    throw err;
  }
});

router.put('/warehouse-types/:id', authenticate, requireRole('administrator', 'gestionar'), (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const parsed = warehouseTypeItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
    return;
  }
  const wt = parsed.data;
  try {
    db.prepare(
      `UPDATE warehouse_types SET code = ?, name = ?, color_theme = ?, description = ? WHERE id = ?`
    ).run(wt.code.toUpperCase(), wt.name, wt.color_theme, wt.description, id);
    const warehouse_type = db.prepare('SELECT * FROM warehouse_types WHERE id = ?').get(id);
    res.json({ warehouse_type });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('UNIQUE')) {
      res.status(409).json({ error: 'Codul tipului de gestiune este deja utilizat.' });
      return;
    }
    throw err;
  }
});

router.delete('/warehouse-types/:id', authenticate, requireRole('administrator'), (req: Request, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM warehouse_types WHERE id = ?').run(id);
  res.json({ ok: true });
});

export default router;
