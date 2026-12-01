import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { db, getAllSettings } from '../db/database';
import { config } from '../config';
import { authenticate, requireRole } from '../middleware/auth';
import { importMilitaryTestData, resetEntirePlatform } from '../db/militarySeed';

const router = Router();

const ALLOWED_KEYS = new Set([
  'institution_name',
  'institution_short_name',
  'institution_cui',
  'institution_address',
  'institution_city',
  'institution_phone',
  'institution_email',
  'institution_director',
  'barcode_default_format',
  'barcode_prefix',
  'ean13_prefix',
  'barcode_next_sequence',
  'allow_negative_stock',
  'allow_self_registration',
]);

router.get('/', authenticate, (_req: Request, res: Response) => {
  res.json({ settings: getAllSettings() });
});

router.put('/', authenticate, requireRole('administrator'), (req: Request, res: Response) => {
  const body = req.body;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Date invalide.' });
    return;
  }

  const upsert = db.prepare(
    'INSERT INTO institution_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );

  db.transaction(() => {
    for (const [key, val] of Object.entries(body)) {
      if (ALLOWED_KEYS.has(key)) {
        upsert.run(key, String(val ?? '').trim());
      }
    }
  })();

  res.json({ settings: getAllSettings(), message: 'Setările instituției au fost salvate.' });
});

router.get('/system-info', authenticate, requireRole('administrator'), (_req: Request, res: Response) => {
  const dbStat = fs.existsSync(config.dbPath) ? fs.statSync(config.dbPath) : null;
  const counts = {
    users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
    pending_users: (db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'pending'").get() as { c: number }).c,
    warehouses: (db.prepare('SELECT COUNT(*) as c FROM warehouses').get() as { c: number }).c,
    products: (db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c,
    movements: (db.prepare('SELECT COUNT(*) as c FROM stock_movements').get() as { c: number }).c,
    scan_logs: (db.prepare('SELECT COUNT(*) as c FROM scan_logs').get() as { c: number }).c,
  };

  res.json({
    mode: 'Complet On-Premises (Local SQLite WAL)',
    node_version: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    hostname: os.hostname(),
    uptime_seconds: Math.floor(process.uptime()),
    db_path: config.dbPath,
    db_size_bytes: dbStat ? dbStat.size : 0,
    counts,
  });
});

// Safe online SQLite backup download
router.get('/backup', authenticate, requireRole('administrator'), async (_req: Request, res: Response) => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const tmpBackup = path.join(config.dataDir, `backup-stocgest-${timestamp}.db`);
  try {
    await db.backup(tmpBackup);
    res.download(tmpBackup, `stocgest-backup-${timestamp}.db`, (err) => {
      if (fs.existsSync(tmpBackup)) {
        fs.unlinkSync(tmpBackup);
      }
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Eroare la descărcarea backup-ului.' });
      }
    });
  } catch {
    if (fs.existsSync(tmpBackup)) {
      fs.unlinkSync(tmpBackup);
    }
    res.status(500).json({ error: 'Nu s-a putut genera backup-ul bazei de date.' });
  }
});

// Import Military Unit test dataset (U.M. 01482)
router.post(
  '/import-military-test-data',
  authenticate,
  requireRole('administrator'),
  (req: Request, res: Response) => {
    try {
      const summary = importMilitaryTestData(req.user!.id);
      res.json({
        ok: true,
        message:
          'Datele de test specifice unității militare (U.M. 01482) au fost importate cu succes!',
        summary,
        settings: getAllSettings(),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Eroare la importul datelor de test.';
      res.status(500).json({ error: msg });
    }
  }
);

// Complete platform wipe & reset back to pre-initialization state (admin/admin with mandatory password change)
router.post(
  '/reset-platform',
  authenticate,
  requireRole('administrator'),
  (req: Request, res: Response) => {
    const confirmation = typeof req.body?.confirmation === 'string' ? req.body.confirmation.trim() : '';
    if (confirmation !== 'RESET') {
      res.status(400).json({
        error: 'Confirmarea este obligatorie. Introduceți exact textul "RESET" pentru a șterge și reseta platforma.',
      });
      return;
    }

    try {
      resetEntirePlatform();
      res.clearCookie('stocgest_token');
      res.json({
        ok: true,
        reset: true,
        message:
          'Platforma a fost resetată complet. Autentificați-vă cu utilizator "admin" și parolă "admin" pentru a porni inițializarea.',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Eroare la resetarea platformei.';
      res.status(500).json({ error: msg });
    }
  }
);

export default router;
