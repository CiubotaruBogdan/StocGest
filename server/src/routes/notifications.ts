import { Router, Request, Response } from 'express';
import { db } from '../db/database';
import { authenticate } from '../middleware/auth';
import {
  NOTIFICATION_CATEGORIES,
  getUserNotificationPrefs,
  saveUserNotificationPrefs,
  NotificationPrefsMap,
} from '../utils/mailAndNotify';

const router = Router();

// List notifications for current user + live contextual summary count
router.get('/', authenticate, (req: Request, res: Response) => {
  const userId = req.user!.id;
  const limit = Math.min(Number(req.query.limit || 40), 100);
  const unreadOnly = req.query.unread_only === 'true' || req.query.unread_only === '1';

  const where = unreadOnly ? 'WHERE user_id = ? AND is_read = 0' : 'WHERE user_id = ?';
  const rows = db
    .prepare(
      `SELECT id, category, severity, title, message, link, is_read, email_sent, created_at
       FROM notifications
       ${where}
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(userId, limit);

  const unreadCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(userId) as { c: number }
  ).c;

  res.json({
    notifications: rows,
    unread_count: unreadCount,
  });
});

// Evaluate active system alerts and materialize non-duplicate alerts for current user according to account prefs
router.post('/sync-alerts', authenticate, (req: Request, res: Response) => {
  const userId = req.user!.id;
  const role = req.user!.role;
  const prefs = getUserNotificationPrefs(userId);
  let inserted = 0;

  const insertIfNotRecent = (
    category: string,
    severity: 'info' | 'success' | 'warning' | 'danger',
    title: string,
    message: string,
    link: string
  ) => {
    const existing = db
      .prepare(
        `SELECT id FROM notifications
         WHERE user_id = ? AND category = ? AND title = ?
           AND created_at >= datetime('now', '-24 hours')
         LIMIT 1`
      )
      .get(userId, category, title);
    if (existing) return;
    db.prepare(
      `INSERT INTO notifications (user_id, category, severity, title, message, link, is_read, email_sent)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0)`
    ).run(userId, category, severity, title, message, link);
    inserted += 1;
  };

  if (prefs.user_approvals?.in_app && role === 'administrator') {
    const pending = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'pending'").get() as { c: number }
    ).c;
    if (pending > 0) {
      insertIfNotRecent(
        'user_approvals',
        'warning',
        `${pending} ${pending === 1 ? 'cont așteaptă aprobare' : 'conturi așteaptă aprobare'}`,
        'Există cereri noi de înregistrare care necesită revizuire în modulul Utilizatori.',
        '/users'
      );
    }
  }

  if (prefs.stock_low?.in_app && ['administrator', 'gestionar', 'contabil', 'comandant'].includes(role)) {
    const lowCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM stock_levels sl
           JOIN products p ON p.id = sl.product_id
           WHERE p.is_active = 1 AND sl.min_quantity > 0 AND sl.quantity < sl.min_quantity`
        )
        .get() as { c: number }
    ).c;
    if (lowCount > 0) {
      insertIfNotRecent(
        'stock_low',
        'warning',
        `${lowCount} poziții sub pragul minim de stoc`,
        'Verificați stocurile critice pe gestiuni pentru reaprovizionare.',
        '/warehouses'
      );
    }
  }

  if (prefs.amortization_casare?.in_app && ['administrator', 'gestionar', 'contabil', 'comandant'].includes(role)) {
    const serials = db
      .prepare(
        `SELECT su.id, COALESCE(NULLIF(su.depreciation_years, 0), NULLIF(p.depreciation_years, 0), 0) as dy,
                COALESCE(NULLIF(su.put_in_use_date, ''), p.commissioning_date) as pif
         FROM product_serial_units su
         JOIN products p ON p.id = su.product_id
         WHERE su.quality_status != 'casat'`
      )
      .all() as Array<{ id: number; dy: number; pif: string }>;
    const now = new Date();
    let eligible = 0;
    for (const s of serials) {
      if (s.dy > 0 && s.pif && /^\d{4}-\d{2}-\d{2}/.test(s.pif)) {
        const d = new Date(`${s.pif.slice(0, 10)}T00:00:00`);
        const months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
        if (months >= s.dy * 12) eligible += 1;
      }
    }
    if (eligible > 0) {
      insertIfNotRecent(
        'amortization_casare',
        'info',
        `${eligible} echipamente cu durata de amortizare depășită`,
        'Generați situația echipamentelor eligibile pentru casare (HG 2139/2004) din Conformitate MApN.',
        '/compliance'
      );
    }
  }

  if (prefs.metrology_expiry?.in_app && ['administrator', 'gestionar', 'contabil', 'comandant'].includes(role)) {
    const dueCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM product_serial_units
           WHERE quality_status != 'casat'
             AND metrology_due_date != ''
             AND date(metrology_due_date) <= date('now', '+45 days')`
        )
        .get() as { c: number }
    ).c;
    if (dueCount > 0) {
      insertIfNotRecent(
        'metrology_expiry',
        'warning',
        `${dueCount} echipamente cu scadență metrologică în următoarele 45 de zile`,
        'Verificați scadențele metrologice în modulul Conformitate MApN.',
        '/compliance'
      );
    }
  }

  const unreadCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(userId) as { c: number }
  ).c;

  res.json({ ok: true, inserted, unread_count: unreadCount });
});

router.patch('/:id/read', authenticate, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  res.json({ ok: true });
});

router.post('/mark-all-read', authenticate, (req: Request, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

router.delete('/:id', authenticate, (req: Request, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM notifications WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  res.json({ ok: true });
});

router.get('/preferences', authenticate, (req: Request, res: Response) => {
  const prefs = getUserNotificationPrefs(req.user!.id);
  res.json({
    categories: NOTIFICATION_CATEGORIES,
    preferences: prefs,
  });
});

router.put('/preferences', authenticate, (req: Request, res: Response) => {
  const incoming = (req.body?.preferences || req.body || {}) as Partial<NotificationPrefsMap>;
  const saved = saveUserNotificationPrefs(req.user!.id, incoming);
  res.json({
    ok: true,
    preferences: saved,
  });
});

export default router;
