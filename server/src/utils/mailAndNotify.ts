import nodemailer from 'nodemailer';
import { db, getAllSettings } from '../db/database';

export type NotificationCategory =
  | 'security_account'
  | 'user_approvals'
  | 'transfers_docs'
  | 'stock_low'
  | 'person_assignments'
  | 'amortization_casare'
  | 'disposals_handovers'
  | 'metrology_expiry';

export interface CategoryPref {
  in_app: boolean;
  email: boolean;
}

export type NotificationPrefsMap = Record<NotificationCategory, CategoryPref>;

export const NOTIFICATION_CATEGORIES: Array<{
  key: NotificationCategory;
  label: string;
  description: string;
  default_in_app: boolean;
  default_email: boolean;
}> = [
  {
    key: 'security_account',
    label: 'Securitate și cont personal',
    description: 'Creare cont, aprobare, modificări profil și resetări de parolă.',
    default_in_app: true,
    default_email: true,
  },
  {
    key: 'user_approvals',
    label: 'Cereri de aprobare utilizatori',
    description: 'Conturi noi înregistrate care așteaptă aprobarea administratorului.',
    default_in_app: true,
    default_email: true,
  },
  {
    key: 'transfers_docs',
    label: 'Documente de transfer și mișcări stoc',
    description: 'Bonuri de transfer, BPTR, procese-verbale de predare-primire, NIR și bonuri de consum.',
    default_in_app: true,
    default_email: false,
  },
  {
    key: 'stock_low',
    label: 'Alerte stoc sub pragul minim',
    description: 'Produse al căror stoc a scăzut sub cantitatea minimă configurată.',
    default_in_app: true,
    default_email: false,
  },
  {
    key: 'person_assignments',
    label: 'Gestiune nominală pe persoană',
    description: 'Predări, restituiri și inventarieri individuale pe personal.',
    default_in_app: true,
    default_email: false,
  },
  {
    key: 'amortization_casare',
    label: 'Echipamente amortizate eligibile casare (HG 2139)',
    description: 'Echipamente care au depășit durata normală de funcționare și pot fi propuse pentru casare.',
    default_in_app: true,
    default_email: false,
  },
  {
    key: 'disposals_handovers',
    label: 'Declasare, casare și predare-primire gestiuni',
    description: 'Propuneri M.92/2013, M.207/2021 și fluxuri M.25/2012.',
    default_in_app: true,
    default_email: false,
  },
  {
    key: 'metrology_expiry',
    label: 'Scadențe metrologie și valabilitate',
    description: 'Echipamente cu verificări metrologice sau termene de valabilitate aproape de expirare.',
    default_in_app: true,
    default_email: false,
  },
];

export function getDefaultNotificationPrefs(): NotificationPrefsMap {
  const map = {} as NotificationPrefsMap;
  for (const cat of NOTIFICATION_CATEGORIES) {
    map[cat.key] = { in_app: cat.default_in_app, email: cat.default_email };
  }
  return map;
}

export function getUserNotificationPrefs(userId: number): NotificationPrefsMap {
  const defaults = getDefaultNotificationPrefs();
  const row = db
    .prepare('SELECT prefs_json FROM user_notification_prefs WHERE user_id = ?')
    .get(userId) as { prefs_json: string } | undefined;
  if (!row) return defaults;
  try {
    const parsed = JSON.parse(row.prefs_json) as Record<string, Partial<CategoryPref>>;
    for (const cat of NOTIFICATION_CATEGORIES) {
      const p = parsed[cat.key];
      if (p && typeof p === 'object') {
        defaults[cat.key] = {
          in_app: typeof p.in_app === 'boolean' ? p.in_app : cat.default_in_app,
          email: typeof p.email === 'boolean' ? p.email : cat.default_email,
        };
      }
    }
  } catch {
    return defaults;
  }
  return defaults;
}

export function saveUserNotificationPrefs(
  userId: number,
  prefs: Partial<NotificationPrefsMap>
): NotificationPrefsMap {
  const merged = getUserNotificationPrefs(userId);
  for (const cat of NOTIFICATION_CATEGORIES) {
    const p = prefs[cat.key];
    if (p && typeof p === 'object') {
      merged[cat.key] = {
        in_app: typeof p.in_app === 'boolean' ? p.in_app : merged[cat.key].in_app,
        email: typeof p.email === 'boolean' ? p.email : merged[cat.key].email,
      };
    }
  }
  db.prepare(
    `INSERT INTO user_notification_prefs (user_id, prefs_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET prefs_json = excluded.prefs_json, updated_at = datetime('now')`
  ).run(userId, JSON.stringify(merged));
  return merged;
}

export interface SendMailResult {
  sent: boolean;
  status: 'sent' | 'skipped_disabled' | 'error';
  message: string;
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  template?: string;
  overrideConfig?: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    from_email: string;
    from_name: string;
  };
}): Promise<SendMailResult> {
  const settings = getAllSettings();
  const cfg = params.overrideConfig;
  const enabled = cfg ? true : settings.smtp_enabled === 'true';
  const host = cfg ? cfg.host : (settings.smtp_host || '').trim();
  const port = cfg ? cfg.port : Number(settings.smtp_port || 587);
  const secure = cfg ? cfg.secure : settings.smtp_secure === 'true';
  const user = cfg ? cfg.user : (settings.smtp_user || '').trim();
  const pass = cfg ? cfg.pass : (settings.smtp_pass || '');
  const fromEmail = cfg
    ? cfg.from_email
    : (settings.smtp_from_email || settings.institution_email || user || 'noreply@stocgest.local').trim();
  const fromName = cfg
    ? cfg.from_name
    : (settings.smtp_from_name || settings.institution_short_name || 'StocGest').trim();

  const logEmail = (status: string, errMsg = '') => {
    try {
      db.prepare(
        `INSERT INTO email_logs (to_email, subject, template, status, error_message)
         VALUES (?, ?, ?, ?, ?)`
      ).run(params.to, params.subject, params.template || 'generic', status, errMsg);
    } catch {
      // ignore logging error
    }
  };

  if (!enabled || !host) {
    logEmail('skipped_disabled', 'Serverul SMTP nu este activat sau nu are adresă configurată.');
    return {
      sent: false,
      status: 'skipped_disabled',
      message: 'SMTP nu este activat în Setări instituție. Emailul a fost înregistrat ca netrimis.',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port: Number.isFinite(port) && port > 0 ? port : 587,
      secure,
      auth: user ? { user, pass } : undefined,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
    });

    await transporter.sendMail({
      from: fromName ? `"${fromName.replace(/"/g, '')}" <${fromEmail}>` : fromEmail,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html || `<div style="font-family: Arial, sans-serif; color: #1e293b; line-height: 1.5; max-width: 600px;">${params.text.replace(/\n/g, '<br/>')}</div>`,
    });

    logEmail('sent', '');
    return { sent: true, status: 'sent', message: 'Email transmis cu succes prin SMTP.' };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Eroare necunoscută SMTP.';
    logEmail('error', msg);
    return { sent: false, status: 'error', message: `Eroare SMTP: ${msg}` };
  }
}

export async function createNotificationForUsers(params: {
  userIds?: number[];
  roles?: string[];
  category: NotificationCategory;
  severity?: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  message: string;
  link?: string;
  forceEmail?: boolean;
}): Promise<number> {
  const targetMap = new Map<number, { id: number; email: string; full_name: string }>();

  if (params.userIds && params.userIds.length > 0) {
    const placeholders = params.userIds.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT id, email, full_name FROM users WHERE id IN (${placeholders}) AND status = 'approved'`)
      .all(...params.userIds) as Array<{ id: number; email: string; full_name: string }>;
    for (const r of rows) targetMap.set(r.id, r);
  }

  if (params.roles && params.roles.length > 0) {
    const placeholders = params.roles.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT id, email, full_name FROM users WHERE role IN (${placeholders}) AND status = 'approved'`)
      .all(...params.roles) as Array<{ id: number; email: string; full_name: string }>;
    for (const r of rows) targetMap.set(r.id, r);
  }

  if (targetMap.size === 0) return 0;

  const ins = db.prepare(
    `INSERT INTO notifications (user_id, category, severity, title, message, link, is_read, email_sent)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  );

  let created = 0;
  for (const target of targetMap.values()) {
    const prefs = getUserNotificationPrefs(target.id);
    const catPref = prefs[params.category] || { in_app: true, email: false };
    let emailSent = 0;

    if ((catPref.email || params.forceEmail) && target.email) {
      const res = await sendTransactionalEmail({
        to: target.email,
        subject: `[StocGest] ${params.title}`,
        text: `Bună ziua, ${target.full_name},\n\n${params.title}\n\n${params.message}\n\nStocGest | Sistem de gestiune a stocurilor`,
        template: `notif_${params.category}`,
      });
      if (res.sent) emailSent = 1;
    }

    if (catPref.in_app) {
      ins.run(
        target.id,
        params.category,
        params.severity || 'info',
        params.title,
        params.message,
        params.link || '',
        emailSent
      );
      created += 1;
    }
  }
  return created;
}

export function buildTransactionalEmailHtml(params: {
  institutionName: string;
  heading: string;
  recipientName: string;
  paragraphs: string[];
  highlightBox?: { label: string; value: string }[];
  footerNote?: string;
}): string {
  const rows = (params.highlightBox || [])
    .map(
      (b) =>
        `<tr><td style="padding:6px 12px;color:#475569;font-size:13px;border-bottom:1px solid #e2e8f0;">${b.label}</td><td style="padding:6px 12px;color:#0f172a;font-weight:600;font-size:13px;border-bottom:1px solid #e2e8f0;">${b.value}</td></tr>`
    )
    .join('');

  return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; background:#f8fafc; padding:24px;">
      <div style="max-width:580px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; overflow:hidden;">
        <div style="background:#0f172a; color:#ffffff; padding:18px 24px;">
          <div style="font-size:12px; opacity:0.8; text-transform:uppercase; letter-spacing:0.06em;">${params.institutionName}</div>
          <div style="font-size:18px; font-weight:700; margin-top:4px;">${params.heading}</div>
        </div>
        <div style="padding:22px 24px; color:#334155; font-size:14px; line-height:1.6;">
          <p style="margin:0 0 12px 0;">Bună ziua, <strong>${params.recipientName}</strong>,</p>
          ${params.paragraphs.map((p) => `<p style="margin:0 0 12px 0;">${p}</p>`).join('')}
          ${
            rows
              ? `<table style="width:100%; border-collapse:collapse; margin:16px 0; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px;">${rows}</table>`
              : ''
          }
          <p style="margin:18px 0 0 0; font-size:12px; color:#64748b;">${
            params.footerNote || 'Mesaj generat automat de platforma StocGest. Nu răspundeți direct la acest email.'
          }</p>
        </div>
      </div>
    </div>
  `;
}
