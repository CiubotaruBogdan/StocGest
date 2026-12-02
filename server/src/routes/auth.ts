import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { z } from 'zod';
import { db, getAllSettings, getSetting } from '../db/database';
import { authenticate, requireRole, signToken, AuthUser, UserRole } from '../middleware/auth';
import { formatPasswordPolicyError, validateStrongPassword } from '../utils/password';
import {
  sendTransactionalEmail,
  buildTransactionalEmailHtml,
  createNotificationForUsers,
} from '../utils/mailAndNotify';

const router = Router();

const roleEnum = z.enum([
  'administrator',
  'gestionar',
  'verificator',
  'administrator_cladire',
  'contabil',
  'comandant',
  'utilizator',
]);
const selfRegisterRoleEnum = z.enum([
  'administrator_cladire',
  'utilizator',
  'gestionar',
  'verificator',
  'contabil',
  'comandant',
]);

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
  requested_role: selfRegisterRoleEnum.default('administrator_cladire'),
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
  role: roleEnum.default('administrator_cladire'),
  password: z.string().min(6, 'Parola trebuie să aibă cel puțin 6 caractere.'),
  must_change_password: z.boolean().optional().default(false),
  building_id: z.number().int().positive().nullable().optional(),
  warehouse_type_id: z.number().int().positive().nullable().optional(),
  send_email: z.boolean().optional().default(true),
});

const adminUpdateUserSchema = z.object({
  full_name: z.string().trim().min(3).optional(),
  username: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Format username invalid.')
    .optional(),
  email: z.string().trim().email().optional(),
  department: z.string().trim().max(120).optional(),
  role: roleEnum.optional(),
  status: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
  rejection_reason: z.string().trim().max(300).optional(),
  new_password: z.string().min(6).optional(),
  must_change_password: z.boolean().optional(),
  building_id: z.number().int().positive().nullable().optional(),
  warehouse_type_id: z.number().int().positive().nullable().optional(),
  send_email: z.boolean().optional().default(true),
});

function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const special = '!@#$%^&*_-+=';
  const all = upper + lower + digits + special;
  const pick = (chars: string) => chars[crypto.randomInt(0, chars.length)];
  const arr = [pick(upper), pick(lower), pick(digits), pick(special)];
  while (arr.length < length) arr.push(pick(all));
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.join('');
}

// Public status for login page (institution name + whether self-registration is open)
router.get('/public-info', (_req: Request, res: Response) => {
  const setupCompleted = getSetting('setup_completed', 'false') === 'true';
  res.json({
    institution_name: getSetting('institution_name', 'StocGest · Sistem Gestiune Stocuri'),
    allow_self_registration: setupCompleted && getSetting('allow_self_registration', 'true') === 'true',
    setup_completed: setupCompleted,
    smtp_enabled: getSetting('smtp_enabled', 'false') === 'true' && Boolean(getSetting('smtp_host', '').trim()),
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
      `SELECT id, username, email, full_name, department, password_hash, role, status, must_change_password, building_id, warehouse_type_id, rejection_reason
       FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)`
    )
    .get(username, username) as
    | (Omit<AuthUser, 'must_change_password'> & {
        password_hash: string;
        rejection_reason: string;
        must_change_password: number;
      })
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
    role: user.role === 'utilizator' ? 'administrator_cladire' : user.role,
    status: user.status,
    must_change_password: Boolean(user.must_change_password),
    building_id: user.building_id ?? null,
    warehouse_type_id: user.warehouse_type_id ?? null,
  };

  const token = signToken(authUser);
  req.user = authUser;
  res.cookie('stocgest_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 12 * 60 * 60 * 1000,
  });

  res.json({ token, user: authUser });
});

// Self-registration (requires Administrator approval!)
router.post('/register', async (req: Request, res: Response) => {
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
  const normalizedReqRole = requested_role === 'utilizator' ? 'administrator_cladire' : requested_role;
  const info = db
    .prepare(
      `INSERT INTO users (username, email, full_name, department, password_hash, role, requested_role, status)
       VALUES (?, ?, ?, ?, ?, 'administrator_cladire', ?, 'pending')`
    )
    .run(username.toLowerCase(), email.toLowerCase(), full_name, department, hash, normalizedReqRole);

  const instName = getSetting('institution_name', 'StocGest');
  await createNotificationForUsers({
    roles: ['administrator'],
    category: 'user_approvals',
    severity: 'warning',
    title: `Cerere nouă de cont: ${full_name}`,
    message: `Utilizatorul ${username.toLowerCase()} (${email.toLowerCase()}) solicită rolul "${normalizedReqRole}".`,
    link: '/users',
  });

  await sendTransactionalEmail({
    to: email.toLowerCase(),
    subject: '[StocGest] Cerere de înregistrare înregistrată',
    text: `Bună ziua, ${full_name},\n\nCererea dumneavoastră de creare a contului (${username.toLowerCase()}) în platforma StocGest (${instName}) a fost înregistrată și transmisă spre aprobare administratorului.`,
    html: buildTransactionalEmailHtml({
      institutionName: instName,
      heading: 'Cerere de cont înregistrată',
      recipientName: full_name,
      paragraphs: [
        'Cererea dumneavoastră de creare a contului a fost înregistrată în platforma StocGest și așteaptă aprobarea unui administrator.',
      ],
      highlightBox: [
        { label: 'Utilizator', value: username.toLowerCase() },
        { label: 'Rol solicitat', value: normalizedReqRole },
        { label: 'Status', value: 'În așteptare aprobare' },
      ],
    }),
    template: 'register_pending',
  });

  res.status(201).json({
    id: info.lastInsertRowid,
    status: 'pending',
    message:
      'Cererea de înregistrare a fost trimisă cu succes! Un Administrator trebuie să aprobe contul înainte să te poți autentifica.',
  });
});

router.post('/forgot-password', async (req: Request, res: Response) => {
  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
  if (!identifier) {
    res.status(400).json({ error: 'Introduceți numele de utilizator sau adresa de email.' });
    return;
  }

  const smtpEnabled = getSetting('smtp_enabled', 'false') === 'true' && Boolean(getSetting('smtp_host', '').trim());
  if (!smtpEnabled) {
    res.status(400).json({
      error: 'Serviciul SMTP nu este activat pe această instanță. Contactați administratorul pentru resetarea parolei.',
    });
    return;
  }

  const user = db
    .prepare(
      `SELECT id, username, email, full_name, status
       FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)`
    )
    .get(identifier, identifier) as
    | { id: number; username: string; email: string; full_name: string; status: string }
    | undefined;

  if (!user || user.status !== 'approved') {
    res.json({
      ok: true,
      message: 'Dacă există un cont activ asociat, am trimis codul de resetare a parolei pe adresa de email configurată.',
    });
    return;
  }

  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  const tokenHash = crypto.createHash('sha256').update(code).digest('hex');
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(user.id);
  db.prepare(
    'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)'
  ).run(user.id, tokenHash, expiresAt);

  const instName = getSetting('institution_name', 'StocGest');
  const mailRes = await sendTransactionalEmail({
    to: user.email,
    subject: '[StocGest] Cod de resetare a parolei',
    text: `Bună ziua, ${user.full_name},\n\nA fost solicitată resetarea parolei pentru contul ${user.username}.\nCod de resetare (valabil 30 minute): ${code}`,
    html: buildTransactionalEmailHtml({
      institutionName: instName,
      heading: 'Resetare parolă',
      recipientName: user.full_name,
      paragraphs: [
        'A fost inițiată o cerere de resetare a parolei pentru contul dumneavoastră StocGest.',
        'Introduceți codul de mai jos în ecranul de autentificare în următoarele 30 de minute.',
      ],
      highlightBox: [
        { label: 'Cont utilizator', value: user.username },
        { label: 'Cod resetare (valabil 30 min)', value: code },
      ],
    }),
    template: 'forgot_password',
  });

  if (!mailRes.sent) {
    res.status(502).json({ error: `Nu s-a putut transmite emailul de resetare: ${mailRes.message}` });
    return;
  }

  res.json({
    ok: true,
    message: 'Codul de resetare (valabil 30 minute) a fost transmis pe adresa de email a contului.',
  });
});

router.post('/reset-password-token', (req: Request, res: Response) => {
  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';

  if (!identifier || !code || !newPassword) {
    res.status(400).json({ error: 'Completați utilizatorul/emailul, codul de resetare și noua parolă.' });
    return;
  }

  const policy = validateStrongPassword(newPassword);
  if (!policy.valid) {
    res.status(400).json({ error: formatPasswordPolicyError(policy) });
    return;
  }

  const user = db
    .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)')
    .get(identifier, identifier) as { id: number } | undefined;

  if (!user) {
    res.status(400).json({ error: 'Cod de resetare invalid sau expirat.' });
    return;
  }

  const tokenHash = crypto.createHash('sha256').update(code).digest('hex');
  const tokenRow = db
    .prepare(
      `SELECT id, expires_at FROM password_reset_tokens
       WHERE user_id = ? AND token_hash = ? AND used_at IS NULL
       ORDER BY id DESC LIMIT 1`
    )
    .get(user.id, tokenHash) as { id: number; expires_at: string } | undefined;

  if (!tokenRow || new Date(tokenRow.expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'Cod de resetare invalid sau expirat.' });
    return;
  }

  const hash = bcrypt.hashSync(newPassword, 10);
  db.transaction(() => {
    db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = datetime('now') WHERE id = ?").run(
      hash,
      user.id
    );
    db.prepare("UPDATE password_reset_tokens SET used_at = datetime('now') WHERE id = ?").run(tokenRow.id);
  })();

  res.json({ ok: true, message: 'Parola a fost resetată cu succes. Vă puteți autentifica acum.' });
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
    new_password: z.string().min(1, 'Introduceți noua parolă.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
    return;
  }

  const policy = validateStrongPassword(parsed.data.new_password);
  if (!policy.valid) {
    res.status(400).json({ error: formatPasswordPolicyError(policy) });
    return;
  }

  const row = db
    .prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { password_hash: string };

  if (!bcrypt.compareSync(parsed.data.current_password, row.password_hash)) {
    res.status(400).json({ error: 'Parola curentă este incorectă.' });
    return;
  }

  if (bcrypt.compareSync(parsed.data.new_password, row.password_hash)) {
    res.status(400).json({ error: 'Parola nouă trebuie să fie diferită de parola curentă.' });
    return;
  }

  const newHash = bcrypt.hashSync(parsed.data.new_password, 10);
  db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = datetime('now') WHERE id = ?").run(
    newHash,
    req.user!.id
  );
  res.json({ ok: true, message: 'Parola a fost actualizată cu succes.' });
});

// ================= ADMIN USER & APPROVAL MANAGEMENT =================

router.get('/users', authenticate, requireRole('administrator'), (req: Request, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  let query = `
    SELECT u.id, u.username, u.email, u.full_name, u.department, u.role, u.requested_role,
           u.status, u.must_change_password, u.building_id, u.warehouse_type_id,
           u.rejection_reason, u.approved_at, u.last_login_at, u.created_at,
           a.full_name as approved_by_name,
           b.name as building_name, b.code as building_code,
           wt.name as warehouse_type_name, wt.code as warehouse_type_code
    FROM users u
    LEFT JOIN users a ON a.id = u.approved_by
    LEFT JOIN buildings b ON b.id = u.building_id
    LEFT JOIN warehouse_types wt ON wt.id = u.warehouse_type_id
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

router.post('/users', authenticate, requireRole('administrator'), async (req: Request, res: Response) => {
  const parsed = adminCreateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Date invalide.' });
    return;
  }

  const { full_name, username, email, department, role, password } = parsed.data;
  const normalizedRole = role === 'utilizator' ? 'administrator_cladire' : role;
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
      `INSERT INTO users (username, email, full_name, department, password_hash, role, requested_role, status, must_change_password, building_id, warehouse_type_id, approved_by, approved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, datetime('now'))`
    )
    .run(
      username.toLowerCase(),
      email.toLowerCase(),
      full_name,
      department,
      hash,
      normalizedRole,
      normalizedRole,
      parsed.data.must_change_password ? 1 : 0,
      parsed.data.building_id ?? null,
      parsed.data.warehouse_type_id ?? null,
      req.user!.id
    );

  const newUserId = Number(info.lastInsertRowid);
  const instName = getSetting('institution_name', 'StocGest');
  const appUrl = getSetting('app_public_url', '');
  let emailStatus: string | undefined;

  if (parsed.data.send_email !== false) {
    const mailRes = await sendTransactionalEmail({
      to: email.toLowerCase(),
      subject: `[StocGest] Cont nou creat (${instName})`,
      text: `Bună ziua, ${full_name},\n\nV-a fost creat un cont în platforma StocGest (${instName}).\nUtilizator: ${username.toLowerCase()}\nParolă inițială: ${password}\nRol: ${normalizedRole}${appUrl ? `\nAdresă platformă: ${appUrl}` : ''}`,
      html: buildTransactionalEmailHtml({
        institutionName: instName,
        heading: 'Cont nou creat în StocGest',
        recipientName: full_name,
        paragraphs: [
          'Administratorul platformei v-a creat un cont activ în sistemul de gestiune a stocurilor StocGest.',
          parsed.data.must_change_password
            ? 'La prima autentificare vi se va solicita setarea unei parole personale noi (minim 12 caractere).'
            : 'Vă puteți autentifica imediat folosind datele de mai jos.',
        ],
        highlightBox: [
          { label: 'Utilizator', value: username.toLowerCase() },
          { label: 'Parolă inițială', value: password },
          { label: 'Rol atribuit', value: normalizedRole },
          ...(appUrl ? [{ label: 'Adresă acces', value: appUrl }] : []),
        ],
      }),
      template: 'account_created',
    });
    emailStatus = mailRes.message;
  }

  await createNotificationForUsers({
    userIds: [newUserId],
    category: 'security_account',
    severity: 'success',
    title: 'Bine ai venit în StocGest',
    message: `Contul tău a fost creat de ${req.user!.full_name} cu rolul "${normalizedRole}".`,
    link: '/settings',
  });

  res.status(201).json({
    id: newUserId,
    email_status: emailStatus,
    message: 'Utilizator creat și aprobat cu succes.',
  });
});

router.post('/users/:id/approve', authenticate, requireRole('administrator'), async (req: Request, res: Response) => {
  const userId = Number(req.params.id);
  const target = db.prepare('SELECT id, username, email, full_name, requested_role, status FROM users WHERE id = ?').get(userId) as
    | { id: number; username: string; email: string; full_name: string; requested_role: UserRole; status: string }
    | undefined;

  if (!target) {
    res.status(404).json({ error: 'Utilizatorul nu a fost găsit.' });
    return;
  }

  const roleSchema = z.object({
    role: roleEnum.optional(),
  });
  const parsed = roleSchema.safeParse(req.body || {});
  const rawRole: UserRole =
    parsed.success && parsed.data.role ? parsed.data.role : target.requested_role || 'administrator_cladire';
  const assignedRole: UserRole = rawRole === 'utilizator' ? 'administrator_cladire' : rawRole;

  db.prepare(
    `UPDATE users
     SET status = 'approved', role = ?, rejection_reason = '', approved_by = ?, approved_at = datetime('now'), updated_at = datetime('now')
     WHERE id = ?`
  ).run(assignedRole, req.user!.id, userId);

  const instName = getSetting('institution_name', 'StocGest');
  const appUrl = getSetting('app_public_url', '');
  await sendTransactionalEmail({
    to: target.email,
    subject: `[StocGest] Cont aprobat (${instName})`,
    text: `Bună ziua, ${target.full_name},\n\nContul dumneavoastră (${target.username}) în StocGest a fost aprobat cu rolul "${assignedRole}".${appUrl ? `\nAcces platformă: ${appUrl}` : ''}`,
    html: buildTransactionalEmailHtml({
      institutionName: instName,
      heading: 'Contul dumneavoastră a fost aprobat',
      recipientName: target.full_name,
      paragraphs: [
        'Cererea de înregistrare a fost aprobată de administrator. Vă puteți autentifica în platforma StocGest.',
      ],
      highlightBox: [
        { label: 'Utilizator', value: target.username },
        { label: 'Rol aprobat', value: assignedRole },
        ...(appUrl ? [{ label: 'Adresă acces', value: appUrl }] : []),
      ],
    }),
    template: 'account_approved',
  });

  await createNotificationForUsers({
    userIds: [userId],
    category: 'security_account',
    severity: 'success',
    title: 'Cont aprobat',
    message: `Contul tău a fost aprobat de ${req.user!.full_name} cu rolul "${assignedRole}".`,
    link: '/',
  });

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

router.put('/users/:id', authenticate, requireRole('administrator'), async (req: Request, res: Response) => {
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
  const nextUsername = data.username ? data.username.toLowerCase() : target.username;
  const nextEmail = data.email ? data.email.toLowerCase() : target.email;
  const nextDept = data.department ?? target.department;
  const rawNextRole = data.role ?? target.role;
  const nextRole = rawNextRole === 'utilizator' ? 'administrator_cladire' : rawNextRole;
  const nextStatus = data.status ?? target.status;
  const nextReason = data.rejection_reason ?? target.rejection_reason;
  const nextBuildingId = data.building_id !== undefined ? data.building_id : (target.building_id ?? null);
  const nextWhTypeId = data.warehouse_type_id !== undefined ? data.warehouse_type_id : (target.warehouse_type_id ?? null);

  try {
    db.prepare(
      `UPDATE users
       SET full_name = ?, username = ?, email = ?, department = ?, role = ?, status = ?, rejection_reason = ?, building_id = ?, warehouse_type_id = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextFullName, nextUsername, nextEmail, nextDept, nextRole, nextStatus, nextReason, nextBuildingId, nextWhTypeId, userId);

    if (data.new_password) {
      const hash = bcrypt.hashSync(data.new_password, 10);
      db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
        hash,
        userId
      );
    }
    if (data.must_change_password !== undefined) {
      db.prepare("UPDATE users SET must_change_password = ?, updated_at = datetime('now') WHERE id = ?").run(
        data.must_change_password ? 1 : 0,
        userId
      );
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'Numele de utilizator sau emailul este deja utilizat de alt cont.' });
      return;
    }
    throw err;
  }

  let emailStatus: string | undefined;
  if (data.new_password && data.send_email !== false) {
    const instName = getSetting('institution_name', 'StocGest');
    const mailRes = await sendTransactionalEmail({
      to: nextEmail,
      subject: '[StocGest] Parola contului a fost actualizată',
      text: `Bună ziua, ${nextFullName},\n\nAdministratorul a resetat parola contului dumneavoastră (${nextUsername}) în StocGest.\nNoua parolă temporară: ${data.new_password}`,
      html: buildTransactionalEmailHtml({
        institutionName: instName,
        heading: 'Parolă actualizată de administrator',
        recipientName: nextFullName,
        paragraphs: [
          'Administratorul platformei a resetat parola contului dumneavoastră StocGest.',
          data.must_change_password
            ? 'La următoarea autentificare va trebui să introduceți o parolă personală nouă.'
            : 'Vă puteți autentifica cu parola indicată mai jos.',
        ],
        highlightBox: [
          { label: 'Utilizator', value: nextUsername },
          { label: 'Parolă nouă', value: data.new_password },
        ],
      }),
      template: 'admin_password_reset',
    });
    emailStatus = mailRes.message;
  }

  await createNotificationForUsers({
    userIds: [userId],
    category: 'security_account',
    severity: 'info',
    title: data.new_password ? 'Parola și detaliile contului au fost actualizate' : 'Detaliile contului au fost actualizate',
    message: `Administratorul ${req.user!.full_name} a actualizat profilul tău (rol: ${nextRole}).`,
    link: '/settings',
  });

  res.json({ ok: true, email_status: emailStatus, message: 'Utilizator actualizat cu succes.' });
});

router.post('/users/:id/reset-password', authenticate, requireRole('administrator'), async (req: Request, res: Response) => {
  const userId = Number(req.params.id);
  const target = db.prepare('SELECT id, username, email, full_name FROM users WHERE id = ?').get(userId) as
    | { id: number; username: string; email: string; full_name: string }
    | undefined;

  if (!target) {
    res.status(404).json({ error: 'Utilizatorul nu a fost găsit.' });
    return;
  }

  const autoGenerate = Boolean(req.body?.auto_generate);
  const rawPassword = autoGenerate ? generateStrongPassword(14) : String(req.body?.new_password || '');
  const mustChange = req.body?.must_change_password !== false;
  const sendEmail = req.body?.send_email !== false;

  if (!autoGenerate) {
    const policy = validateStrongPassword(rawPassword);
    if (!policy.valid) {
      res.status(400).json({ error: formatPasswordPolicyError(policy) });
      return;
    }
  }

  const hash = bcrypt.hashSync(rawPassword, 10);
  db.prepare(
    "UPDATE users SET password_hash = ?, must_change_password = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(hash, mustChange ? 1 : 0, userId);

  const instName = getSetting('institution_name', 'StocGest');
  let emailResult = null;
  if (sendEmail && target.email) {
    emailResult = await sendTransactionalEmail({
      to: target.email,
      subject: `[StocGest] Resetare parolă cont (${target.username})`,
      text: `Bună ziua, ${target.full_name},\n\nParola contului dumneavoastră (${target.username}) din platforma StocGest a fost resetată de administrator.\nParolă nouă: ${rawPassword}`,
      html: buildTransactionalEmailHtml({
        institutionName: instName,
        heading: 'Parolă resetată de administrator',
        recipientName: target.full_name,
        paragraphs: ['Administratorul platformei StocGest a resetat parola contului dumneavoastră.'],
        highlightBox: [
          { label: 'Utilizator', value: target.username },
          { label: 'Parolă nouă', value: rawPassword },
          { label: 'Schimbare obligatorie la login', value: mustChange ? 'Da' : 'Nu' },
        ],
      }),
      template: 'admin_password_reset',
    });
  }

  await createNotificationForUsers({
    userIds: [userId],
    category: 'security_account',
    severity: 'warning',
    title: 'Parola contului a fost resetată',
    message: `Administratorul ${req.user!.full_name} a resetat parola contului tău.`,
    link: '/settings',
  });

  res.json({
    ok: true,
    generated_password: rawPassword,
    email_result: emailResult,
    message: 'Parola a fost resetată cu succes.',
  });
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
