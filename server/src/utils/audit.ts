import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { db } from '../db/database';
import { UserRole } from '../middleware/auth';

export type AuditLevel =
  | 'securitate'
  | 'administrare'
  | 'operatii'
  | 'catalog'
  | 'gestiune_persoane'
  | 'conformitate';

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface AuditLevelMeta {
  key: AuditLevel;
  label: string;
  short_label: string;
  description: string;
}

export const AUDIT_LEVELS: AuditLevelMeta[] = [
  {
    key: 'securitate',
    label: 'Securitate și autentificare',
    short_label: 'Securitate',
    description: 'Autentificări, eșecuri login, parole, aprobare/suspendare conturi și modificări roluri.',
  },
  {
    key: 'administrare',
    label: 'Administrare sistem',
    short_label: 'Administrare',
    description: 'Setări instituție, SMTP, backup SQLite, import date test, resetare platformă și installer.',
  },
  {
    key: 'operatii',
    label: 'Operații de stoc și documente',
    short_label: 'Operații stoc',
    description: 'Intrări NIR, ieșiri, transferuri, documente multi-produs, fișiere Excel/CSV, stornări și barări fișe.',
  },
  {
    key: 'catalog',
    label: 'Catalog produse și gestiuni',
    short_label: 'Catalog & gestiuni',
    description: 'Creare/editare/ștergere produse, coduri de bare incrementale, opțiuni custom, gestiuni și vederi tabel.',
  },
  {
    key: 'gestiune_persoane',
    label: 'Gestiune nominală și verificări',
    short_label: 'Persoane & verificări',
    description: 'Inventar pe persoană, predări/restituiri nominale, sesiuni scanare și arondări verificatori.',
  },
  {
    key: 'conformitate',
    label: 'Conformitate MApN și casare',
    short_label: 'Conformitate MApN',
    description: 'Serii S/N, inventarieri Fi.-12, predări-primiri M.25, garanții, amortizare HG 2139, casări și pagube.',
  },
];

export function getAllowedAuditLevelsForRole(role?: UserRole | string): AuditLevel[] {
  if (role === 'administrator' || role === 'comandant') {
    return ['securitate', 'administrare', 'operatii', 'catalog', 'gestiune_persoane', 'conformitate'];
  }
  if (role === 'contabil') {
    return ['operatii', 'conformitate', 'catalog', 'gestiune_persoane'];
  }
  if (role === 'gestionar') {
    return ['operatii', 'catalog', 'gestiune_persoane'];
  }
  return [];
}

const SENSITIVE_KEYS = new Set([
  'password',
  'new_password',
  'current_password',
  'confirm_password',
  'smtp_pass',
  'pass',
  'token',
  'code',
  'jwt',
  'secret',
]);

export function sanitizeAuditDetails(input: unknown, depth = 0): unknown {
  if (depth > 4) return '[obiect imbricat]';
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return input.length > 400 ? `${input.slice(0, 400)}... (${input.length} caractere)` : input;
  }
  if (typeof input === 'number' || typeof input === 'boolean') return input;
  if (Array.isArray(input)) {
    const sliced = input.slice(0, 25).map((item) => sanitizeAuditDetails(item, depth + 1));
    if (input.length > 25) {
      sliced.push(`... (+${input.length - 25} elemente)`);
    }
    return sliced;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      const low = k.toLowerCase();
      if (SENSITIVE_KEYS.has(low) || low.includes('password') || low.includes('secret')) {
        out[k] = '[protejat]';
      } else if (low === 'content_base64' && typeof v === 'string') {
        out[k] = `[fișier base64, ${v.length} caractere]`;
      } else {
        out[k] = sanitizeAuditDetails(v, depth + 1);
      }
    }
    return out;
  }
  return String(input);
}

function computeEntryHash(fields: {
  prev_hash: string;
  created_at: string;
  level: string;
  severity: string;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  user_id: number | null;
  status_code: number;
  details_json: string;
}): string {
  const payload = [
    fields.prev_hash,
    fields.created_at,
    fields.level,
    fields.severity,
    fields.action,
    fields.entity_type,
    fields.entity_id,
    fields.summary,
    fields.user_id === null ? '' : String(fields.user_id),
    String(fields.status_code),
    fields.details_json,
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export interface LogAuditParams {
  level: AuditLevel;
  severity?: AuditSeverity;
  action: string;
  entity_type?: string;
  entity_id?: string | number | null;
  entity_label?: string;
  summary: string;
  details?: unknown;
  user?: {
    id?: number | null;
    username?: string;
    full_name?: string;
    role?: string;
  } | null;
  req?: Request;
  status_code?: number;
  created_at?: string;
}

export function extractClientIp(req?: Request): string {
  if (!req) return '';
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return (req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
}

const insertAuditTx = db.transaction((params: LogAuditParams) => {
  const lastRow = db
    .prepare('SELECT entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1')
    .get() as { entry_hash: string } | undefined;
  const prevHash = lastRow?.entry_hash || 'GENESIS';

  const createdAt = params.created_at || new Date().toISOString().replace('T', ' ').slice(0, 19);
  const severity: AuditSeverity = params.severity || 'info';
  const entityType = params.entity_type || '';
  const entityId =
    params.entity_id === undefined || params.entity_id === null ? '' : String(params.entity_id);
  const entityLabel = params.entity_label || '';
  const detailsJson = JSON.stringify(sanitizeAuditDetails(params.details ?? {}));

  const reqUser = params.user ?? params.req?.user ?? null;
  let userId: number | null = reqUser?.id ?? null;
  if (userId !== null) {
    const exists = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
    if (!exists) userId = null;
  }
  const username = reqUser?.username || '';
  const userFullName = reqUser?.full_name || '';
  const userRole = reqUser?.role || '';
  const ipAddress = extractClientIp(params.req);
  const userAgent = String(params.req?.headers['user-agent'] || '').slice(0, 220);
  const httpMethod = params.req?.method || '';
  const requestPath = params.req ? (params.req.originalUrl || params.req.url || '').split('?')[0] : '';
  const statusCode = params.status_code ?? 200;

  const entryHash = computeEntryHash({
    prev_hash: prevHash,
    created_at: createdAt,
    level: params.level,
    severity,
    action: params.action,
    entity_type: entityType,
    entity_id: entityId,
    summary: params.summary,
    user_id: userId,
    status_code: statusCode,
    details_json: detailsJson,
  });

  const info = db
    .prepare(
      `INSERT INTO audit_logs (
         created_at, level, severity, action, entity_type, entity_id, entity_label,
         summary, details_json, user_id, username, user_full_name, user_role,
         ip_address, user_agent, http_method, request_path, status_code, prev_hash, entry_hash
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      createdAt,
      params.level,
      severity,
      params.action,
      entityType,
      entityId,
      entityLabel,
      params.summary,
      detailsJson,
      userId,
      username,
      userFullName,
      userRole,
      ipAddress,
      userAgent,
      httpMethod,
      requestPath,
      statusCode,
      prevHash,
      entryHash
    );

  return Number(info.lastInsertRowid);
});

export function logAuditEvent(params: LogAuditParams): number | null {
  try {
    return insertAuditTx(params);
  } catch (err) {
    console.error('[StocGest Audit Error]', err);
    return null;
  }
}

export interface AuditChainVerification {
  valid: boolean;
  total_checked: number;
  broken_ids: number[];
  last_hash: string;
  checked_at: string;
}

export function verifyAuditChain(): AuditChainVerification {
  const rows = db
    .prepare(
      `SELECT id, created_at, level, severity, action, entity_type, entity_id, summary,
              user_id, status_code, details_json, prev_hash, entry_hash
       FROM audit_logs
       ORDER BY id ASC`
    )
    .all() as Array<{
    id: number;
    created_at: string;
    level: string;
    severity: string;
    action: string;
    entity_type: string;
    entity_id: string;
    summary: string;
    user_id: number | null;
    status_code: number;
    details_json: string;
    prev_hash: string;
    entry_hash: string;
  }>;

  let expectedPrev = 'GENESIS';
  const brokenIds: number[] = [];
  let lastHash = 'GENESIS';

  for (const r of rows) {
    const recomputed = computeEntryHash({
      prev_hash: r.prev_hash,
      created_at: r.created_at,
      level: r.level,
      severity: r.severity,
      action: r.action,
      entity_type: r.entity_type,
      entity_id: r.entity_id,
      summary: r.summary,
      user_id: r.user_id,
      status_code: r.status_code,
      details_json: r.details_json,
    });
    if (r.prev_hash !== expectedPrev || r.entry_hash !== recomputed) {
      brokenIds.push(r.id);
    }
    expectedPrev = r.entry_hash;
    lastHash = r.entry_hash;
  }

  return {
    valid: brokenIds.length === 0,
    total_checked: rows.length,
    broken_ids: brokenIds,
    last_hash: lastHash,
    checked_at: new Date().toISOString(),
  };
}

interface ClassifiedRequest {
  level: AuditLevel;
  severity: AuditSeverity;
  action: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  summary: string;
}

function classifyHttpAudit(req: Request, statusCode: number): ClassifiedRequest | null {
  const method = req.method.toUpperCase();
  const fullPath = (req.originalUrl || req.url || '').split('?')[0];
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

  // Skip noisy read-only GETs unless they are sensitive exports/backups
  if (method === 'GET') {
    if (fullPath === '/api/settings/backup') {
      return {
        level: 'administrare',
        severity: 'critical',
        action: 'DB_BACKUP_DOWNLOAD',
        entityType: 'database',
        entityId: 'stocgest.db',
        entityLabel: 'Backup bază de date SQLite',
        summary: 'Descărcare backup complet al bazei de date SQLite (.db).',
      };
    }
    if (fullPath === '/api/compliance/export/situatie-31-12' || fullPath === '/api/compliance/export-3112') {
      return {
        level: 'conformitate',
        severity: 'info',
        action: 'EXPORT_SITUATIE_3112',
        entityType: 'raport',
        entityId: String(req.query?.year || ''),
        entityLabel: 'Situație 31.12 (.xlsx)',
        summary: `Export Excel oficial Situație informativă 31.12 (regim: ${String(req.query?.regime || 'serviciu')}, an: ${String(req.query?.year || '')}).`,
      };
    }
    if (fullPath === '/api/stock/documents/export-xlsx') {
      return {
        level: 'operatii',
        severity: 'info',
        action: 'EXPORT_STOCK_DOCUMENT',
        entityType: 'document',
        entityId: String(req.query?.document_no || ''),
        entityLabel: `Document stoc ${String(req.query?.document_no || '(.xlsx)')}`.trim(),
        summary: `Export Excel document oficial de stoc (${String(req.query?.document_no || 'toate pozițiile')}).`,
      };
    }
    if (fullPath === '/api/compliance/amortization/casare/excel') {
      return {
        level: 'conformitate',
        severity: 'info',
        action: 'EXPORT_AMORTIZARE_CASARE',
        entityType: 'raport',
        entityId: String(req.query?.as_of || ''),
        entityLabel: 'Situație casare HG 2139 (.xlsx)',
        summary: 'Export Excel oficial Situație echipamente eligibile pentru casare (HG nr. 2139/2004).',
      };
    }
    if (fullPath === '/api/audit/export-xlsx' || fullPath === '/api/audit/export-csv') {
      return {
        level: 'administrare',
        severity: 'warning',
        action: 'EXPORT_AUDIT_LOG',
        entityType: 'audit',
        entityId: '',
        entityLabel: fullPath.endsWith('xlsx') ? 'Audit (.xlsx)' : 'Audit (.csv)',
        summary: `Export jurnal de audit pe niveluri (${fullPath.endsWith('xlsx') ? 'Excel' : 'CSV'}).`,
      };
    }
    return null;
  }

  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return null;

  // Skip routine notification polling/read ticks to keep audit focused and clean
  if (fullPath.startsWith('/api/notifications/')) {
    if (fullPath === '/api/notifications/preferences' && method === 'PUT') {
      return {
        level: 'securitate',
        severity: 'info',
        action: 'UPDATE_NOTIFICATION_PREFS',
        entityType: 'user_prefs',
        entityId: String(req.user?.id || ''),
        entityLabel: req.user?.username || '',
        summary: 'Actualizare preferințe de notificare ale contului (Aplicație / Email).',
      };
    }
    return null;
  }

  const parts = fullPath.replace(/^\/api\//, '').split('/').filter(Boolean);
  const root = parts[0] || '';
  const idMatch = parts.find((p) => /^\d+$/.test(p)) || '';
  const failed = statusCode >= 400;

  // 1. SECURITATE & AUTENTIFICARE (/api/auth/*)
  if (root === 'auth') {
    if (fullPath === '/api/auth/login') {
      const ident = String(body.username || '');
      return {
        level: 'securitate',
        severity: failed ? 'warning' : 'info',
        action: failed ? 'LOGIN_FAILED' : 'LOGIN_SUCCESS',
        entityType: 'user',
        entityId: String(req.user?.id || ''),
        entityLabel: ident || req.user?.username || '',
        summary: failed
          ? `Tentativă eșuată de autentificare pentru "${ident || 'necunoscut'}" (HTTP ${statusCode}).`
          : `Autentificare reușită în platformă (${req.user?.username || ident}).`,
      };
    }
    if (fullPath === '/api/auth/logout') {
      return {
        level: 'securitate',
        severity: 'info',
        action: 'LOGOUT',
        entityType: 'user',
        entityId: String(req.user?.id || ''),
        entityLabel: req.user?.username || '',
        summary: `Deconectare din platformă (${req.user?.username || 'sesiune'}).`,
      };
    }
    if (fullPath === '/api/auth/register') {
      return {
        level: 'securitate',
        severity: 'info',
        action: 'USER_REGISTER_REQUEST',
        entityType: 'user',
        entityId: '',
        entityLabel: String(body.username || body.email || ''),
        summary: `Cerere nouă de înregistrare cont pentru "${String(body.full_name || body.username || '')}" (rol solicitat: ${String(body.requested_role || '')}).`,
      };
    }
    if (fullPath === '/api/auth/change-password') {
      return {
        level: 'securitate',
        severity: 'warning',
        action: 'PASSWORD_CHANGED_SELF',
        entityType: 'user',
        entityId: String(req.user?.id || ''),
        entityLabel: req.user?.username || '',
        summary: `Schimbare parolă proprie pentru contul ${req.user?.username || ''}.`,
      };
    }
    if (fullPath === '/api/auth/forgot-password' || fullPath === '/api/auth/reset-password-token') {
      return {
        level: 'securitate',
        severity: 'warning',
        action: fullPath.endsWith('forgot-password') ? 'PASSWORD_RESET_REQUESTED' : 'PASSWORD_RESET_COMPLETED',
        entityType: 'user',
        entityId: '',
        entityLabel: String(body.identifier || ''),
        summary: fullPath.endsWith('forgot-password')
          ? `Solicitare cod de resetare parolă prin email pentru "${String(body.identifier || '')}".`
          : `Resetare parolă cu cod de verificare pentru "${String(body.identifier || '')}".`,
      };
    }
    if (fullPath.includes('/approve')) {
      return {
        level: 'securitate',
        severity: 'warning',
        action: 'USER_APPROVED',
        entityType: 'user',
        entityId: idMatch,
        entityLabel: `User #${idMatch}`,
        summary: `Aprobare cont utilizator #${idMatch} cu rolul "${String(body.role || 'implicit')}".`,
      };
    }
    if (fullPath.includes('/reject')) {
      return {
        level: 'securitate',
        severity: 'warning',
        action: 'USER_REJECTED',
        entityType: 'user',
        entityId: idMatch,
        entityLabel: `User #${idMatch}`,
        summary: `Respingere cerere cont utilizator #${idMatch}.`,
      };
    }
    if (fullPath.includes('/reset-password')) {
      return {
        level: 'securitate',
        severity: 'critical',
        action: 'USER_PASSWORD_RESET_ADMIN',
        entityType: 'user',
        entityId: idMatch,
        entityLabel: `User #${idMatch}`,
        summary: `Resetare parolă de către administrator pentru utilizatorul #${idMatch}.`,
      };
    }
    if (fullPath.startsWith('/api/auth/users')) {
      if (method === 'POST') {
        return {
          level: 'securitate',
          severity: 'warning',
          action: 'USER_CREATED',
          entityType: 'user',
          entityId: '',
          entityLabel: String(body.username || body.full_name || ''),
          summary: `Creare cont nou "${String(body.full_name || body.username || '')}" cu rolul "${String(body.role || '')}".`,
        };
      }
      if (method === 'PUT') {
        const isCritical = body.role === 'administrator' || body.status === 'suspended';
        return {
          level: 'securitate',
          severity: isCritical ? 'critical' : 'warning',
          action: 'USER_UPDATED',
          entityType: 'user',
          entityId: idMatch,
          entityLabel: String(body.username || body.full_name || `User #${idMatch}`),
          summary: `Actualizare detalii/rol/status pentru contul #${idMatch}${body.role ? ` (rol: ${String(body.role)})` : ''}${body.status ? ` (status: ${String(body.status)})` : ''}.`,
        };
      }
      if (method === 'DELETE') {
        return {
          level: 'securitate',
          severity: 'critical',
          action: 'USER_DELETED',
          entityType: 'user',
          entityId: idMatch,
          entityLabel: `User #${idMatch}`,
          summary: `Ștergere definitivă a contului de utilizator #${idMatch}.`,
        };
      }
    }
    return {
      level: 'securitate',
      severity: failed ? 'warning' : 'info',
      action: `AUTH_${method}`,
      entityType: 'auth',
      entityId: idMatch,
      entityLabel: fullPath,
      summary: `Operație de securitate ${method} ${fullPath}.`,
    };
  }

  // 2. ADMINISTRARE SISTEM (/api/settings/*, /api/setup/*)
  if (root === 'settings' || root === 'setup') {
    if (fullPath.startsWith('/api/settings/table-views')) {
      return {
        level: 'catalog',
        severity: 'info',
        action: method === 'DELETE' ? 'CUSTOM_VIEW_DELETED' : 'CUSTOM_VIEW_SAVED',
        entityType: 'table_view',
        entityId: idMatch,
        entityLabel: String(body.view_name || idMatch),
        summary:
          method === 'DELETE'
            ? `Ștergere vedere personalizată tabel #${idMatch}.`
            : `Salvare vedere Custom View "${String(body.view_name || '')}" pentru tabelul ${String(body.table_key || 'products')}.`,
      };
    }
    if (fullPath === '/api/settings/import-military-test-data') {
      return {
        level: 'administrare',
        severity: 'critical',
        action: 'IMPORT_MILITARY_TEST_DATA',
        entityType: 'platform',
        entityId: 'UM01482',
        entityLabel: 'Date test U.M. 01482',
        summary: 'Import set complet de date de test pentru unitate militară (U.M. 01482).',
      };
    }
    if (fullPath === '/api/settings/reset-platform') {
      return {
        level: 'administrare',
        severity: 'critical',
        action: 'PLATFORM_FULL_RESET',
        entityType: 'platform',
        entityId: 'reset',
        entityLabel: 'Resetare totală platformă',
        summary: 'Resetare completă a platformei și ștergere integrală a datelor operaționale.',
      };
    }
    if (fullPath === '/api/settings/smtp-test') {
      return {
        level: 'administrare',
        severity: failed ? 'warning' : 'info',
        action: 'SMTP_CONNECTION_TEST',
        entityType: 'smtp',
        entityId: String(body.to_email || ''),
        entityLabel: String(body.host || 'SMTP'),
        summary: `Testare conexiune server email SMTP către "${String(body.to_email || '')}".`,
      };
    }
    if (fullPath === '/api/settings' && method === 'PUT') {
      const hasSmtpChange = Object.keys(body).some((k) => k.startsWith('smtp_'));
      return {
        level: 'administrare',
        severity: hasSmtpChange ? 'critical' : 'warning',
        action: hasSmtpChange ? 'SETTINGS_AND_SMTP_UPDATED' : 'SETTINGS_UPDATED',
        entityType: 'settings',
        entityId: 'system',
        entityLabel: 'Setări instituție',
        summary: hasSmtpChange
          ? 'Actualizare setări instituție și configurare server Email SMTP.'
          : 'Actualizare setări instituție, politici aplicație și antete M.256/2024.',
      };
    }
    return {
      level: 'administrare',
      severity: fullPath.includes('complete') ? 'critical' : 'info',
      action: `${root.toUpperCase()}_${method}`,
      entityType: root,
      entityId: idMatch,
      entityLabel: String(body.name || body.code || fullPath),
      summary: `Operație de administrare sistem (${method} ${fullPath}).`,
    };
  }

  // 3. OPERAȚII DE STOC & DOCUMENTE (/api/stock/*)
  if (root === 'stock') {
    if (fullPath.includes('/parse-file')) {
      return {
        level: 'operatii',
        severity: 'info',
        action: 'STOCK_FILE_PARSED',
        entityType: 'document_file',
        entityId: '',
        entityLabel: String(body.filename || 'fișier'),
        summary: `Analiză fișier transfer/operațiune "${String(body.filename || '')}".`,
      };
    }
    if (fullPath.includes('/documents/execute')) {
      const itemsCount = Array.isArray(body.items) ? body.items.length : 0;
      return {
        level: 'operatii',
        severity: failed ? 'warning' : 'info',
        action: `DOCUMENT_${String(body.doc_type || 'TRANSFER')}`,
        entityType: 'document',
        entityId: String(body.document_no || ''),
        entityLabel: `${String(body.doc_type || 'TRANSFER')} ${String(body.document_no || '(auto)')}`.trim(),
        summary: `Execuție document oficial ${String(body.doc_type || 'TRANSFER')} (${itemsCount} poziții${body.document_no ? `, nr. ${String(body.document_no)}` : ''}).`,
      };
    }
    if (fullPath.includes('/storno')) {
      return {
        level: 'operatii',
        severity: 'warning',
        action: 'STOCK_STORNO',
        entityType: 'movement',
        entityId: idMatch,
        entityLabel: `Mișcare #${idMatch}`,
        summary: `Stornare oficială a mișcării de stoc #${idMatch} (${String(body.reason || 'fără motiv')}).`,
      };
    }
    if (fullPath.includes('/bar')) {
      return {
        level: 'operatii',
        severity: 'warning',
        action: 'STOCK_CARD_BARRED',
        entityType: 'fisa_magazie',
        entityId: `${String(body.warehouse_id || '')}-${String(body.product_id || '')}`,
        entityLabel: `OZU ${String(body.ozu_number || '')}`.trim(),
        summary: `Barare oficială Fișă de magazie cod 14-3-8 (Fi.-12 art. 20, OZU ${String(body.ozu_number || 'n/a')}).`,
      };
    }
    const opType = String(body.type || method);
    return {
      level: 'operatii',
      severity: failed ? 'warning' : opType === 'ADJUST' ? 'warning' : 'info',
      action: `STOCK_${opType}`,
      entityType: 'stock_movement',
      entityId: String(body.product_id || idMatch),
      entityLabel: String(body.document_no || `Produs #${String(body.product_id || '')}`),
      summary: `Operațiune de stoc ${opType} (cantitate: ${String(body.quantity ?? '')}${body.document_no ? `, doc: ${String(body.document_no)}` : ''}).`,
    };
  }

  // 4. CATALOG PRODUSE & GESTIUNI (/api/products/*, /api/warehouses/*, /api/global-options/*)
  if (root === 'products' || root === 'warehouses' || root === 'global-options') {
    const labelMap: Record<string, string> = {
      products: 'Produs',
      warehouses: 'Gestiune',
      'global-options': 'Opțiune produs',
    };
    const verbMap: Record<string, string> = {
      POST: 'Creare',
      PUT: 'Actualizare',
      PATCH: 'Modificare',
      DELETE: 'Ștergere',
    };
    const entLabel = String(body.name || body.code || body.barcode || `#${idMatch}`);
    return {
      level: 'catalog',
      severity: method === 'DELETE' ? 'critical' : failed ? 'warning' : 'info',
      action: `${root.toUpperCase().replace('-', '_')}_${method}`,
      entityType: root,
      entityId: idMatch,
      entityLabel: entLabel,
      summary: `${verbMap[method] || method} ${labelMap[root] || root}: "${entLabel}".`,
    };
  }

  // 5. GESTIUNE PE PERSOANĂ & VERIFICĂRI (/api/persons/*, /api/verifications/*)
  if (root === 'persons' || root === 'verifications') {
    const entLabel = String(body.full_name || body.name || body.barcode || `#${idMatch}`);
    return {
      level: 'gestiune_persoane',
      severity: method === 'DELETE' ? 'warning' : failed ? 'warning' : 'info',
      action: `${root.toUpperCase()}_${method}`,
      entityType: root,
      entityId: idMatch,
      entityLabel: entLabel,
      summary:
        root === 'persons'
          ? `Operație gestiune nominală pe persoană (${method} ${fullPath}${entLabel ? ` · ${entLabel}` : ''}).`
          : `Operație verificare și inventariere (${method} ${fullPath}).`,
    };
  }

  // 6. CONFORMITATE MApN & CASARE (/api/compliance/*)
  if (root === 'compliance') {
    let severity: AuditSeverity = failed ? 'warning' : 'info';
    let summary = `Operație conformitate MApN (${method} ${fullPath}).`;
    if (fullPath.includes('/propose-disposal')) {
      severity = 'warning';
      const cnt = Array.isArray(body.items) ? body.items.length : 1;
      summary = `Generare în lot a ${cnt} propuneri de casare din Situația amortizării HG 2139/2004.`;
    } else if (fullPath.includes('/disposals')) {
      severity = body.status === 'casat' || body.status === 'aprobat' ? 'critical' : 'warning';
      summary = `Actualizare flux declasare și casare M.207/2021 (${method} #${idMatch}${body.status ? ` -> ${String(body.status)}` : ''}).`;
    } else if (fullPath.includes('/inventories')) {
      severity = fullPath.includes('/freeze') || body.status === 'aprobata' ? 'warning' : 'info';
      summary = `Operație inventariere oficială Fi.-12 (${method} ${fullPath}).`;
    } else if (fullPath.includes('/handovers') || fullPath.includes('/guarantees')) {
      severity = 'warning';
      summary = `Operație predare-primire gestiune sau garanție gestionar M.25/2012 (${method} ${fullPath}).`;
    } else if (fullPath.includes('/damages')) {
      severity = 'warning';
      summary = `Operație dosar diferențe și răspundere materială M.64/2024 (${method} ${fullPath}).`;
    } else if (fullPath.includes('/nomenclature')) {
      severity = method === 'DELETE' ? 'warning' : 'info';
      summary = `Administrare Nomenclator HG nr. 2139/2004 (${method} ${String(body.code || idMatch)}).`;
    } else if (fullPath.includes('/serials')) {
      summary = `Evidență serii individuale Fi.-12 art. 59 (${method} ${String(body.serial_number || idMatch)}).`;
    }

    return {
      level: 'conformitate',
      severity,
      action: `COMPLIANCE_${(parts[1] || 'OP').toUpperCase()}_${method}`,
      entityType: parts[1] || 'compliance',
      entityId: idMatch,
      entityLabel: String(body.ozu_number || body.proposal_no || body.case_no || body.serial_number || body.code || idMatch),
      summary,
    };
  }

  return null;
}

export function auditMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.on('finish', () => {
    if (res.locals.auditLogged) return;
    const classified = classifyHttpAudit(req, res.statusCode);
    if (!classified) return;

    logAuditEvent({
      level: classified.level,
      severity: res.statusCode >= 500 ? 'critical' : classified.severity,
      action: classified.action,
      entity_type: classified.entityType,
      entity_id: classified.entityId,
      entity_label: classified.entityLabel,
      summary: classified.summary,
      details: {
        query: req.query && Object.keys(req.query).length ? req.query : undefined,
        body: req.method !== 'GET' ? req.body : undefined,
      },
      req,
      status_code: res.statusCode,
    });
  });

  next();
}
