import { Router, Request, Response } from 'express';
import ExcelJS from 'exceljs';
import { db, getAllSettings } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import {
  AUDIT_LEVELS,
  AuditLevel,
  getAllowedAuditLevelsForRole,
  logAuditEvent,
  verifyAuditChain,
} from '../utils/audit';
import { toCsv } from '../utils/csv';

const router = Router();

interface AuditRow {
  id: number;
  created_at: string;
  level: AuditLevel;
  severity: 'info' | 'warning' | 'critical';
  action: string;
  entity_type: string;
  entity_id: string;
  entity_label: string;
  summary: string;
  details_json: string;
  user_id: number | null;
  username: string;
  user_full_name: string;
  user_role: string;
  ip_address: string;
  user_agent: string;
  http_method: string;
  request_path: string;
  status_code: number;
  prev_hash: string;
  entry_hash: string;
}

function buildAuditFilter(req: Request, allowedLevels: AuditLevel[]) {
  const where: string[] = [];
  const params: unknown[] = [];

  if (allowedLevels.length === 0) {
    return { where: ['1 = 0'], params: [] };
  }

  const requestedLevel = typeof req.query.level === 'string' ? req.query.level.trim() : '';
  if (requestedLevel && requestedLevel !== 'all') {
    if (!allowedLevels.includes(requestedLevel as AuditLevel)) {
      return { where: ['1 = 0'], params: [] };
    }
    where.push('level = ?');
    params.push(requestedLevel);
  } else {
    where.push(`level IN (${allowedLevels.map(() => '?').join(', ')})`);
    params.push(...allowedLevels);
  }

  const severity = typeof req.query.severity === 'string' ? req.query.severity.trim() : '';
  if (severity && severity !== 'all' && ['info', 'warning', 'critical'].includes(severity)) {
    where.push('severity = ?');
    params.push(severity);
  }

  const userId = req.query.user_id ? Number(req.query.user_id) : 0;
  if (userId > 0) {
    where.push('user_id = ?');
    params.push(userId);
  }

  const outcome = typeof req.query.outcome === 'string' ? req.query.outcome.trim() : 'all';
  if (outcome === 'success') {
    where.push('status_code < 400');
  } else if (outcome === 'error') {
    where.push('status_code >= 400');
  }

  const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  if (from) {
    where.push('substr(created_at, 1, 10) >= ?');
    params.push(from);
  }

  const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
  if (to) {
    where.push('substr(created_at, 1, 10) <= ?');
    params.push(to);
  }

  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  if (search) {
    where.push(
      `(LOWER(summary) LIKE ? OR LOWER(action) LIKE ? OR LOWER(entity_label) LIKE ? OR LOWER(username) LIKE ? OR LOWER(user_full_name) LIKE ? OR LOWER(request_path) LIKE ? OR LOWER(ip_address) LIKE ?)`
    );
    const like = `%${search}%`;
    params.push(like, like, like, like, like, like, like);
  }

  return { where, params };
}

router.get(
  '/',
  authenticate,
  requireRole('administrator', 'comandant', 'contabil', 'gestionar'),
  (req: Request, res: Response) => {
    const allowedLevels = getAllowedAuditLevelsForRole(req.user?.role);
    const { where, params } = buildAuditFilter(req, allowedLevels);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 60)));
    const offset = Math.max(0, Number(req.query.offset || 0));

    const total = (
      db.prepare(`SELECT COUNT(*) as c FROM audit_logs ${whereSql}`).get(...params) as { c: number }
    ).c;

    const logs = db
      .prepare(`SELECT * FROM audit_logs ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as AuditRow[];

    // Counts per level & severity across all allowed levels (for top dashboard cards)
    const allowedPlaceholders = allowedLevels.map(() => '?').join(', ');
    const levelRows = db
      .prepare(
        `SELECT level, COUNT(*) as c FROM audit_logs WHERE level IN (${allowedPlaceholders}) GROUP BY level`
      )
      .all(...allowedLevels) as Array<{ level: string; c: number }>;
    const levelCounts: Record<string, number> = {};
    for (const lv of allowedLevels) levelCounts[lv] = 0;
    for (const r of levelRows) levelCounts[r.level] = r.c;

    const sevRows = db
      .prepare(
        `SELECT severity, COUNT(*) as c FROM audit_logs WHERE level IN (${allowedPlaceholders}) GROUP BY severity`
      )
      .all(...allowedLevels) as Array<{ severity: string; c: number }>;
    const severityCounts: Record<string, number> = { info: 0, warning: 0, critical: 0 };
    for (const r of sevRows) severityCounts[r.severity] = r.c;

    const usersFilter = db
      .prepare(
        `SELECT DISTINCT user_id as id, username, user_full_name as full_name, user_role as role
         FROM audit_logs
         WHERE user_id IS NOT NULL AND level IN (${allowedPlaceholders})
         ORDER BY user_full_name ASC`
      )
      .all(...allowedLevels);

    res.json({
      total,
      limit,
      offset,
      allowed_levels: AUDIT_LEVELS.filter((l) => allowedLevels.includes(l.key)),
      level_counts: levelCounts,
      severity_counts: severityCounts,
      users_filter: usersFilter,
      logs: logs.map((r) => ({
        ...r,
        details: (() => {
          try {
            return JSON.parse(r.details_json || '{}');
          } catch {
            return {};
          }
        })(),
      })),
    });
  }
);

router.get(
  '/verify',
  authenticate,
  requireRole('administrator', 'comandant', 'contabil'),
  (req: Request, res: Response) => {
    const result = verifyAuditChain();
    res.locals.auditLogged = true;
    logAuditEvent({
      level: 'administrare',
      severity: result.valid ? 'info' : 'critical',
      action: 'AUDIT_INTEGRITY_VERIFIED',
      entity_type: 'audit_chain',
      entity_id: String(result.total_checked),
      entity_label: result.valid ? 'Lanț SHA-256 intact' : 'Anomalie lanț SHA-256',
      summary: result.valid
        ? `Verificare integritate jurnal audit: toate cele ${result.total_checked} înregistrări sunt valide criptografic.`
        : `ALERTĂ integritate audit: ${result.broken_ids.length} înregistrări modificate detectate (ID: ${result.broken_ids.join(', ')}).`,
      details: result,
      req,
      status_code: 200,
    });
    res.json(result);
  }
);

router.get(
  '/export-csv',
  authenticate,
  requireRole('administrator', 'comandant', 'contabil', 'gestionar'),
  (req: Request, res: Response) => {
    const allowedLevels = getAllowedAuditLevelsForRole(req.user?.role);
    const { where, params } = buildAuditFilter(req, allowedLevels);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM audit_logs ${whereSql} ORDER BY id DESC LIMIT 2000`)
      .all(...params) as AuditRow[];

    const levelLabel = (k: string) => AUDIT_LEVELS.find((l) => l.key === k)?.short_label || k;
    const headers = [
      'ID',
      'Data si ora',
      'Nivel audit',
      'Severitate',
      'Actiune',
      'Rezumat',
      'Entitate',
      'Utilizator',
      'Rol',
      'IP',
      'Metoda',
      'Ruta',
      'Status HTTP',
      'Hash SHA-256',
    ];
    const csvRows = rows.map((r) => [
      r.id,
      r.created_at,
      levelLabel(r.level),
      r.severity,
      r.action,
      r.summary,
      r.entity_label || `${r.entity_type} ${r.entity_id}`.trim(),
      r.user_full_name ? `${r.user_full_name} (${r.username})` : r.username,
      r.user_role,
      r.ip_address,
      r.http_method,
      r.request_path,
      r.status_code,
      r.entry_hash,
    ]);

    const csv = toCsv(headers, csvRows);
    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="stocgest-audit-${dateStr}.csv"`);
    res.send(csv);
  }
);

router.get(
  '/export-xlsx',
  authenticate,
  requireRole('administrator', 'comandant', 'contabil', 'gestionar'),
  async (req: Request, res: Response) => {
    const allowedLevels = getAllowedAuditLevelsForRole(req.user?.role);
    const { where, params } = buildAuditFilter(req, allowedLevels);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM audit_logs ${whereSql} ORDER BY id DESC LIMIT 2000`)
      .all(...params) as AuditRow[];

    const settings = getAllSettings();
    const chain = verifyAuditChain();
    const levelLabel = (k: string) => AUDIT_LEVELS.find((l) => l.key === k)?.label || k;

    const wb = new ExcelJS.Workbook();
    wb.creator = 'StocGest v2.2.0';
    wb.created = new Date();

    const ws = wb.addWorksheet('Jurnal Audit pe Niveluri');
    const fontBase = { name: 'Times New Roman', size: 11 };

    ws.mergeCells('A1:K1');
    ws.getCell('A1').value = settings.doc_header_echelon || 'MINISTERUL APĂRĂRII NAȚIONALE';
    ws.getCell('A1').font = { ...fontBase, bold: true, size: 12 };

    ws.mergeCells('A2:K2');
    ws.getCell('A2').value = settings.institution_name || 'Unitatea Militară';
    ws.getCell('A2').font = { ...fontBase, bold: true, size: 11 };

    ws.mergeCells('A4:K4');
    ws.getCell('A4').value = 'RAPORT DE AUDIT PE NIVELURI AL PLATFORMEI STOCGEST';
    ws.getCell('A4').font = { ...fontBase, bold: true, size: 13 };
    ws.getCell('A4').alignment = { horizontal: 'center' };

    ws.mergeCells('A5:K5');
    ws.getCell('A5').value = `Generat la ${new Date().toISOString().slice(0, 19).replace('T', ' ')} | Înregistrări incluse: ${rows.length} | Integritate lanț SHA-256: ${chain.valid ? 'VALIDĂ' : 'ANOMALIE DETECTATĂ'}`;
    ws.getCell('A5').font = { ...fontBase, italic: true, size: 10 };
    ws.getCell('A5').alignment = { horizontal: 'center' };

    const headerRow = ws.getRow(7);
    const cols = [
      'ID',
      'Data și ora',
      'Nivel audit',
      'Severitate',
      'Acțiune',
      'Descriere eveniment',
      'Utilizator',
      'Rol',
      'Adresă IP',
      'Status HTTP',
      'Amprentă SHA-256 (scurt)',
    ];
    cols.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { ...fontBase, bold: true, size: 10 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin' },
        bottom: { style: 'thin' },
        left: { style: 'thin' },
        right: { style: 'thin' },
      };
    });
    headerRow.height = 24;

    rows.forEach((r, idx) => {
      const row = ws.getRow(8 + idx);
      const vals = [
        r.id,
        r.created_at,
        levelLabel(r.level),
        r.severity === 'critical' ? 'Critic' : r.severity === 'warning' ? 'Atenție' : 'Info',
        r.action,
        r.summary,
        r.user_full_name ? `${r.user_full_name} (${r.username})` : r.username || 'Sistem',
        r.user_role || '',
        r.ip_address || '',
        r.status_code,
        r.entry_hash ? r.entry_hash.slice(0, 16) : '',
      ];
      vals.forEach((v, i) => {
        const cell = row.getCell(i + 1);
        cell.value = v;
        cell.font = { ...fontBase, size: 10 };
        cell.alignment = { vertical: 'top', wrapText: true };
        cell.border = {
          top: { style: 'thin' },
          bottom: { style: 'thin' },
          left: { style: 'thin' },
          right: { style: 'thin' },
        };
      });
    });

    const widths = [7, 19, 26, 11, 24, 46, 26, 16, 15, 11, 18];
    widths.forEach((w, i) => {
      ws.getColumn(i + 1).width = w;
    });

    const buf = await wb.xlsx.writeBuffer();
    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="stocgest-audit-${dateStr}.xlsx"`);
    res.send(Buffer.from(buf));
  }
);

export default router;
