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
  'require_document_no',
  'doc_header_echelon',
  'doc_commander_title',
  'doc_commander_name',
  'doc_logistics_chief',
  'doc_chief_accountant',
  'doc_footer_note',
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
    mode: 'Local SQLite WAL (v2.0.0)',
    node_version: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    hostname: os.hostname(),
    uptime_seconds: Math.floor(process.uptime()),
    db_path: config.dbPath,
    db_size_bytes: dbStat ? dbStat.size : 0,
    counts,
  });
});

// System Diagnostics & Component Integrity Checker (v2.0.0)
router.get('/diagnostics', authenticate, requireRole('administrator', 'comandant', 'contabil'), (_req: Request, res: Response) => {
  const checks: Array<{
    key: string;
    label: string;
    status: 'ok' | 'warning' | 'error';
    details: string;
  }> = [];

  // 1. SQLite integrity check
  try {
    const ic = db.pragma('integrity_check') as Array<{ integrity_check: string }>;
    const ok = ic.length === 1 && ic[0].integrity_check === 'ok';
    const wal = (db.pragma('journal_mode') as Array<{ journal_mode: string }>)[0]?.journal_mode || 'unknown';
    const fk = (db.pragma('foreign_keys') as Array<{ foreign_keys: number }>)[0]?.foreign_keys === 1;
    checks.push({
      key: 'sqlite',
      label: 'Bază de date SQLite și integritate',
      status: ok && fk ? 'ok' : 'warning',
      details: `Integritate: ${ok ? 'OK' : 'Eroare'} | Mod jurnal: ${wal.toUpperCase()} | Chei străine: ${fk ? 'Active' : 'Inactive'}`,
    });
  } catch (err: unknown) {
    checks.push({
      key: 'sqlite',
      label: 'Bază de date SQLite și integritate',
      status: 'error',
      details: err instanceof Error ? err.message : 'Verificarea SQLite a eșuat.',
    });
  }

  // 2. Node.js runtime
  const nodeMajor = Number(process.versions.node.split('.')[0] || 0);
  checks.push({
    key: 'nodejs',
    label: 'Runtime Node.js',
    status: nodeMajor >= 18 ? 'ok' : 'warning',
    details: `Node ${process.version} (${os.platform()} ${os.arch()}) | Memorie RSS: ${(process.memoryUsage().rss / (1024 * 1024)).toFixed(1)} MB`,
  });

  // 3. ExcelJS export engine
  try {
    require.resolve('exceljs');
    checks.push({
      key: 'exceljs',
      label: 'Motor export Excel 31.12 (ExcelJS)',
      status: 'ok',
      details: 'Disponibil și funcțional pentru generarea Situației informative la 31.12 (.xlsx, Times New Roman).',
    });
  } catch {
    checks.push({
      key: 'exceljs',
      label: 'Motor export Excel 31.12 (ExcelJS)',
      status: 'error',
      details: 'Modulul exceljs lipsește din server/node_modules.',
    });
  }

  // 4. Data directory & outbox writable
  try {
    const probe = path.join(config.dataDir, `.probe-${Date.now()}`);
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    const outboxDir = path.join(config.dataDir, 'outbox-emails');
    const outboxCount = fs.existsSync(outboxDir) ? fs.readdirSync(outboxDir).length : 0;
    checks.push({
      key: 'storage',
      label: 'Director stocare date și outbox local',
      status: 'ok',
      details: `Acces scriere OK (${config.dataDir}) | Mesaje outbox local: ${outboxCount}`,
    });
  } catch (err: unknown) {
    checks.push({
      key: 'storage',
      label: 'Director stocare date și outbox local',
      status: 'error',
      details: err instanceof Error ? err.message : 'Directorul de date nu poate fi scris.',
    });
  }

  // 5. Client static bundle availability
  const hasClientDist = fs.existsSync(path.join(config.clientDistDir, 'index.html'));
  checks.push({
    key: 'client_bundle',
    label: 'Interfață web compilată (SPA)',
    status: hasClientDist ? 'ok' : 'warning',
    details: hasClientDist ? `Bundle pregătit în ${config.clientDistDir}` : 'Interfața client/dist nu a fost compilată.',
  });

  // 6. Separare atribuții M.25/2012 & Fi.-12 art. 13
  const conflictWh = db
    .prepare(
      `SELECT w.name, u.full_name, u.role
       FROM warehouses w
       JOIN users u ON u.id = w.manager_user_id
       WHERE u.role IN ('contabil', 'comandant')`
    )
    .all() as Array<{ name: string; full_name: string; role: string }>;
  checks.push({
    key: 'segregation_of_duties',
    label: 'Separare atribuții (M.25/2012 și Fi.-12 art. 13)',
    status: conflictWh.length === 0 ? 'ok' : 'warning',
    details:
      conflictWh.length === 0
        ? 'Fără conflicte de incompatibilitate: niciun Contabil sau Comandant nu este desemnat gestionar de magazie.'
        : `Atenție: ${conflictWh.map((c) => `${c.full_name} (${c.role}) pe ${c.name}`).join('; ')}`,
  });

  // 7. SMTP configuration status
  const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim());
  checks.push({
    key: 'mailer',
    label: 'Serviciu email notificări conturi',
    status: 'ok',
    details: smtpConfigured
      ? `SMTP configurat (${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587})`
      : 'Mod local fără SMTP extern (mesajele se salvează sigur în data/outbox-emails/).',
  });

  const overall = checks.some((c) => c.status === 'error')
    ? 'error'
    : checks.some((c) => c.status === 'warning')
    ? 'warning'
    : 'ok';

  res.json({
    version: '2.0.0',
    checked_at: new Date().toISOString(),
    overall,
    checks,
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
