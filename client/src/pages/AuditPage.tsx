import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ShieldAlert,
  ShieldCheck,
  Settings,
  ArrowLeftRight,
  Package,
  Users,
  Scale,
  Search,
  Download,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Info,
  Eye,
  X,
  Lock,
  ChevronLeft,
  ChevronRight,
  Layers,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useEscapeKey } from '../hooks/useEscapeKey';
import {
  AuditLevel,
  AuditLevelMeta,
  AuditLogEntry,
  AuditSeverity,
  AuditVerifyResult,
} from '../types';

interface AuditUserOption {
  id: number;
  username: string;
  full_name: string;
  role: string;
}

interface AuditResponse {
  total: number;
  limit: number;
  offset: number;
  allowed_levels: AuditLevelMeta[];
  level_counts: Record<string, number>;
  severity_counts: Record<string, number>;
  users_filter: AuditUserOption[];
  logs: AuditLogEntry[];
}

const LEVEL_STYLES: Record<
  AuditLevel,
  {
    icon: React.ReactNode;
    badge: string;
    cardActive: string;
    iconBg: string;
  }
> = {
  securitate: {
    icon: <ShieldAlert className="w-4 h-4" strokeWidth={1.8} />,
    badge: 'bg-rose-100/90 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
    cardActive: 'ring-2 ring-rose-400/70 bg-rose-50/70 dark:bg-rose-950/25',
    iconBg: 'bg-rose-100/90 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300',
  },
  administrare: {
    icon: <Settings className="w-4 h-4" strokeWidth={1.8} />,
    badge: 'bg-violet-100/90 text-violet-800 dark:bg-violet-950/60 dark:text-violet-200',
    cardActive: 'ring-2 ring-violet-400/70 bg-violet-50/70 dark:bg-violet-950/25',
    iconBg: 'bg-violet-100/90 text-violet-700 dark:bg-violet-900/50 dark:text-violet-300',
  },
  operatii: {
    icon: <ArrowLeftRight className="w-4 h-4" strokeWidth={1.8} />,
    badge: 'bg-sky-100/90 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200',
    cardActive: 'ring-2 ring-sky-400/70 bg-sky-50/70 dark:bg-sky-950/25',
    iconBg: 'bg-sky-100/90 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300',
  },
  catalog: {
    icon: <Package className="w-4 h-4" strokeWidth={1.8} />,
    badge: 'bg-amber-100/90 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
    cardActive: 'ring-2 ring-amber-400/70 bg-amber-50/70 dark:bg-amber-950/25',
    iconBg: 'bg-amber-100/90 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300',
  },
  gestiune_persoane: {
    icon: <Users className="w-4 h-4" strokeWidth={1.8} />,
    badge: 'bg-emerald-100/90 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
    cardActive: 'ring-2 ring-emerald-400/70 bg-emerald-50/70 dark:bg-emerald-950/25',
    iconBg: 'bg-emerald-100/90 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300',
  },
  conformitate: {
    icon: <Scale className="w-4 h-4" strokeWidth={1.8} />,
    badge: 'bg-teal-100/90 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200',
    cardActive: 'ring-2 ring-teal-400/70 bg-teal-50/70 dark:bg-teal-950/25',
    iconBg: 'bg-teal-100/90 text-teal-700 dark:bg-teal-900/50 dark:text-teal-300',
  },
};

const ROLE_LABELS: Record<string, string> = {
  administrator: 'Administrator',
  comandant: 'Comandant',
  contabil: 'Contabil',
  gestionar: 'Gestionar',
  verificator: 'Verificator',
  administrator_cladire: 'Admin clădire',
  utilizator: 'Utilizator',
};

const SEVERITY_BADGE: Record<AuditSeverity, { label: string; cls: string; icon: React.ReactNode }> = {
  info: {
    label: 'Info',
    cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    icon: <Info className="w-3 h-3" />,
  },
  warning: {
    label: 'Atenție',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200',
    icon: <AlertTriangle className="w-3 h-3" />,
  },
  critical: {
    label: 'Critic',
    cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200',
    icon: <ShieldAlert className="w-3 h-3" />,
  },
};

export const AuditPage: React.FC = () => {
  const { user, settings } = useAuth();
  const [data, setData] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [selectedLevel, setSelectedLevel] = useState<string>('all');
  const [severity, setSeverity] = useState<string>('all');
  const [userId, setUserId] = useState<string>('');
  const [outcome, setOutcome] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [offset, setOffset] = useState<number>(0);
  const limit = 50;

  // SHA-256 verification
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<AuditVerifyResult | null>(null);

  // Detail modal
  const [inspected, setInspected] = useState<AuditLogEntry | null>(null);
  useEscapeKey(() => setInspected(null), Boolean(inspected));

  const canVerifyChain =
    user?.role === 'administrator' || user?.role === 'comandant' || user?.role === 'contabil';

  const buildQueryString = useCallback(
    (includePaging = true) => {
      const qs = new URLSearchParams();
      if (selectedLevel !== 'all') qs.set('level', selectedLevel);
      if (severity !== 'all') qs.set('severity', severity);
      if (userId) qs.set('user_id', userId);
      if (outcome !== 'all') qs.set('outcome', outcome);
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      if (search.trim()) qs.set('search', search.trim());
      if (includePaging) {
        qs.set('limit', String(limit));
        qs.set('offset', String(offset));
      }
      return qs.toString();
    },
    [selectedLevel, severity, userId, outcome, fromDate, toDate, search, offset]
  );

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AuditResponse>(`/api/audit?${buildQueryString(true)}`);
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Nu s-a putut încărca jurnalul de audit.');
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    loadAudit();
  }, [loadAudit]);

  const handleVerifyIntegrity = async () => {
    setVerifying(true);
    try {
      const res = await apiFetch<AuditVerifyResult>('/api/audit/verify');
      setVerifyResult(res);
      await loadAudit();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Verificarea integrității a eșuat.');
    } finally {
      setVerifying(false);
    }
  };

  const resetFilters = () => {
    setSelectedLevel('all');
    setSeverity('all');
    setUserId('');
    setOutcome('all');
    setFromDate('');
    setToDate('');
    setSearch('');
    setOffset(0);
  };

  const handlePrintReport = () => {
    if (!data) return;
    const win = window.open('', '_blank', 'width=1050,height=780');
    if (!win) return;
    const levelLabel = (k: string) =>
      data.allowed_levels.find((l) => l.key === k)?.short_label || k;

    const rowsHtml = data.logs
      .map(
        (r) => `
        <tr>
          <td>${r.id}</td>
          <td style="white-space:nowrap">${r.created_at}</td>
          <td>${levelLabel(r.level)}</td>
          <td>${SEVERITY_BADGE[r.severity]?.label || r.severity}</td>
          <td><b>${r.action}</b><br/>${r.summary}</td>
          <td>${r.user_full_name ? `${r.user_full_name} (${r.username})` : r.username || 'Sistem'}</td>
          <td>${r.status_code}</td>
          <td style="font-family:monospace;font-size:9px">${(r.entry_hash || '').slice(0, 14)}</td>
        </tr>`
      )
      .join('');

    win.document.write(`<!DOCTYPE html>
<html lang="ro">
<head>
  <meta charset="utf-8" />
  <title>Raport Audit pe Niveluri StocGest</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: "Times New Roman", serif; color: #111; font-size: 11px; }
    .header { display:flex; justify-content:space-between; margin-bottom:10px; }
    h1 { text-align:center; font-size:15px; margin:8px 0 4px; text-transform:uppercase; }
    .meta { text-align:center; font-size:10px; color:#444; margin-bottom:12px; }
    table { width:100%; border-collapse:collapse; }
    th, td { border:1px solid #333; padding:4px 6px; text-align:left; vertical-align:top; }
    th { background:#eef2f7; font-weight:bold; }
  </style>
</head>
<body>
  <div class="header">
    <div><b>${settings.doc_header_echelon || 'MINISTERUL APĂRĂRII NAȚIONALE'}</b><br/>${settings.institution_name || 'Unitatea Militară'}</div>
    <div style="text-align:right">Generat la: ${new Date().toISOString().slice(0, 19).replace('T', ' ')}<br/>Operator: ${user?.full_name || user?.username || ''}</div>
  </div>
  <h1>Raport de audit pe niveluri al platformei StocGest</h1>
  <div class="meta">Total înregistrări filtrate: ${data.total} | Afișate în raport: ${data.logs.length} | Lanț SHA-256: ${verifyResult ? (verifyResult.valid ? 'VERIFICAT VALID' : 'ANOMALIE') : 'Activ'}</div>
  <table>
    <thead>
      <tr>
        <th>ID</th><th>Data și ora</th><th>Nivel</th><th>Severitate</th><th>Acțiune și descriere</th><th>Utilizator</th><th>HTTP</th><th>Hash SHA-256</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  const totalAllLevels = data
    ? Object.values(data.level_counts).reduce((acc, n) => acc + n, 0)
    : 0;

  const allowedLevels = data?.allowed_levels || [];
  const hasFilters =
    selectedLevel !== 'all' ||
    severity !== 'all' ||
    Boolean(userId) ||
    outcome !== 'all' ||
    Boolean(fromDate) ||
    Boolean(toDate) ||
    Boolean(search.trim());

  const pageFrom = data && data.total > 0 ? offset + 1 : 0;
  const pageTo = data ? Math.min(offset + limit, data.total) : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white tracking-tight">
            Audit pe niveluri
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Jurnal imutabil pe domenii funcționale (securitate, administrare, operații stoc, catalog, gestiune persoane, conformitate MApN), verificat prin lanț criptografic SHA-256.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canVerifyChain && (
            <button
              onClick={handleVerifyIntegrity}
              disabled={verifying}
              className="btn-primary text-xs py-2 px-3.5"
            >
              <Lock className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
              {verifying ? 'Se verifică...' : 'Verifică integritate SHA-256'}
            </button>
          )}
          <a
            href={`/api/audit/export-xlsx?${buildQueryString(false)}`}
            className="btn-soft text-xs py-2 px-3"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Excel
          </a>
          <a
            href={`/api/audit/export-csv?${buildQueryString(false)}`}
            className="btn-soft text-xs py-2 px-3"
          >
            <Download className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            CSV
          </a>
          <button onClick={handlePrintReport} className="btn-soft text-xs py-2 px-3">
            <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
            Raport A4
          </button>
          <button
            onClick={loadAudit}
            className="btn-soft text-xs py-2 px-2.5"
            title="Reîmprospătează jurnalul"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Integrity verification banner */}
      {verifyResult && (
        <div
          className={`card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            verifyResult.valid
              ? 'bg-emerald-50/80 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900/60'
              : 'bg-rose-50/80 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/60'
          }`}
        >
          <div className="flex items-start gap-3">
            {verifyResult.valid ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            )}
            <div className="text-xs">
              <div className="font-semibold text-slate-900 dark:text-white">
                {verifyResult.valid
                  ? `Lanț criptografic SHA-256 valid (${verifyResult.total_checked} înregistrări verificate integral)`
                  : `Anomalie de integritate detectată pe ${verifyResult.broken_ids.length} înregistrări (ID: ${verifyResult.broken_ids.join(', ')})`}
              </div>
              <div className="text-slate-600 dark:text-slate-300 mt-0.5 font-mono">
                Ultima amprentă SHA-256: {verifyResult.last_hash}
              </div>
            </div>
          </div>
          <button
            onClick={() => setVerifyResult(null)}
            className="p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 self-end sm:self-center"
            title="Închide mesajul"
          >
            <X className="w-4 h-4 text-slate-500" />
          </button>
        </div>
      )}

      {/* Level selector cards */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
            <Layers className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            Niveluri de audit disponibile pentru rolul tău ({allowedLevels.length} din 6)
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              onClick={() => {
                setSelectedLevel('all');
                setOffset(0);
              }}
              className={`px-3 py-1 rounded-full font-medium transition ${
                selectedLevel === 'all'
                  ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              Toate nivelurile ({totalAllLevels})
            </button>
            {data && (
              <div className="hidden sm:flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full bg-rose-100/80 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                  Critice: {data.severity_counts.critical || 0}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-100/80 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  Atenție: {data.severity_counts.warning || 0}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Info: {data.severity_counts.info || 0}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {allowedLevels.map((lv) => {
            const st = LEVEL_STYLES[lv.key];
            const count = data?.level_counts[lv.key] ?? 0;
            const active = selectedLevel === lv.key;
            return (
              <button
                key={lv.key}
                onClick={() => {
                  setSelectedLevel(active ? 'all' : lv.key);
                  setOffset(0);
                }}
                className={`card p-4 text-left transition hover:shadow-sm ${
                  active ? st.cardActive : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`p-2 rounded-xl shrink-0 ${st.iconBg}`}>{st.icon}</span>
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {lv.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                        {lv.description}
                      </div>
                    </div>
                  </div>
                  <span className="text-lg font-semibold text-slate-900 dark:text-white tabular-nums shrink-0 pl-2">
                    {count}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters bar */}
      <div className="card p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-3 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder="Caută după rezumat, acțiune, utilizator, IP sau rută..."
              className="input-field pl-9 text-xs"
            />
          </div>

          <select
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              setOffset(0);
            }}
            className="input-field text-xs lg:col-span-2"
          >
            <option value="all">Severitate: toate</option>
            <option value="critical">Critic</option>
            <option value="warning">Atenție</option>
            <option value="info">Info</option>
          </select>

          <select
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              setOffset(0);
            }}
            className="input-field text-xs lg:col-span-2"
          >
            <option value="">Utilizator: toți</option>
            {(data?.users_filter || []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name} ({u.username})
              </option>
            ))}
          </select>

          <select
            value={outcome}
            onChange={(e) => {
              setOutcome(e.target.value);
              setOffset(0);
            }}
            className="input-field text-xs lg:col-span-2"
          >
            <option value="all">Rezultat: toate</option>
            <option value="success">Reușite (HTTP &lt; 400)</option>
            <option value="error">Eșuate / respinse (HTTP &gt;= 400)</option>
          </select>

          <div className="lg:col-span-3 grid grid-cols-2 gap-1.5 min-w-0">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setOffset(0);
              }}
              className="input-field text-xs px-2 min-w-0 w-full"
              title="De la data"
            />
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setOffset(0);
              }}
              className="input-field text-xs px-2 min-w-0 w-full"
              title="Până la data"
            />
          </div>
        </div>

        {hasFilters && (
          <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100 dark:border-night-border">
            <span className="text-slate-500 dark:text-slate-400">
              Se afișează {data?.total ?? 0} evenimente conform filtrelor active.
            </span>
            <button
              onClick={resetFilters}
              className="text-sky-700 dark:text-sky-300 hover:underline font-medium"
            >
              Resetează toate filtrele
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="card p-4 bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-200 text-xs">
          {error}
        </div>
      )}

      {/* Audit table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50/90 dark:bg-night-surface border-b border-slate-200/80 dark:border-night-border text-slate-500 dark:text-slate-400">
                <th className="text-left font-medium px-4 py-3 whitespace-nowrap">Data și ora</th>
                <th className="text-left font-medium px-3 py-3 whitespace-nowrap">Nivel</th>
                <th className="text-left font-medium px-3 py-3 whitespace-nowrap">Severitate</th>
                <th className="text-left font-medium px-3 py-3">Acțiune și descriere</th>
                <th className="text-left font-medium px-3 py-3 whitespace-nowrap">Utilizator</th>
                <th className="text-left font-medium px-3 py-3 whitespace-nowrap">HTTP / IP</th>
                <th className="text-right font-medium px-4 py-3 whitespace-nowrap">Detalii</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-night-border">
              {loading && !data ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Se încarcă evenimentele de audit...
                  </td>
                </tr>
              ) : !data || data.logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Nu există evenimente de audit care să corespundă criteriilor selectate.
                  </td>
                </tr>
              ) : (
                data.logs.map((row) => {
                  const lvStyle = LEVEL_STYLES[row.level];
                  const lvMeta = allowedLevels.find((l) => l.key === row.level);
                  const sev = SEVERITY_BADGE[row.severity] || SEVERITY_BADGE.info;
                  const isErr = row.status_code >= 400;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => setInspected(row)}
                      className="hover:bg-slate-50/80 dark:hover:bg-night-card/60 cursor-pointer transition"
                    >
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        <div>{row.created_at}</div>
                        <div className="text-[10px] text-slate-400">#{row.id}</div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${lvStyle.badge}`}
                        >
                          {lvMeta?.short_label || row.level}
                        </span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${sev.cls}`}
                        >
                          {sev.icon}
                          {sev.label}
                        </span>
                      </td>
                      <td className="px-3 py-3 max-w-md">
                        <div className="font-medium text-slate-900 dark:text-white leading-snug">
                          {row.summary}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-slate-400 font-mono">
                          <span>{row.action}</span>
                          {row.entity_label && (
                            <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-sans">
                              {row.entity_label}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {row.user_full_name || row.username || 'Sistem'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {row.user_role ? ROLE_LABELS[row.user_role] || row.user_role : 'Automat'}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap font-mono text-[11px]">
                        <span
                          className={`px-1.5 py-0.5 rounded font-semibold ${
                            isErr
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                          }`}
                        >
                          {row.http_method ? `${row.http_method} ` : ''}
                          {row.status_code}
                        </span>
                        {row.ip_address && (
                          <div className="text-[10px] text-slate-400 mt-0.5">{row.ip_address}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspected(row);
                          }}
                          className="btn-soft py-1 px-2 text-[11px]"
                        >
                          <Eye className="w-3.5 h-3.5" /> Inspectează
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && data.total > 0 && (
          <div className="px-4 py-3 border-t border-slate-100 dark:border-night-border flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <div>
              Afișare {pageFrom} .. {pageTo} din {data.total} evenimente
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setOffset((o) => Math.max(0, o - limit))}
                disabled={offset === 0}
                className="btn-soft py-1 px-2.5 text-xs disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Anterioară
              </button>
              <button
                onClick={() => setOffset((o) => o + limit)}
                disabled={offset + limit >= data.total}
                className="btn-soft py-1 px-2.5 text-xs disabled:opacity-40"
              >
                Următoare <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Inspection Modal via Portal */}
      {inspected &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setInspected(null)}
          >
            <div
              className="card w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden bg-white dark:bg-night-surface"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200/80 dark:border-night-border flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={`p-2 rounded-xl ${LEVEL_STYLES[inspected.level].iconBg}`}>
                    {LEVEL_STYLES[inspected.level].icon}
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      Eveniment audit #{inspected.id} ({inspected.action})
                    </h2>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {inspected.created_at}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setInspected(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4 text-slate-500" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-night-card border border-slate-200/70 dark:border-night-border">
                  <div className="text-[11px] text-slate-400 uppercase tracking-wide mb-1">
                    Descriere eveniment
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white">
                    {inspected.summary}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-night-card/60 border border-slate-200/60 dark:border-night-border">
                    <div className="text-[11px] text-slate-400 mb-0.5">Nivel și severitate</div>
                    <div className="flex items-center gap-2 mt-1">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${LEVEL_STYLES[inspected.level].badge}`}
                      >
                        {allowedLevels.find((l) => l.key === inspected.level)?.label ||
                          inspected.level}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${SEVERITY_BADGE[inspected.severity].cls}`}
                      >
                        {SEVERITY_BADGE[inspected.severity].label}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-night-card/60 border border-slate-200/60 dark:border-night-border">
                    <div className="text-[11px] text-slate-400 mb-0.5">Operator și rol</div>
                    <div className="font-medium text-slate-900 dark:text-white">
                      {inspected.user_full_name || inspected.username || 'Sistem'}
                      {inspected.username ? ` (${inspected.username})` : ''}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Rol: {ROLE_LABELS[inspected.user_role] || inspected.user_role || 'Automat'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-night-card/60 border border-slate-200/60 dark:border-night-border">
                    <div className="text-[11px] text-slate-400 mb-0.5">Entitate vizată</div>
                    <div className="font-medium text-slate-900 dark:text-white">
                      {inspected.entity_label || inspected.entity_type || 'N/A'}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {inspected.entity_type} {inspected.entity_id ? `#${inspected.entity_id}` : ''}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-night-card/60 border border-slate-200/60 dark:border-night-border">
                    <div className="text-[11px] text-slate-400 mb-0.5">Cerere HTTP și sursă</div>
                    <div className="font-mono text-slate-900 dark:text-white truncate">
                      {inspected.http_method || 'INTERN'} {inspected.request_path || 'seed'} (
                      {inspected.status_code})
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      IP: {inspected.ip_address || 'local'}
                    </div>
                  </div>
                </div>

                {/* Cryptographic SHA-256 chain */}
                <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50 space-y-1.5">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                    <ShieldCheck className="w-4 h-4" />
                    Lanț criptografic SHA-256 (anti-alterare)
                  </div>
                  <div className="font-mono text-[11px] break-all text-slate-600 dark:text-slate-300">
                    <span className="text-slate-400">Anterior: </span>
                    {inspected.prev_hash}
                  </div>
                  <div className="font-mono text-[11px] break-all text-slate-800 dark:text-slate-100">
                    <span className="text-slate-400">Curent:   </span>
                    {inspected.entry_hash}
                  </div>
                </div>

                {/* Sanitized details JSON */}
                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Detalii tehnice sanitizate (parolele și secretele sunt mascate automat)
                  </div>
                  <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-56">
                    {JSON.stringify(inspected.details || {}, null, 2)}
                  </pre>
                </div>
              </div>

              <div className="px-5 py-3 border-t border-slate-200/80 dark:border-night-border flex justify-end">
                <button onClick={() => setInspected(null)} className="btn-soft text-xs py-1.5 px-4">
                  Închide (Esc)
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
