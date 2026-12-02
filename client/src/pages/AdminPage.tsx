import React, { useEffect, useState, useCallback } from 'react';
import {
  UserCheck,
  UserX,
  Users,
  Settings,
  Database,
  Download,
  Plus,
  Trash2,
  X,
  CheckCircle2,
  Clock,
  Shield,
  Wand2,
  ShieldAlert,
  RotateCcw,
  PackagePlus,
  Building2,
  Layers,
  Activity,
  FileText,
  RefreshCw,
  Pencil,
  KeyRound,
  Mail,
  Send,
  Copy,
  Check,
} from 'lucide-react';
import { apiFetch, downloadFile } from '../api/client';
import { EmailLogItem, User, UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { PasswordStrengthInput } from '../components/PasswordStrengthInput';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface SystemInfo {
  mode: string;
  node_version: string;
  platform: string;
  hostname: string;
  uptime_seconds: number;
  db_path: string;
  db_size_bytes: number;
  counts: {
    users: number;
    pending_users: number;
    warehouses: number;
    products: number;
    movements: number;
    scan_logs: number;
  };
}

interface DiagnosticCheck {
  key?: string;
  id?: string;
  label?: string;
  name?: string;
  status: 'ok' | 'warn' | 'warning' | 'error';
  details?: string;
  detail?: string;
}

interface DiagnosticsResponse {
  version: string;
  checked_at: string;
  overall?: 'ok' | 'warn' | 'warning' | 'error';
  overall_status?: 'ok' | 'warn' | 'warning' | 'error';
  checks: DiagnosticCheck[];
}

interface MilitaryImportSummary {
  buildings: number;
  warehouse_types: number;
  warehouses: number;
  users_created: number;
  global_options: number;
  products: number;
  stock_levels: number;
  persons: number;
  person_assignments: number;
  verifier_scopes: number;
}

interface AdminPageProps {
  onOpenInstaller?: () => void;
  onDataMutated?: () => Promise<void> | void;
}

function roleLabel(role?: UserRole): string {
  switch (role) {
    case 'administrator':
      return 'Administrator';
    case 'comandant':
      return 'Comandant unitate';
    case 'contabil':
      return 'Contabil financiar';
    case 'gestionar':
      return 'Gestionar';
    case 'verificator':
      return 'Verificator';
    case 'administrator_cladire':
    case 'utilizator':
    default:
      return 'Administrator clădire';
  }
}

export const AdminPage: React.FC<AdminPageProps> = ({ onOpenInstaller, onDataMutated }) => {
  const { user: currentUser, refreshSession, logout, refreshSetupStatus } = useAuth();
  const [tab, setTab] = useState<'users' | 'settings' | 'data' | 'system'>('users');

  const [users, setUsers] = useState<User[]>([]);
  const [roleSelections, setRoleSelections] = useState<Record<number, UserRole>>({});
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsResponse | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Military test data import & Platform reset state
  const [importingMilitary, setImportingMilitary] = useState(false);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [importResult, setImportResult] = useState<MilitaryImportSummary | null>(null);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetSubmitted, setResetSubmitted] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Create user modal
  const [showCreateUser, setShowCreateUser] = useState(false);
  useEscapeKey(() => setShowCreateUser(false), showCreateUser);
  const [uName, setUName] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uDept, setUDept] = useState('');
  const [uRole, setURole] = useState<UserRole>('administrator_cladire');
  const [uPass, setUPass] = useState('');
  const [uMustChange, setUMustChange] = useState(true);
  const [uSendEmail, setUSendEmail] = useState(true);
  const [uSubmitted, setUSubmitted] = useState(false);
  const [uErr, setUErr] = useState<string | null>(null);

  // Edit user & Admin reset password modal
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editModalTab, setEditModalTab] = useState<'details' | 'password'>('details');
  useEscapeKey(() => setEditingUser(null), Boolean(editingUser));
  const [eFullName, setEFullName] = useState('');
  const [eUsername, setEUsername] = useState('');
  const [eEmail, setEEmail] = useState('');
  const [eDept, setEDept] = useState('');
  const [eRole, setERole] = useState<UserRole>('administrator_cladire');
  const [eStatus, setEStatus] = useState<User['status']>('approved');
  const [eMustChange, setEMustChange] = useState(false);
  const [eSaving, setESaving] = useState(false);
  const [eErr, setEErr] = useState<string | null>(null);

  // Password reset state inside edit modal
  const [resetMode, setResetMode] = useState<'auto' | 'manual'>('auto');
  const [resetManualPass, setResetManualPass] = useState('');
  const [resetMustChange, setResetMustChange] = useState(true);
  const [resetSendEmail, setResetSendEmail] = useState(true);
  const [resettingPass, setResettingPass] = useState(false);
  const [resetResult, setResetResult] = useState<{
    password: string;
    email_sent: boolean;
    email_reason?: string;
  } | null>(null);
  const [copiedPass, setCopiedPass] = useState(false);

  // SMTP test & Email logs
  const [smtpTestEmail, setSmtpTestEmail] = useState('');
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [smtpTestResult, setSmtpTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [emailLogs, setEmailLogs] = useState<EmailLogItem[]>([]);
  const [emailLogsLoading, setEmailLogsLoading] = useState(false);

  const loadUsers = useCallback(async () => {
    try {
      const data = await apiFetch<{ users: User[] }>('/api/auth/users');
      setUsers(data.users);
      const map: Record<number, UserRole> = {};
      for (const u of data.users) {
        const raw = (u.status === 'pending' ? u.requested_role || 'administrator_cladire' : u.role) as UserRole;
        map[u.id] = raw === 'utilizator' ? 'administrator_cladire' : raw;
      }
      setRoleSelections(map);
    } catch {
      // ignore
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const data = await apiFetch<{ settings: Record<string, string> }>('/api/settings');
      setSettings(data.settings);
    } catch {
      // ignore
    }
  }, []);

  const loadSystem = useCallback(async () => {
    try {
      const data = await apiFetch<SystemInfo>('/api/settings/system-info');
      setSysInfo(data);
    } catch {
      // ignore
    }
  }, []);

  const loadDiagnostics = useCallback(async () => {
    setDiagLoading(true);
    try {
      const data = await apiFetch<DiagnosticsResponse>('/api/settings/diagnostics');
      setDiagnostics(data);
    } catch {
      setDiagnostics(null);
    } finally {
      setDiagLoading(false);
    }
  }, []);

  const loadEmailLogs = useCallback(async () => {
    setEmailLogsLoading(true);
    try {
      const data = await apiFetch<{ logs: EmailLogItem[] }>('/api/settings/email-logs?limit=30');
      setEmailLogs(data.logs || []);
    } catch {
      setEmailLogs([]);
    } finally {
      setEmailLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
    loadSettings();
    loadSystem();
    loadDiagnostics();
    loadEmailLogs();
  }, [loadUsers, loadSettings, loadSystem, loadDiagnostics, loadEmailLogs]);

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 5000);
  };

  const handleApprove = async (u: User) => {
    const role = roleSelections[u.id] || u.requested_role || 'administrator_cladire';
    try {
      await apiFetch(`/api/auth/users/${u.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      showTempNotice(`Contul "${u.full_name}" a fost aprobat cu rolul ${roleLabel(role)}.`);
      await loadUsers();
      await refreshSession();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la aprobare.');
    }
  };

  const handleReject = async (u: User) => {
    const reason = window.prompt(`Motiv respingere pentru ${u.full_name} (opțional):`, '');
    if (reason === null) return;
    try {
      await apiFetch(`/api/auth/users/${u.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      showTempNotice(`Cererea lui "${u.full_name}" a fost respinsă.`);
      await loadUsers();
      await refreshSession();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la respingere.');
    }
  };

  const handleUpdateUserRoleOrStatus = async (
    u: User,
    patch: { role?: UserRole; status?: User['status'] }
  ) => {
    try {
      await apiFetch(`/api/auth/users/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      showTempNotice(`Contul "${u.full_name}" a fost actualizat.`);
      await loadUsers();
      await refreshSession();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la actualizare.');
    }
  };

  const handleDeleteUser = async (u: User) => {
    if (!window.confirm(`Ștergi definitiv contul "${u.full_name}" (${u.username})?`)) return;
    try {
      await apiFetch(`/api/auth/users/${u.id}`, { method: 'DELETE' });
      showTempNotice('Utilizator șters.');
      await loadUsers();
      await refreshSession();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la ștergere.');
    }
  };

  const openEditUserModal = (u: User, initialTab: 'details' | 'password' = 'details') => {
    const normalizedRole = (u.role === 'utilizator' ? 'administrator_cladire' : u.role) as UserRole;
    setEditingUser(u);
    setEditModalTab(initialTab);
    setEFullName(u.full_name || '');
    setEUsername(u.username || '');
    setEEmail(u.email || '');
    setEDept(u.department || '');
    setERole(normalizedRole);
    setEStatus(u.status);
    setEMustChange(Boolean(u.must_change_password));
    setEErr(null);
    setResetMode('auto');
    setResetManualPass('');
    setResetMustChange(true);
    setResetSendEmail(true);
    setResetResult(null);
    setCopiedPass(false);
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEErr(null);
    if (!eFullName.trim() || !eUsername.trim() || !eEmail.trim()) {
      setEErr('Completați numele complet, utilizatorul și adresa de email.');
      return;
    }
    setESaving(true);
    try {
      const isSelf = editingUser.id === currentUser?.id;
      await apiFetch(`/api/auth/users/${editingUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          full_name: eFullName.trim(),
          username: eUsername.trim(),
          email: eEmail.trim(),
          department: eDept.trim(),
          ...(isSelf ? {} : { role: eRole, status: eStatus }),
          must_change_password: eMustChange,
        }),
      });
      showTempNotice(`Datele contului "${eFullName.trim()}" au fost actualizate.`);
      setEditingUser(null);
      await loadUsers();
      await refreshSession();
    } catch (err: unknown) {
      setEErr(err instanceof Error ? err.message : 'Eroare la salvarea detaliilor utilizatorului.');
    } finally {
      setESaving(false);
    }
  };

  const handleResetUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEErr(null);
    setResetResult(null);

    if (resetMode === 'manual' && !resetManualPass.trim()) {
      setEErr('Introduceți noua parolă sau selectați generarea automată.');
      return;
    }

    setResettingPass(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        generated_password: string;
        email_result?: { sent?: boolean; reason?: string } | null;
      }>(`/api/auth/users/${editingUser.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({
          auto_generate: resetMode === 'auto',
          new_password: resetMode === 'manual' ? resetManualPass : undefined,
          must_change_password: resetMustChange,
          send_email: resetSendEmail,
        }),
      });
      setResetResult({
        password: res.generated_password,
        email_sent: Boolean(res.email_result?.sent),
        email_reason: res.email_result?.reason,
      });
      setResetManualPass('');
      showTempNotice(`Parola contului "${editingUser.full_name}" a fost resetată.`);
      await loadUsers();
      await loadEmailLogs();
    } catch (err: unknown) {
      setEErr(err instanceof Error ? err.message : 'Eroare la resetarea parolei.');
    } finally {
      setResettingPass(false);
    }
  };

  const handleCopyPassword = async (pwd: string) => {
    try {
      await navigator.clipboard.writeText(pwd);
      setCopiedPass(true);
      setTimeout(() => setCopiedPass(false), 2000);
    } catch {
      // fallback ignore
    }
  };

  const handleSendSmtpTest = async () => {
    const target = smtpTestEmail.trim() || currentUser?.email || '';
    if (!target || !target.includes('@')) {
      setSmtpTestResult({ ok: false, text: 'Introduceți o adresă de email validă pentru test.' });
      return;
    }
    setSmtpTesting(true);
    setSmtpTestResult(null);
    try {
      const res = await apiFetch<{ ok: boolean; sent?: boolean; message?: string; reason?: string; error?: string }>(
        '/api/settings/smtp-test',
        {
          method: 'POST',
          body: JSON.stringify({
            to_email: target,
            host: settings.smtp_host || undefined,
            port: settings.smtp_port ? Number(settings.smtp_port) : undefined,
            secure: settings.smtp_secure === 'true',
            user: settings.smtp_user || undefined,
            pass: settings.smtp_pass || undefined,
            from_email: settings.smtp_from_email || undefined,
            from_name: settings.smtp_from_name || undefined,
          }),
        }
      );
      setSmtpTestResult({
        ok: Boolean(res.ok && res.sent !== false),
        text: res.message || res.error || (res.reason ? `Eroare SMTP: ${res.reason}` : 'Test finalizat.'),
      });
      await loadEmailLogs();
    } catch (err: unknown) {
      setSmtpTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Eroare la testarea conexiunii SMTP.',
      });
      await loadEmailLogs();
    } finally {
      setSmtpTesting(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUSubmitted(true);
    setUErr(null);

    if (!uName.trim() || !uUsername.trim() || !uEmail.trim() || !uPass) {
      setUErr('Completați toate câmpurile obligatorii evidențiate.');
      return;
    }

    try {
      const created = await apiFetch<{ email_sent?: boolean }>('/api/auth/users', {
        method: 'POST',
        body: JSON.stringify({
          full_name: uName.trim(),
          username: uUsername.trim(),
          email: uEmail.trim(),
          department: uDept.trim(),
          role: uRole,
          password: uPass,
          must_change_password: uMustChange,
          send_email: uSendEmail,
        }),
      });
      setShowCreateUser(false);
      setUSubmitted(false);
      setUName('');
      setUUsername('');
      setUEmail('');
      setUDept('');
      setUPass('');
      showTempNotice(
        created.email_sent
          ? 'Cont nou creat, aprobat și notificat prin email SMTP.'
          : 'Cont nou creat și aprobat.'
      );
      loadUsers();
      loadEmailLogs();
    } catch (err: unknown) {
      setUErr(err instanceof Error ? err.message : 'Eroare la creare.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      showTempNotice('Setările instituției au fost salvate.');
      refreshSession();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la salvarea setărilor.');
    }
  };

  const handleImportMilitaryData = async () => {
    setDataError(null);
    setImportingMilitary(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        summary: MilitaryImportSummary;
      }>('/api/settings/import-military-test-data', {
        method: 'POST',
      });
      setImportResult(res.summary);
      setImportConfirmOpen(false);
      showTempNotice(res.message);
      await Promise.all([loadUsers(), loadSettings(), loadSystem(), refreshSession()]);
      if (onDataMutated) await onDataMutated();
    } catch (err: unknown) {
      setDataError(err instanceof Error ? err.message : 'Eroare la importul datelor de test.');
    } finally {
      setImportingMilitary(false);
    }
  };

  const handleResetPlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetSubmitted(true);
    setDataError(null);

    if (resetConfirmText.trim() !== 'RESET') {
      setDataError('Introduceți exact cuvântul RESET în câmpul de confirmare.');
      return;
    }

    setResetting(true);
    try {
      await apiFetch('/api/settings/reset-platform', {
        method: 'POST',
        body: JSON.stringify({ confirmation: 'RESET' }),
      });
      await logout();
      await refreshSetupStatus();
    } catch (err: unknown) {
      setDataError(err instanceof Error ? err.message : 'Eroare la resetarea platformei.');
      setResetting(false);
    }
  };

  const pendingUsers = users.filter((u) => u.status === 'pending');

  const statusBadge = (s: User['status']) => {
    if (s === 'approved') return <span className="badge-mint">Aprobat</span>;
    if (s === 'pending') return <span className="badge-peach">În așteptare</span>;
    if (s === 'rejected') return <span className="badge-rose">Respins</span>;
    return <span className="badge-slate">Suspendat</span>;
  };

  return (
    <div className="space-y-6">
      {onOpenInstaller && (
        <div className="card p-4 bg-gradient-to-r from-sky-50/90 via-violet-50/70 to-emerald-50/70 dark:from-indigo-500/10 dark:via-violet-500/10 dark:to-sky-500/10 border-sky-200/80 dark:border-indigo-400/20 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="p-2.5 rounded-xl bg-white/80 dark:bg-night-card text-sky-600 dark:text-indigo-300 shadow-xs shrink-0">
              <Wand2 className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Asistent instalare și configurare platformă
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Configurează ghidat în 6 pași adresa instituției, pavilioanele, tipurile de gestiuni, responsabilii, gestiunile și politicile platformei.
              </p>
            </div>
          </div>
          <button onClick={onOpenInstaller} className="btn-primary text-xs shrink-0">
            <Wand2 className="w-3.5 h-3.5" /> Deschide asistentul
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Administrare sistem</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Aprobă conturi, setează datele unității, importă setul de test militar, resetează platforma sau descarcă backup SQLite.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-night-surface">
          <button
            onClick={() => setTab('users')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === 'users'
                ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> Utilizatori
            {pendingUsers.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200 text-[10px]">
                {pendingUsers.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab('settings')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === 'settings'
                ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Settings className="w-3.5 h-3.5" /> Setări instituție
          </button>
          <button
            onClick={() => setTab('data')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === 'data'
                ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <PackagePlus className="w-3.5 h-3.5" /> Date test și resetare
          </button>
          <button
            onClick={() => setTab('system')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === 'system'
                ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Database className="w-3.5 h-3.5" /> Sistem și backup
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-teal-400/35 px-4 py-2.5 text-xs text-emerald-800 dark:text-indigo-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: USERS & APPROVALS */}
      {tab === 'users' && (
        <div className="space-y-5">
          {/* Pending Approval Queue */}
          <div className="card p-5 space-y-4 border-amber-200/80 dark:border-amber-400/25">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-amber-100/90 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300">
                  <Clock className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold">Cereri în așteptarea aprobării</h3>
                  <p className="text-xs text-slate-400 dark:text-slate-400">
                    Conturile noi create prin înregistrare necesită aprobarea unui Administrator.
                  </p>
                </div>
              </div>
              <span className="badge-peach">{pendingUsers.length} în așteptare</span>
            </div>

            {pendingUsers.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-400 py-3">
                Nu există cereri de conturi în așteptare în acest moment.
              </p>
            ) : (
              <div className="space-y-2.5">
                {pendingUsers.map((u) => (
                  <div
                    key={u.id}
                    className="p-3.5 rounded-xl bg-amber-50/50 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-400/25 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-medium">{u.full_name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{u.username}</span> · {u.email}
                        {u.department ? ` · ${u.department}` : ''}
                      </div>
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                        Rol solicitat: <span className="font-semibold">{roleLabel(u.requested_role)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={roleSelections[u.id] || 'administrator_cladire'}
                        onChange={(e) =>
                          setRoleSelections((prev) => ({
                            ...prev,
                            [u.id]: e.target.value as UserRole,
                          }))
                        }
                        className="input-field w-44 py-1.5 text-xs"
                        title="Rol atribuit la aprobare"
                      >
                        <option value="administrator_cladire">Administrator clădire</option>
                        <option value="verificator">Verificator</option>
                        <option value="gestionar">Gestionar</option>
                        <option value="contabil">Contabil financiar</option>
                        <option value="comandant">Comandant unitate</option>
                        <option value="administrator">Administrator</option>
                      </select>

                      <button onClick={() => handleApprove(u)} className="btn-pastel-mint text-xs">
                        <UserCheck className="w-3.5 h-3.5" /> Aprobă cont
                      </button>
                      <button onClick={() => handleReject(u)} className="btn-pastel-rose text-xs">
                        <UserX className="w-3.5 h-3.5" /> Respinge
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* All Users Table */}
          <div className="card overflow-hidden">
            <div className="p-4 border-b border-slate-200/70 dark:border-night-border flex items-center justify-between">
              <h3 className="text-sm font-semibold">Toți utilizatorii ({users.length})</h3>
              <button
                onClick={() => {
                  setUErr(null);
                  setUSubmitted(false);
                  setShowCreateUser(true);
                }}
                className="btn-primary text-xs"
              >
                <Plus className="w-3.5 h-3.5" /> Creează cont direct
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 dark:text-slate-400 border-b border-slate-200/70 dark:border-night-border">
                  <tr>
                    <th className="py-3 px-4 font-medium">Nume & alocare</th>
                    <th className="py-3 px-4 font-medium">Utilizator / Email</th>
                    <th className="py-3 px-4 font-medium">Rol</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Acțiuni</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                  {users.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    const normalizedRole = u.role === 'utilizator' ? 'administrator_cladire' : u.role;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/60 dark:hover:bg-night-surface/50">
                        <td className="py-3 px-4">
                          <div className="font-medium flex items-center gap-1.5">
                            {u.full_name}
                            {isSelf && <span className="badge-sky text-[10px]">Tu</span>}
                          </div>
                          <div className="text-[11px] text-slate-400 dark:text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span>{u.department || 'Fără departament'}</span>
                            {u.building_name && (
                              <span className="badge-peach text-[10px]">
                                <Building2 className="w-2.5 h-2.5" /> {u.building_code}
                              </span>
                            )}
                            {u.warehouse_type_name && (
                              <span className="badge-sky text-[10px]">
                                <Layers className="w-2.5 h-2.5" /> {u.warehouse_type_name}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono">{u.username}</div>
                          <div className="text-[11px] text-slate-400 dark:text-slate-400">{u.email}</div>
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={normalizedRole}
                            disabled={isSelf}
                            onChange={(e) =>
                              handleUpdateUserRoleOrStatus(u, { role: e.target.value as UserRole })
                            }
                            className="input-field py-1 px-2 text-xs w-44"
                          >
                            <option value="administrator">Administrator</option>
                            <option value="comandant">Comandant unitate</option>
                            <option value="contabil">Contabil financiar</option>
                            <option value="gestionar">Gestionar</option>
                            <option value="verificator">Verificator</option>
                            <option value="administrator_cladire">Administrator clădire</option>
                          </select>
                        </td>
                        <td className="py-3 px-4">{statusBadge(u.status)}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditUserModal(u, 'details')}
                              className="p-1.5 rounded-lg text-sky-600 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-500/20"
                              title="Editează detalii utilizator"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditUserModal(u, 'password')}
                              className="p-1.5 rounded-lg text-violet-600 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-500/20"
                              title="Resetează parolă"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                            {u.status !== 'approved' && (
                              <button
                                onClick={() => handleApprove(u)}
                                className="btn-pastel-mint text-[11px] py-1 px-2"
                              >
                                Activează
                              </button>
                            )}
                            {u.status === 'approved' && !isSelf && (
                              <button
                                onClick={() =>
                                  handleUpdateUserRoleOrStatus(u, { status: 'suspended' })
                                }
                                className="btn-pastel-peach text-[11px] py-1 px-2"
                              >
                                Suspendă
                              </button>
                            )}
                            {!isSelf && (
                              <button
                                onClick={() => handleDeleteUser(u)}
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/20"
                                title="Șterge utilizator"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: INSTITUTION SETTINGS */}
      {tab === 'settings' && (
        <div className="space-y-5 max-w-4xl">
        <form onSubmit={handleSaveSettings} className="card p-6 space-y-4">
          <h3 className="text-sm font-semibold">Date instituție și configurare aplicație</h3>

          <div>
            <label className="block text-xs font-medium mb-1">Denumire instituție</label>
            <input
              type="text"
              value={settings.institution_name || ''}
              onChange={(e) => setSettings({ ...settings, institution_name: e.target.value })}
              className="input-field"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">CUI / CIF</label>
              <input
                type="text"
                value={settings.institution_cui || ''}
                onChange={(e) => setSettings({ ...settings, institution_cui: e.target.value })}
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Format implicit cod de bare</label>
              <select
                value={settings.barcode_default_format || 'CODE128'}
                onChange={(e) =>
                  setSettings({ ...settings, barcode_default_format: e.target.value })
                }
                className="input-field"
              >
                <option value="CODE128">CODE 128</option>
                <option value="EAN13">EAN-13</option>
                <option value="CODE39">CODE 39</option>
                <option value="QR">QR Code</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Prefix cod de bare (CODE128/39)</label>
              <input
                type="text"
                value={settings.barcode_prefix || 'INST'}
                onChange={(e) => setSettings({ ...settings, barcode_prefix: e.target.value })}
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Prefix EAN-13 intern (200-299)</label>
              <input
                type="text"
                maxLength={3}
                value={settings.ean13_prefix || '200'}
                onChange={(e) => setSettings({ ...settings, ean13_prefix: e.target.value })}
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Următorul nr. secvențial</label>
              <input
                type="number"
                min={1}
                value={settings.barcode_next_sequence || '1'}
                onChange={(e) =>
                  setSettings({ ...settings, barcode_next_sequence: e.target.value })
                }
                className="input-field font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Adresă instituție</label>
            <input
              type="text"
              value={settings.institution_address || ''}
              onChange={(e) => setSettings({ ...settings, institution_address: e.target.value })}
              className="input-field"
            />
          </div>

          <div className="space-y-2.5 pt-2">
            <label className="flex items-center gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allow_self_registration === 'true'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    allow_self_registration: e.target.checked ? 'true' : 'false',
                  })
                }
                className="rounded"
              />
              <span>Permite înregistrarea de conturi noi (cu aprobare obligatorie de Administrator)</span>
            </label>
            <label className="flex items-center gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allow_negative_stock === 'true'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    allow_negative_stock: e.target.checked ? 'true' : 'false',
                  })
                }
                className="rounded"
              />
              <span>Permite stoc negativ la operațiunile de ieșire</span>
            </label>
            <label className="flex items-center gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={settings.require_document_no === 'true'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    require_document_no: e.target.checked ? 'true' : 'false',
                  })
                }
                className="rounded"
              />
              <span>Impune număr de document justificativ la fiecare mișcare de stoc (alocare secvențială automată)</span>
            </label>
          </div>

          <div className="pt-4 border-t border-slate-200/70 dark:border-night-border space-y-3">
            <h4 className="text-xs font-semibold flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
              <FileText className="w-4 h-4" /> Șabloane antete și semnături documente (Ordin M.256/2024)
            </h4>
            <div>
              <label className="block text-xs font-medium mb-1">Eșalon superior / Antet oficial</label>
              <input
                type="text"
                value={settings.doc_header_echelon || ''}
                onChange={(e) => setSettings({ ...settings, doc_header_echelon: e.target.value })}
                placeholder="MINISTERUL APĂRĂRII NAȚIONALE"
                className="input-field text-xs"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Funcție comandant pe documente</label>
                <input
                  type="text"
                  value={settings.doc_commander_title || ''}
                  onChange={(e) => setSettings({ ...settings, doc_commander_title: e.target.value })}
                  placeholder="COMANDANTUL UNITĂȚII MILITARE"
                  className="input-field text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Grad și nume comandant</label>
                <input
                  type="text"
                  value={settings.doc_commander_name || ''}
                  onChange={(e) => setSettings({ ...settings, doc_commander_name: e.target.value })}
                  placeholder="ex. Col. ing. Vasile Munteanu"
                  className="input-field text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Șef logistică / S4</label>
                <input
                  type="text"
                  value={settings.doc_logistics_chief || ''}
                  onChange={(e) => setSettings({ ...settings, doc_logistics_chief: e.target.value })}
                  placeholder="ex. Lt.-Col. Sorin Drăgan"
                  className="input-field text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Contabil șef / Șef financiar</label>
                <input
                  type="text"
                  value={settings.doc_chief_accountant || ''}
                  onChange={(e) => setSettings({ ...settings, doc_chief_accountant: e.target.value })}
                  placeholder="ex. Cpt. fin. Elena Dumitrescu"
                  className="input-field text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Notă de subsol documente tipărite</label>
              <input
                type="text"
                value={settings.doc_footer_note || ''}
                onChange={(e) => setSettings({ ...settings, doc_footer_note: e.target.value })}
                className="input-field text-xs"
              />
            </div>
          </div>

          {/* SMTP Email Configuration */}
          <div className="pt-4 border-t border-slate-200/70 dark:border-night-border space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-semibold flex items-center gap-1.5 text-violet-700 dark:text-violet-300">
                <Mail className="w-4 h-4" /> Configurare server Email SMTP (notificări, cont nou și resetare parolă)
              </h4>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.smtp_enabled === 'true'}
                  onChange={(e) =>
                    setSettings({ ...settings, smtp_enabled: e.target.checked ? 'true' : 'false' })
                  }
                  className="rounded"
                />
                <span>Activează trimiterea emailurilor prin SMTP</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Host server SMTP</label>
                <input
                  type="text"
                  value={settings.smtp_host || ''}
                  onChange={(e) => setSettings({ ...settings, smtp_host: e.target.value })}
                  placeholder="ex. smtp.institutie.ro sau mail.intranet.local"
                  className="input-field text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Port SMTP</label>
                <input
                  type="number"
                  value={settings.smtp_port || '587'}
                  onChange={(e) => setSettings({ ...settings, smtp_port: e.target.value })}
                  placeholder="587"
                  className="input-field text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Utilizator SMTP (autentificare)</label>
                <input
                  type="text"
                  value={settings.smtp_user || ''}
                  onChange={(e) => setSettings({ ...settings, smtp_user: e.target.value })}
                  placeholder="ex. notificari@institutie.ro"
                  className="input-field text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Parolă SMTP</label>
                <input
                  type="password"
                  value={settings.smtp_pass || ''}
                  onChange={(e) => setSettings({ ...settings, smtp_pass: e.target.value })}
                  placeholder="Lăsați neschimbată sau introduceți parola nouă"
                  className="input-field text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nume expeditor</label>
                <input
                  type="text"
                  value={settings.smtp_from_name || 'StocGest'}
                  onChange={(e) => setSettings({ ...settings, smtp_from_name: e.target.value })}
                  className="input-field text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Email expeditor (From)</label>
                <input
                  type="email"
                  value={settings.smtp_from_email || ''}
                  onChange={(e) => setSettings({ ...settings, smtp_from_email: e.target.value })}
                  placeholder="noreply@institutie.local"
                  className="input-field text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">URL public aplicație</label>
                <input
                  type="text"
                  value={settings.app_public_url || ''}
                  onChange={(e) => setSettings({ ...settings, app_public_url: e.target.value })}
                  placeholder="http://stocgest.local:3000"
                  className="input-field text-xs font-mono"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={settings.smtp_secure === 'true'}
                onChange={(e) =>
                  setSettings({ ...settings, smtp_secure: e.target.checked ? 'true' : 'false' })
                }
                className="rounded"
              />
              <span>Conexiune SSL/TLS directă (port 465; debifați pentru STARTTLS pe port 587 sau relay local 25)</span>
            </label>
          </div>

          <div className="pt-2">
            <button type="submit" className="btn-primary">
              Salvează setările
            </button>
          </div>
        </form>

        {/* SMTP Test & Email Delivery Logs */}
        <div className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold flex items-center gap-2">
                <Send className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                Testare conexiune SMTP și jurnal emailuri
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Salvați întâi setările SMTP de mai sus, apoi trimiteți un email de verificare. Toate emailurile tranzacționale sunt înregistrate local.
              </p>
            </div>
            <button
              type="button"
              onClick={loadEmailLogs}
              disabled={emailLogsLoading}
              className="btn-soft text-xs py-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${emailLogsLoading ? 'animate-spin' : ''}`} /> Actualizează jurnal
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="email"
              value={smtpTestEmail}
              onChange={(e) => setSmtpTestEmail(e.target.value)}
              placeholder={currentUser?.email || 'destinatar.test@institutie.ro'}
              className="input-field text-xs flex-1 min-w-[220px]"
            />
            <button
              type="button"
              onClick={handleSendSmtpTest}
              disabled={smtpTesting}
              className="btn-pastel-sky text-xs py-2"
            >
              <Send className="w-3.5 h-3.5" /> {smtpTesting ? 'Se trimite...' : 'Trimite email de test'}
            </button>
          </div>

          {smtpTestResult && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs border ${
                smtpTestResult.ok
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-teal-400/35 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-400/25 text-rose-700 dark:text-rose-200'
              }`}
            >
              {smtpTestResult.text}
            </div>
          )}

          <div className="overflow-x-auto border border-slate-200/70 dark:border-night-border rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 dark:text-slate-400 border-b border-slate-200/70 dark:border-night-border">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Data</th>
                  <th className="py-2.5 px-3 font-medium">Destinatar</th>
                  <th className="py-2.5 px-3 font-medium">Subiect & categorie</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                {emailLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-5 text-center text-slate-400">
                      Nu există emailuri înregistrate în jurnal.
                    </td>
                  </tr>
                ) : (
                  emailLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/50 dark:hover:bg-night-surface/40">
                      <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                        {log.created_at?.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px]">{log.to_email}</td>
                      <td className="py-2 px-3">
                        <div className="font-medium">{log.subject}</div>
                        <div className="text-[10px] text-slate-400">
                          {log.template}
                          {log.error_message ? ` · ${log.error_message}` : ''}
                        </div>
                      </td>
                      <td className="py-2 px-3">
                        {log.status === 'sent' ? (
                          <span className="badge-mint">Trimis</span>
                        ) : log.status === 'skipped' || log.status === 'skipped_disabled' ? (
                          <span className="badge-slate">SMTP inactiv</span>
                        ) : (
                          <span className="badge-rose">Eșuat</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {/* TAB 3: TEST DATA (MILITARY UNIT) & PLATFORM RESET */}
      {tab === 'data' && (
        <div className="space-y-5">
          {dataError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/25 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
              {dataError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Import Military Unit Test Data */}
            <div className="card p-6 space-y-4 border-emerald-200/80 dark:border-teal-500/30">
              <div className="flex items-start gap-3">
                <span className="p-2.5 rounded-xl bg-emerald-100/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-indigo-300 shrink-0">
                  <PackagePlus className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold">
                    Import date de test · unitate militară (U.M. 01482)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Încarcă automat o structură completă specifică unei unități militare pentru testare rapidă (păstrează contul tău de administrator).
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
                  <div className="font-semibold text-slate-800 dark:text-white">4 pavilioane militare</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Comandament, Cazarmă, Magazie Intendență, Pavilion CIS & Tehnic
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
                  <div className="font-semibold text-slate-800 dark:text-white">5 tipuri și 5 gestiuni</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Intendență, CIS & IT, Cazarmare, Atelier Tehnic/PSI, Birotică SM
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
                  <div className="font-semibold text-slate-800 dark:text-white">14 repere NATO cu coduri de bare</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Stații radio criptate, Toughbook, căști IIIA, veste MOLLE, generatoare, corturi, rații, lubrifianți
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
                  <div className="font-semibold text-slate-800 dark:text-white">5 cadre, contabil, comandant și verificatori</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Fișe inventar, separare atribuții M.25/2012, barare Fi.-12, suplinire 49/60z, oferte M.64/2024
                  </div>
                </div>
              </div>

              {importResult && (
                <div className="rounded-xl p-3.5 bg-emerald-50/90 dark:bg-emerald-500/15 border border-emerald-200 dark:border-teal-400/35 text-xs text-emerald-800 dark:text-indigo-200 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> Datele U.M. 01482 au fost încărcate:
                  </div>
                  <div className="text-[11px]">
                    {importResult.buildings} pavilioane · {importResult.warehouse_types} tipuri gestiuni ·{' '}
                    {importResult.warehouses} gestiuni · {importResult.products} produse ·{' '}
                    {importResult.persons} cadre militare ({importResult.person_assignments} bunuri în gestiune personală) ·{' '}
                    {importResult.verifier_scopes} arondări verificatori.
                  </div>
                </div>
              )}

              {!importConfirmOpen ? (
                <button
                  type="button"
                  onClick={() => setImportConfirmOpen(true)}
                  className="btn-primary w-full"
                >
                  <PackagePlus className="w-4 h-4" /> Importă date de test (unitate militară)
                </button>
              ) : (
                <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/30 space-y-2.5 text-xs">
                  <p className="text-amber-900 dark:text-amber-200">
                    Datele operaționale curente (produse, gestiuni, pavilioane, inventare) vor fi înlocuite cu setul de test <strong>U.M. 01482</strong>. Contul tău de Administrator rămâne activ. Continui?
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={importingMilitary}
                      onClick={handleImportMilitaryData}
                      className="btn-primary text-xs flex-1"
                    >
                      {importingMilitary ? 'Se importă...' : 'Confirmă importul U.M. 01482'}
                    </button>
                    <button
                      type="button"
                      disabled={importingMilitary}
                      onClick={() => setImportConfirmOpen(false)}
                      className="btn-soft text-xs"
                    >
                      Anulează
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Complete Platform Reset */}
            <div className="card p-6 space-y-4 border-rose-200/80 dark:border-rose-400/25">
              <div className="flex items-start gap-3">
                <span className="p-2.5 rounded-xl bg-rose-100/90 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-rose-800 dark:text-rose-200">
                    Resetare completă a platformei (ștergere totală)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Șterge definitiv toate datele operaționale, gestiunile, produsele, inventarele și utilizatorii, readucând aplicația la starea inițială de pre-instalare.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200/80 dark:border-rose-500/30 text-xs text-rose-800 dark:text-rose-200 space-y-1.5">
                <p className="font-semibold">Ce se întâmplă după resetare:</p>
                <p>
                  1. Toate tabelele bazei de date sunt golite complet.
                </p>
                <p>
                  2. Se recreează contul implicit <span className="font-mono font-semibold">admin</span> cu parola{' '}
                  <span className="font-mono font-semibold">admin</span>.
                </p>
                <p>
                  3. La următoarea autentificare pornește automat <strong>Installer Walkthrough</strong>, cu schimbare obligatorie a parolei (min. 12 caractere complexe).
                </p>
              </div>

              <form onSubmit={handleResetPlatform} className="space-y-3" noValidate>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Pentru confirmare, tastați <span className="font-mono font-semibold text-rose-600 dark:text-rose-300">RESET</span> *
                  </label>
                  <input
                    type="text"
                    value={resetConfirmText}
                    onChange={(e) => setResetConfirmText(e.target.value)}
                    placeholder="Introduceți RESET"
                    className={`input-field font-mono ${
                      resetSubmitted && resetConfirmText.trim() !== 'RESET'
                        ? 'input-field-error'
                        : ''
                    }`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={resetting}
                  className="btn-pastel-rose w-full py-2.5 font-semibold"
                >
                  <RotateCcw className="w-4 h-4" />
                  {resetting ? 'Se resetează platforma...' : 'Șterge datele și resetează întreaga platformă'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: ON-PREMISES SYSTEM & SQLITE BACKUP */}
      {tab === 'system' && sysInfo && (
        <div className="space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="card p-5 space-y-4">
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-emerald-100/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-indigo-300">
                <Shield className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-semibold">Mediu de rulare local</h3>
                <p className="text-xs text-slate-400 dark:text-slate-400">
                  Zero dependențe cloud · datele rămân local.
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-night-border">
                <span className="text-slate-400">Mod operare</span>
                <span className="font-medium">{sysInfo.mode}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-night-border">
                <span className="text-slate-400">Server / Host</span>
                <span className="font-mono">
                  {sysInfo.hostname} ({sysInfo.platform})
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-night-border">
                <span className="text-slate-400">Versiune Node.js</span>
                <span className="font-mono">{sysInfo.node_version}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-night-border">
                <span className="text-slate-400">Dimensiune bază de date</span>
                <span className="font-mono">{(sysInfo.db_size_bytes / 1024).toFixed(1)} KB</span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-slate-400">Fișier SQLite local</span>
                <span
                  className="font-mono text-[11px] truncate max-w-[260px]"
                  title={sysInfo.db_path}
                >
                  {sysInfo.db_path}
                </span>
              </div>
            </div>
          </div>

          <div className="card p-5 space-y-4">
            <h3 className="text-sm font-semibold">Backup bază de date locală</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Descarcă o copie completă și consistentă a bazei de date SQLite (`.db`) pentru arhivare pe serverul instituției.
            </p>
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface">
                <div className="text-lg font-semibold font-mono">{sysInfo.counts.products}</div>
                <div className="text-[11px] text-slate-400">Produse</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface">
                <div className="text-lg font-semibold font-mono">{sysInfo.counts.warehouses}</div>
                <div className="text-[11px] text-slate-400">Gestiuni</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface">
                <div className="text-lg font-semibold font-mono">{sysInfo.counts.movements}</div>
                <div className="text-[11px] text-slate-400">Mișcări</div>
              </div>
            </div>

            <button
              onClick={() =>
                downloadFile(
                  '/api/settings/backup',
                  `stocgest-backup-${new Date().toISOString().slice(0, 10)}.db`
                ).catch((e) => alert(e.message))
              }
              className="btn-primary w-full"
            >
              <Download className="w-4 h-4" /> Descarcă backup SQLite (.db)
            </button>
          </div>
        </div>

        {/* Verificator automat de componente și integritate sistem */}
        <div className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-sky-100/90 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300">
                <Activity className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-semibold">Verificator automat componente și integritate sistem</h3>
                <p className="text-xs text-slate-400">
                  Verifică SQLite WAL, Runtime Node.js, modul Excel 31.12, stocare locală, pachet web și separarea atribuțiilor M.25/2012.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {diagnostics && (
                (() => {
                  const ov = diagnostics.overall || diagnostics.overall_status || 'ok';
                  return (
                    <span
                      className={
                        ov === 'ok'
                          ? 'badge-mint'
                          : ov === 'warn' || ov === 'warning'
                            ? 'badge-peach'
                            : 'badge-rose'
                      }
                    >
                      {ov === 'ok'
                        ? 'Toate componentele funcționale'
                        : ov === 'warn' || ov === 'warning'
                          ? 'Funcțional cu atenționări'
                          : 'Necesită intervenție'}
                    </span>
                  );
                })()
              )}
              <button
                type="button"
                onClick={loadDiagnostics}
                disabled={diagLoading}
                className="btn-soft text-xs py-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${diagLoading ? 'animate-spin' : ''}`} /> Reverifică
              </button>
            </div>
          </div>

          {diagnostics ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {diagnostics.checks.map((chk, idx) => (
                <div
                  key={chk.key || chk.id || idx}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100">{chk.label || chk.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{chk.details || chk.detail}</div>
                  </div>
                  <span
                    className={
                      chk.status === 'ok'
                        ? 'badge-mint shrink-0'
                        : chk.status === 'warn' || chk.status === 'warning'
                          ? 'badge-peach shrink-0'
                          : 'badge-rose shrink-0'
                    }
                  >
                    {chk.status === 'ok' ? 'OK' : chk.status === 'warn' || chk.status === 'warning' ? 'Atenție' : 'Eroare'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">Se rulează verificarea componentelor...</p>
          )}
        </div>
        </div>
      )}

      {/* Modal: Create user directly */}
      {showCreateUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-base font-semibold">Creează cont aprobat</h3>
              <button
                onClick={() => setShowCreateUser(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-night-elevated"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="p-5 space-y-3.5" noValidate>
              {uErr && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/25 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
                  {uErr}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium mb-1">Nume complet *</label>
                <input
                  type="text"
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  className={`input-field ${uSubmitted && !uName.trim() ? 'input-field-error' : ''}`}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Utilizator *</label>
                  <input
                    type="text"
                    value={uUsername}
                    onChange={(e) => setUUsername(e.target.value)}
                    className={`input-field ${uSubmitted && !uUsername.trim() ? 'input-field-error' : ''}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Rol</label>
                  <select
                    value={uRole}
                    onChange={(e) => setURole(e.target.value as UserRole)}
                    className="input-field"
                  >
                    <option value="administrator_cladire">Administrator clădire</option>
                    <option value="verificator">Verificator</option>
                    <option value="gestionar">Gestionar</option>
                    <option value="contabil">Contabil financiar</option>
                    <option value="comandant">Comandant unitate</option>
                    <option value="administrator">Administrator</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Email *</label>
                <input
                  type="email"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  className={`input-field ${
                    uSubmitted && (!uEmail.trim() || !uEmail.includes('@')) ? 'input-field-error' : ''
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Departament / Structură</label>
                <input
                  type="text"
                  value={uDept}
                  onChange={(e) => setUDept(e.target.value)}
                  className="input-field"
                />
              </div>

              <PasswordStrengthInput
                label="Parolă inițială"
                required
                value={uPass}
                onChange={setUPass}
                error={uSubmitted && !uPass}
              />

              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={uMustChange}
                  onChange={(e) => setUMustChange(e.target.checked)}
                  className="rounded"
                />
                <span>Obligă schimbarea parolei la prima autentificare</span>
              </label>

              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={uSendEmail}
                  onChange={(e) => setUSendEmail(e.target.checked)}
                  className="rounded"
                />
                <span>Trimite datele de acces prin email SMTP utilizatorului</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreateUser(false)} className="btn-soft">
                  Anulează
                </button>
                <button type="submit" className="btn-primary">
                  Creează cont
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit user details & Admin password reset */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <div>
                <h3 className="text-base font-semibold">Administrare cont utilizator</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {editingUser.full_name} ({editingUser.username})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-night-elevated"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-3 flex items-center gap-1.5 border-b border-slate-200/70 dark:border-night-border pb-3">
              <button
                type="button"
                onClick={() => {
                  setEditModalTab('details');
                  setEErr(null);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  editModalTab === 'details'
                    ? 'bg-sky-100 text-sky-900 dark:bg-sky-900/50 dark:text-sky-100'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-night-surface'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" /> Detalii cont
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditModalTab('password');
                  setEErr(null);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  editModalTab === 'password'
                    ? 'bg-violet-100 text-violet-900 dark:bg-violet-900/50 dark:text-violet-100'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-night-surface'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" /> Resetare parolă
              </button>
            </div>

            {editModalTab === 'details' ? (
              <form onSubmit={handleSaveEditUser} className="p-5 space-y-3.5" noValidate>
                {eErr && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/25 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
                    {eErr}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium mb-1">Nume complet *</label>
                  <input
                    type="text"
                    value={eFullName}
                    onChange={(e) => setEFullName(e.target.value)}
                    className="input-field"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Utilizator *</label>
                    <input
                      type="text"
                      value={eUsername}
                      onChange={(e) => setEUsername(e.target.value)}
                      className="input-field font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Email *</label>
                    <input
                      type="email"
                      value={eEmail}
                      onChange={(e) => setEEmail(e.target.value)}
                      className="input-field"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Departament / Structură</label>
                  <input
                    type="text"
                    value={eDept}
                    onChange={(e) => setEDept(e.target.value)}
                    className="input-field"
                  />
                </div>

                {editingUser.id !== currentUser?.id && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium mb-1">Rol</label>
                      <select
                        value={eRole}
                        onChange={(e) => setERole(e.target.value as UserRole)}
                        className="input-field"
                      >
                        <option value="administrator">Administrator</option>
                        <option value="comandant">Comandant unitate</option>
                        <option value="contabil">Contabil financiar</option>
                        <option value="gestionar">Gestionar</option>
                        <option value="verificator">Verificator</option>
                        <option value="administrator_cladire">Administrator clădire</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">Status cont</label>
                      <select
                        value={eStatus}
                        onChange={(e) => setEStatus(e.target.value as User['status'])}
                        className="input-field"
                      >
                        <option value="approved">Aprobat</option>
                        <option value="pending">În așteptare</option>
                        <option value="suspended">Suspendat</option>
                        <option value="rejected">Respins</option>
                      </select>
                    </div>
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={eMustChange}
                    onChange={(e) => setEMustChange(e.target.checked)}
                    className="rounded"
                  />
                  <span>Impune schimbarea parolei la următoarea autentificare</span>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setEditingUser(null)} className="btn-soft">
                    Anulează
                  </button>
                  <button type="submit" disabled={eSaving} className="btn-primary">
                    {eSaving ? 'Se salvează...' : 'Salvează modificările'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleResetUserPassword} className="p-5 space-y-4" noValidate>
                {eErr && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/25 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
                    {eErr}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setResetMode('auto')}
                    className={`p-3 rounded-xl border text-left text-xs transition ${
                      resetMode === 'auto'
                        ? 'border-violet-400 bg-violet-50/80 dark:bg-violet-500/15 text-violet-900 dark:text-violet-100'
                        : 'border-slate-200 dark:border-night-border text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <div className="font-semibold">Generare automată</div>
                    <div className="text-[11px] opacity-80 mt-0.5">Parolă complexă de 14 caractere</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetMode('manual')}
                    className={`p-3 rounded-xl border text-left text-xs transition ${
                      resetMode === 'manual'
                        ? 'border-violet-400 bg-violet-50/80 dark:bg-violet-500/15 text-violet-900 dark:text-violet-100'
                        : 'border-slate-200 dark:border-night-border text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <div className="font-semibold">Parolă definită manual</div>
                    <div className="text-[11px] opacity-80 mt-0.5">Introduceți parola dorită</div>
                  </button>
                </div>

                {resetMode === 'manual' && (
                  <PasswordStrengthInput
                    label="Parolă nouă"
                    required
                    value={resetManualPass}
                    onChange={setResetManualPass}
                  />
                )}

                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resetMustChange}
                      onChange={(e) => setResetMustChange(e.target.checked)}
                      className="rounded"
                    />
                    <span>Obligă utilizatorul să schimbe parola la următoarea autentificare</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resetSendEmail}
                      onChange={(e) => setResetSendEmail(e.target.checked)}
                      className="rounded"
                    />
                    <span>Trimite noua parolă prin email SMTP către {editingUser.email}</span>
                  </label>
                </div>

                {resetResult && (
                  <div className="rounded-xl p-3.5 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-teal-400/35 space-y-2 text-xs">
                    <div className="font-semibold text-emerald-800 dark:text-emerald-200">
                      Parolă resetată cu succes!
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-white dark:bg-night-card rounded-lg px-3 py-2 border border-emerald-200/80 dark:border-night-border">
                      <span className="font-mono font-semibold text-sm select-all">{resetResult.password}</span>
                      <button
                        type="button"
                        onClick={() => handleCopyPassword(resetResult.password)}
                        className="btn-soft text-[11px] py-1 px-2"
                      >
                        {copiedPass ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" /> Copiat
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" /> Copiază
                          </>
                        )}
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      {resetResult.email_sent
                        ? `Emailul cu noua parolă a fost trimis către ${editingUser.email}.`
                        : `Emailul nu a fost trimis automat (${resetResult.email_reason || 'SMTP inactiv'}). Transmiteți parola manual utilizatorului.`}
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setEditingUser(null)} className="btn-soft">
                    Închide
                  </button>
                  <button type="submit" disabled={resettingPass} className="btn-primary">
                    <KeyRound className="w-3.5 h-3.5" />
                    {resettingPass ? 'Se resetează...' : 'Resetează parola'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
