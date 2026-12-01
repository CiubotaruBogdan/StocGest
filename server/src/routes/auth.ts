import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db, getAllSettings, getSetting } from '../db/database';
import { authenticate, requireRole, signToken, AuthUser, UserRole } from '../middleware/auth';

const router = Router();

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Introduceți numele de utilizator sau emailul.'),
  password: z.string().min(1, 'Introduceți parola.'),
});

const registerSchema = z.object({
  full_name: z.string().trim().min(3, 'Numele complet trebuie să aibă cel puțin 3 caractere.'),
  username: z
    .string()
    .trim()
    .min(3, 'Numele de utilizator trebuie să aibă cel puțin 3 caractere.')
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Utilizatorul poate conține doar litere, cifre, punct, cratimă sau underscore.'),
  email: z.string().trim().email('Adresa de email nu este validă.'),
  department: z.string().trim().max(120).optional().default(''),
  requested_role: z.enum(['utilizator', 'gestionar', 'verificator']).default('utilizator'),
  password: z.string().min(6, 'Parola trebuie să aibă cel puțin 6 caractere.'),
});

const adminCreateUserSchema = z.object({
  full_name: z.string().trim().min(3, 'Numele complet este obligatoriu.'),
  username: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Format username invalid.'),
  email: z.string().trim().email('Email invalid.'),
  department: z.string().trim().max(120).optional().default(''),
  role: z.enum(['administrator', 'gestionar', 'verificator', 'utilizator']).default('utilizator'),
  password: z.string().min(6, 'Parola trebuie să aibă cel puțin 6 caractere.'),
});

const adminUpdateUserSchema = z.object({
  full_name: z.string().trim().min(3).optional(),
  email: z.string().trim().email().optional(),
  department: z.string().trim().max(120).optional(),
  role: z.enum(['administrator', 'gestionar', 'verificator', 'utilizator']).optional(),
  status: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
  rejection_reason: z.string().trim().max(300).optional(),
  new_password: z.string().min(6).optional(),
});

// Public status for login page (institution name + whether self-registration is open)
router.get('/public-info', (_req: Request, res: Response) => {
  res.json({
    institution_name: getSetting('institution_name', 'StocGest — Sistem Gestiune Stocuri'),
    allow_self_registration: getSetting('allow_self_registration', 'true') === 'true',
  });
});

// Login
router.post('/login', (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
    return;
  }

  const { username, password } = parsed.data;
  const user = db
    .prepare(
      `SELECT id, username, email, full_name, department, password_hash, role, status, rejection_reason
       FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)`
    )
    .get(username, username) as
    | (AuthUser & { password_hash: string; rejection_reason: string })
    | undefined;

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    res.status(401).json({ error: 'Utilizator sau parolă incorectă.' });
    return;
  }

  if (user.status === 'pending') {
    res.status(403).json({
      code: 'ACCOUNT_PENDING',
      error: 'Contul tău este în așteptarea aprobării de către un Administrator. Vei putea accesa aplicația imediat după aprobare.',
    });
    return;
  }

  if (user.status === 'rejected') {
    res.status(403).json({
      code: 'ACCOUNT_REJECTED',
      error: user.rejection_reason
        ? `Cererea ta de cont a fost respinsă. Motiv: ${user.rejection_reason}`
        : 'Cererea ta de cont a fost respinsă de Administrator.',
    });
    return;
  }

  if (user.status === 'suspended') {
    res.status(403).json({
      code: 'ACCOUNT_SUSPENDED',
      error: 'Contul tău este suspendat. Contactează Administratorul sistemului.',
    });
    return;
  }

  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);

  const authUser: AuthUser = {
    id: user.id,
    username: user.username,
    email: user.email,
    full_name: user.full_name,
    department: user.department,
    role: user.role,
    status: user.status,
  };

  const token = signToken(authUser);
  res.cookie('stocgest_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 12 * 60 * 60 * 1000,
  });

  res.json({ token, user: authUser });
});

// Self-registration (requires Administrator approval!)
router.post('/register', (req: Request, res: Response) => {
  if (getSetting('allow_self_registration', 'true') !== 'true') {
    res.status(403).json({
      error: 'Înregistrarea automată este dezactivată. Contactează Administratorul pentru crearea unui cont.',
    });
    return;
  }

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date de înregistrare invalide.' });
    return;
  }

  const { full_name, username, email, department, requested_role, password } = parsed.data;

  const existing = db
    .prepare('SELECT id, username, email FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)')
    .get(username, email) as { id: number; username: string; email: string } | undefined;

  if (existing) {
    res.status(409).json({
      error:
        existing.username.toLowerCase() === username.toLowerCase()
          ? 'Acest nume de utilizator este deja folosit.'
          : 'Această adresă de email este deja înregistrată.',
    });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare(
      `INSERT INTO users (username, email, full_name, department, password_hash, role, requested_role, status)
       VALUES (?, ?, ?, ?, ?, 'utilizator', ?, 'pending')`
    )
    .run(username.toLowerCase(), email.toLowerCase(), full_name, department, hash, requested_role);

  res.status(201).json({
    id: info.lastInsertRowid,
    status: 'pending',
    message:
      'Cererea de înregistrare a fost trimisă cu succes! Un Administrator trebuie să aprobe contul înainte să te poți autentifica.',
  });
});

router.post('/logout', (_req: Request, res: Response) => {
  res.clearCookie('stocgest_token');
  res.json({ ok: true });
});

router.get('/me', authenticate, (req: Request, res: Response) => {
  const pendingUsersCount =
    req.user?.role === 'administrator'
      ? (db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'pending'").get() as { c: number }).c
      : 0;

  res.json({
    user: req.user,
    pendingUsersCount,
    settings: getAllSettings(),
  });
});

router.put('/password', authenticate, (req: Request, res: Response) => {
  const schema = z.object({
    current_password: z.string().min(1),
    new_password: z.string().min(6, 'Parola nouă trebuie să aibă cel puțin 6 caractere.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
    return;
  }

  const row = db
    .prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { password_hash: string };

  if (!bcrypt.compareSync(parsed.data.current_password, row.password_hash)) {
    res.status(400).json({ error: 'Parola curentă este incorectă.' });
    return;
  }

  const newHash = bcrypt.hashSync(parsed.data.new_password, 10);
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
    newHash,
    req.user!.id
  );
  res.json({ ok: true, message: 'Parola a fost actualizată.' });
});

// ================= ADMIN USER & APPROVAL MANAGEMENT =================

router.get('/users', authenticate, requireRole('administrator'), (req: Request, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  let query = `
    SELECT u.id, u.username, u.email, u.full_name, u.department, u.role, u.requested_role,
           u.status, u.rejection_reason, u.approved_at, u.last_login_at, u.created_at,
           a.full_name as approved_by_name
    FROM users u
    LEFT JOIN users a ON a.id = u.approved_by
  `;
  const params: string[] = [];
  if (status && status !== 'all') {
    query += ' WHERE u.status = ?';
    params.push(status);
  }
  query += " ORDER BY CASE u.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 WHEN 'suspended' THEN 2 ELSE 3 END, u.created_at DESC";

  const users = db.prepare(query).all(...params);
  res.json({ users });
});

router.post('/users', authenticate, requireRole('administrator'), (req: Request, res: Response) => {
  const parsed = adminCreateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
    return;
  }

  const { full_name, username, email, department, role, password } = parsed.data;
  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)')
    .get(username, email);
  if (existing) {
    res.status(409).json({ error: 'Există deja un cont cu acest username sau email.' });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare(
      `INSERT INTO users (username, email, full_name, department, password_hash, role, requested_role, status, approved_by, approved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, datetime('now'))`
    )
    .run(username.toLowerCase(), email.toLowerCase(), full_name, department, hash, role, role, req.user!.id);

  res.status(201).json({ id: info.lastInsertRowid, message: 'Utilizator creat și aprobat cu succes.' });
});

router.post('/users/:id/approve', authenticate, requireRole('administrator'), (req: Request, res: Response) => {
  const userId = Number(req.params.id);
  const target = db.prepare('SELECT id, requested_role, status FROM users WHERE id = ?').get(userId) as
    | { id: number; requested_role: UserRole; status: string }
    | undefined;

  if (!target) {
    res.status(404).json({ error: 'Utilizatorul nu a fost găsit.' });
    return;
  }

  const roleSchema = z.object({
    role: z.enum(['administrator', 'gestionar', 'verificator', 'utilizator']).optional(),
  });
  const parsed = roleSchema.safeParse(req.body || {});
  const assignedRole: UserRole =
    parsed.success && parsed.data.role ? parsed.data.role : target.requested_role || 'utilizator';

  db.prepare(
    `UPDATE users
     SET status = 'approved', role = ?, rejection_reason = '', approved_by = ?, approved_at = datetime('now'), updated_at = datetime('now')
     WHERE id = ?`
  ).run(assignedRole, req.user!.id, userId);

  res.json({ ok: true, message: `Contul a fost aprobat cu rolul "${assignedRole}".` });
});

router.post('/users/:id/reject', authenticate, requireRole('administrator'), (req: Request, res: Response) => {
  const userId = Number(req.params.id);
  if (userId === req.user!.id) {
    res.status(400).json({ error: 'Nu îți poți respinge propriul cont.' });
    return;
  }
  const target = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!target) {
    res.status(404).json({ error: 'Utilizatorul nu a fost găsit.' });
    return;
  }

  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
  db.prepare(
    `UPDATE users
     SET status = 'rejected', rejection_reason = ?, approved_by = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(reason, req.user!.id, userId);

  res.json({ ok: true, message: 'Cererea de cont a fost respinsă.' });
});

router.put('/users/:id', authenticate, requireRole('administrator'), (req: Request, res: Response) => {
  const userId = Number(req.params.id);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | (AuthUser & { rejection_reason: string })
    | undefined;

  if (!target) {
    res.status(404).json({ error: 'Utilizatorul nu a fost găsit.' });
    return;
  }

  const parsed = adminUpdateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
    return;
  }

  const data = parsed.data;

  // Prevent removing/suspending the last active administrator
  if (
    target.role === 'administrator' &&
    ((data.role && data.role !== 'administrator') || (data.status && data.status !== 'approved'))
  ) {
    const adminCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'administrator' AND status = 'approved'")
        .get() as { c: number }
    ).c;
    if (adminCount <= 1) {
      res.status(400).json({
        error: 'Nu poți modifica rolul sau suspenda singurul Administrator activ din sistem.',
      });
      return;
    }
  }

  const nextFullName = data.full_name ?? target.full_name;
  const nextEmail = data.email ? data.email.toLowerCase() : target.email;
  const nextDept = data.department ?? target.department;
  const nextRole = data.role ?? target.role;
  const nextStatus = data.status ?? target.status;
  const nextReason = data.rejection_reason ?? target.rejection_reason;

  try {
    db.prepare(
      `UPDATE users
       SET full_name = ?, email = ?, department = ?, role = ?, status = ?, rejection_reason = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextFullName, nextEmail, nextDept, nextRole, nextStatus, nextReason, userId);

    if (data.new_password) {
      const hash = bcrypt.hashSync(data.new_password, 10);
      db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
        hash,
        userId
      );
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'Emailul este deja utilizat de alt cont.' });
      return;
    }
    throw err;
  }

  res.json({ ok: true, message: 'Utilizator actualizat.' });
});

router.delete('/users/:id', authenticate, requireRole('administrator'), (req: Request, res: Response) => {
  const userId = Number(req.params.id);
  if (userId === req.user!.id) {
    res.status(400).json({ error: 'Nu îți poți șterge propriul cont.' });
    return;
  }
  const target = db.prepare('SELECT id, role, status FROM users WHERE id = ?').get(userId) as
    | { id: number; role: UserRole; status: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Utilizatorul nu a fost găsit.' });
    return;
  }
  if (target.role === 'administrator' && target.status === 'approved') {
    const adminCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'administrator' AND status = 'approved'")
        .get() as { c: number }
    ).c;
    if (adminCount <= 1) {
      res.status(400).json({ error: 'Nu poți șterge singurul Administrator activ.' });
      return;
    }
  }

  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  res.json({ ok: true, message: 'Utilizator șters.' });
});

export default router;
