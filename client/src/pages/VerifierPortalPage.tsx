import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ScanBarcode,
  Warehouse as WarehouseIcon,
  Users,
  ClipboardCheck,
  CheckCircle2,
  Circle,
  AlertTriangle,
  XCircle,
  ArrowLeft,
  Printer,
  Usb,
  Volume2,
  VolumeX,
  Sun,
  Moon,
  LogOut,
  Check,
  Plus,
  Minus,
  RotateCcw,
  UserCheck,
  History,
  Save,
  MapPin,
  Building2,
} from 'lucide-react';
import { apiFetch, ApiError } from '../api/client';
import {
  PersonAudit,
  VerifierAssignmentUser,
  WarehouseAudit,
} from '../types';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSoundFeedback } from '../hooks/useSoundFeedback';
import { AuditScanHandler } from './PersonsPage';

interface ScopedWarehouse {
  id: number;
  code: string;
  name: string;
  location: string;
  manager_name: string;
  product_count: number;
  total_units: number;
  active_audit_id: number | null;
  last_audit_at: string | null;
}

interface ScopedPerson {
  id: number;
  employee_code: string | null;
  full_name: string;
  department: string;
  job_title: string;
  room_location: string;
  active_assignments_count: number;
  active_units: number;
  active_audit_id: number | null;
  last_audit_at: string | null;
}

interface RecentAuditRow {
  id: number;
  audit_kind: 'warehouse' | 'person';
  target_id: number;
  target_name: string;
  status: 'in_progress' | 'completed' | 'cancelled';
  started_at: string;
  completed_at: string | null;
  notes: string;
  started_by_name?: string | null;
  expected_lines: number;
  verified_lines: number;
  extra_lines: number;
}

interface ScanFeedback {
  outcome: 'matched' | 'partial' | 'over' | 'unexpected' | 'unknown';
  message: string;
  matchedItemId?: number;
}

type ActiveSession =
  | { kind: 'warehouse'; audit: WarehouseAudit }
  | { kind: 'person'; audit: PersonAudit };

interface VerifierPortalPageProps {
  standalone: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  serialConnected: boolean;
  serialError: string | null;
  webSerialSupported: boolean;
  onConnectSerial: (baudRate: number) => void;
  onDisconnectSerial: () => void;
  registerScanHandler: (handler: AuditScanHandler | null) => void;
}

export const VerifierPortalPage: React.FC<VerifierPortalPageProps> = ({
  standalone,
  soundEnabled,
  onToggleSound,
  serialConnected,
  serialError,
  webSerialSupported,
  onConnectSerial,
  onDisconnectSerial,
  registerScanHandler,
}) => {
  const { user, logout, settings, canManageStock } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { playSuccess, playError } = useSoundFeedback();

  // For Admin/Gestionar embedded mode: switch between Verifications and Verifier Scope Assignment
  const [adminTab, setAdminTab] = useState<'verify' | 'assign'>('verify');

  // Scope data
  const [warehouses, setWarehouses] = useState<ScopedWarehouse[]>([]);
  const [persons, setPersons] = useState<ScopedPerson[]>([]);
  const [recentAudits, setRecentAudits] = useState<RecentAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Active verification checklist session (either full warehouse or individual person)
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'missing' | 'checked' | 'issues'>('all');
  const [auditNotes, setAuditNotes] = useState('');
  const [baudRate, setBaudRate] = useState(9600);
  const scanInputRef = useRef<HTMLInputElement | null>(null);

  // Admin/Gestionar Verifier Assignment state
  const [verifiers, setVerifiers] = useState<VerifierAssignmentUser[]>([]);
  const [allWhList, setAllWhList] = useState<
    { id: number; code: string; name: string; location: string; manager_name: string }[]
  >([]);
  const [allPerList, setAllPerList] = useState<
    { id: number; employee_code: string | null; full_name: string; department: string; room_location: string }[]
  >([]);
  const [draftScopes, setDraftScopes] = useState<
    Record<number, { warehouse_ids: number[]; person_ids: number[] }>
  >({});
  const [savingUserId, setSavingUserId] = useState<number | null>(null);

  const showNotice = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice((prev) => (prev?.text === text ? null : prev)), 4500);
  }, []);

  const loadMyScope = useCallback(async () => {
    try {
      const res = await apiFetch<{
        warehouses: ScopedWarehouse[];
        persons: ScopedPerson[];
        recent_audits: RecentAuditRow[];
      }>('/api/verifications/my-scope');
      setWarehouses(res.warehouses);
      setPersons(res.persons);
      setRecentAudits(res.recent_audits);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAssignments = useCallback(async () => {
    if (!canManageStock) return;
    try {
      const res = await apiFetch<{
        verifiers: VerifierAssignmentUser[];
        warehouses: { id: number; code: string; name: string; location: string; manager_name: string }[];
        persons: { id: number; employee_code: string | null; full_name: string; department: string; room_location: string }[];
      }>('/api/verifications/assignments');
      setVerifiers(res.verifiers);
      setAllWhList(res.warehouses);
      setAllPerList(res.persons);
      const map: Record<number, { warehouse_ids: number[]; person_ids: number[] }> = {};
      for (const v of res.verifiers) {
        map[v.id] = {
          warehouse_ids: [...v.warehouse_ids],
          person_ids: [...v.person_ids],
        };
      }
      setDraftScopes(map);
    } catch {
      // ignore
    }
  }, [canManageStock]);

  useEffect(() => {
    loadMyScope();
    loadAssignments();
  }, [loadMyScope, loadAssignments]);

  // Start / resume full-warehouse verification
  const openWarehouseVerification = async (warehouseId: number) => {
    try {
      const res = await apiFetch<{ audit: WarehouseAudit; resumed: boolean }>(
        `/api/verifications/warehouses/${warehouseId}/audits`,
        { method: 'POST' }
      );
      setSession({ kind: 'warehouse', audit: res.audit });
      setAuditNotes(res.audit.notes || '');
      setFeedback(null);
      setFilterMode('all');
      await loadMyScope();
      setTimeout(() => scanInputRef.current?.focus(), 100);
    } catch (err: unknown) {
      showNotice('err', err instanceof ApiError ? err.message : 'Nu s-a putut porni verificarea gestiunii.');
    }
  };

  // Start / resume person verification
  const openPersonVerification = async (personId: number) => {
    try {
      const res = await apiFetch<{ audit: PersonAudit; resumed: boolean }>(
        `/api/persons/${personId}/audits`,
        { method: 'POST' }
      );
      setSession({ kind: 'person', audit: res.audit });
      setAuditNotes(res.audit.notes || '');
      setFeedback(null);
      setFilterMode('all');
      await loadMyScope();
      setTimeout(() => scanInputRef.current?.focus(), 100);
    } catch (err: unknown) {
      showNotice('err', err instanceof ApiError ? err.message : 'Nu s-a putut porni verificarea persoanei.');
    }
  };

  // Inspect past verification
  const inspectPastVerification = async (row: RecentAuditRow) => {
    try {
      if (row.audit_kind === 'warehouse') {
        const res = await apiFetch<{ audit: WarehouseAudit }>(
          `/api/verifications/warehouse-audits/${row.id}`
        );
        setSession({ kind: 'warehouse', audit: res.audit });
        setAuditNotes(res.audit.notes || '');
      } else {
        const res = await apiFetch<{ audit: PersonAudit }>(`/api/persons/audits/${row.id}`);
        setSession({ kind: 'person', audit: res.audit });
        setAuditNotes(res.audit.notes || '');
      }
      setFeedback(null);
      setFilterMode('all');
    } catch (err: unknown) {
      showNotice('err', err instanceof ApiError ? err.message : 'Nu s-a putut deschide verificarea.');
    }
  };

  // Handle physical or manual barcode scan in active session
  const handleScan = useCallback(
    async (rawCode: string, source: 'hid' | 'serial' | 'manual' = 'hid') => {
      const code = rawCode.trim();
      if (!code || !session || session.audit.status !== 'in_progress') return;

      setScanBusy(true);
      try {
        if (session.kind === 'warehouse') {
          const res = await apiFetch<{
            outcome: ScanFeedback['outcome'];
            message: string;
            matched_item_id?: number;
            audit: WarehouseAudit;
          }>(`/api/verifications/warehouse-audits/${session.audit.id}/scan`, {
            method: 'POST',
            body: JSON.stringify({ code, source }),
          });
          if (soundEnabled) {
            if (res.outcome === 'matched' || res.outcome === 'partial') playSuccess();
            else playError();
          }
          setSession({ kind: 'warehouse', audit: res.audit });
          setFeedback({
            outcome: res.outcome,
            message: res.message,
            matchedItemId: res.matched_item_id,
          });
        } else {
          const res = await apiFetch<{
            outcome: ScanFeedback['outcome'];
            message: string;
            matched_item_id?: number;
            audit: PersonAudit;
          }>(`/api/persons/audits/${session.audit.id}/scan`, {
            method: 'POST',
            body: JSON.stringify({ code, source }),
          });
          if (soundEnabled) {
            if (res.outcome === 'matched' || res.outcome === 'partial') playSuccess();
            else playError();
          }
          setSession({ kind: 'person', audit: res.audit });
          setFeedback({
            outcome: res.outcome,
            message: res.message,
            matchedItemId: res.matched_item_id,
          });
        }
      } catch (err: unknown) {
        if (soundEnabled) playError();
        showNotice('err', err instanceof ApiError ? err.message : 'Eroare la scanare.');
      } finally {
        setScanBusy(false);
      }
    },
    [session, soundEnabled, playSuccess, playError, showNotice]
  );

  // Route physical scanner directly to active verification checklist
  useEffect(() => {
    if (session && session.audit.status === 'in_progress') {
      registerScanHandler(handleScan);
    } else {
      registerScanHandler(null);
    }
    return () => registerScanHandler(null);
  }, [session, handleScan, registerScanHandler]);

  // Manual quantity adjustment on checklist
  const updateItemQty = async (itemId: number, nextQty: number) => {
    if (!session || session.audit.status !== 'in_progress' || nextQty < 0) return;
    try {
      if (session.kind === 'warehouse') {
        const res = await apiFetch<{ audit: WarehouseAudit }>(
          `/api/verifications/warehouse-audits/${session.audit.id}/items/${itemId}`,
          { method: 'PATCH', body: JSON.stringify({ scanned_qty: nextQty }) }
        );
        setSession({ kind: 'warehouse', audit: res.audit });
      } else {
        const res = await apiFetch<{ audit: PersonAudit }>(
          `/api/persons/audits/${session.audit.id}/items/${itemId}`,
          { method: 'PATCH', body: JSON.stringify({ scanned_qty: nextQty }) }
        );
        setSession({ kind: 'person', audit: res.audit });
      }
    } catch (err: unknown) {
      showNotice('err', err instanceof ApiError ? err.message : 'Eroare la actualizare.');
    }
  };

  // Finish or cancel verification
  const completeSession = async (status: 'completed' | 'cancelled') => {
    if (!session) return;
    if (status === 'cancelled' && !window.confirm('Anulați verificarea în curs?')) return;

    try {
      if (session.kind === 'warehouse') {
        const res = await apiFetch<{ audit: WarehouseAudit }>(
          `/api/verifications/warehouse-audits/${session.audit.id}/complete`,
          { method: 'POST', body: JSON.stringify({ status, notes: auditNotes }) }
        );
        setSession({ kind: 'warehouse', audit: res.audit });
      } else {
        const res = await apiFetch<{ audit: PersonAudit }>(
          `/api/persons/audits/${session.audit.id}/complete`,
          { method: 'POST', body: JSON.stringify({ status, notes: auditNotes }) }
        );
        setSession({ kind: 'person', audit: res.audit });
      }
      setFeedback(null);
      showNotice(
        'ok',
        status === 'completed'
          ? 'Verificarea a fost finalizată și salvată!'
          : 'Sesiunea de verificare a fost anulată.'
      );
      await loadMyScope();
    } catch (err: unknown) {
      showNotice('err', err instanceof ApiError ? err.message : 'Eroare la finalizare.');
    }
  };

  // Toggle scope checkbox for verifier assignment
  const toggleScope = (userId: number, kind: 'warehouse_ids' | 'person_ids', targetId: number) => {
    setDraftScopes((prev) => {
      const current = prev[userId] || { warehouse_ids: [], person_ids: [] };
      const list = current[kind];
      const nextList = list.includes(targetId)
        ? list.filter((x) => x !== targetId)
        : [...list, targetId];
      return { ...prev, [userId]: { ...current, [kind]: nextList } };
    });
  };

  const saveVerifierScope = async (userId: number) => {
    const scope = draftScopes[userId] || { warehouse_ids: [], person_ids: [] };
    setSavingUserId(userId);
    try {
      const res = await apiFetch<{ message: string }>(`/api/verifications/assignments/${userId}`, {
        method: 'PUT',
        body: JSON.stringify(scope),
      });
      showNotice('ok', res.message);
      await loadAssignments();
    } catch (err: unknown) {
      showNotice('err', err instanceof ApiError ? err.message : 'Eroare la salvarea arondărilor.');
    } finally {
      setSavingUserId(null);
    }
  };

  // Filtered checklist items for current session
  const filteredItems = useMemo(() => {
    if (!session) return [];
    return session.audit.items.filter((it) => {
      if (filterMode === 'all') return true;
      if (filterMode === 'missing') return it.check_status === 'pending' || it.check_status === 'partial';
      if (filterMode === 'checked') return it.check_status === 'matched';
      return (
        it.check_status === 'over' ||
        it.check_status === 'unexpected' ||
        it.check_status === 'unknown'
      );
    });
  }, [session, filterMode]);

  const sessionTitle = session
    ? session.kind === 'warehouse'
      ? `Gestiune: ${session.audit.warehouse_code} · ${session.audit.warehouse_name}`
      : `Persoană: ${session.audit.person_name || ''}${session.audit.person_department ? ` (${session.audit.person_department})` : ''}`
    : '';

  const content = (
    <div className="space-y-5">
      {/* Header for embedded Admin/Gestionar mode */}
      {!standalone && !session && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Verificări & Comisie inventar</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Verifică gestiuni întregi sau persoane prin scanare și arondează verificatori.
            </p>
          </div>
          {canManageStock && (
            <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-night-surface">
              <button
                onClick={() => setAdminTab('verify')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5 ${
                  adminTab === 'verify'
                    ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5" /> Verificări gestiuni & persoane
              </button>
              <button
                onClick={() => {
                  setAdminTab('assign');
                  loadAssignments();
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5 ${
                  adminTab === 'assign'
                    ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" /> Arondare verificatori ({verifiers.length})
              </button>
            </div>
          )}
        </div>
      )}

      {/* Toast notice */}
      {notice && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-medium border flex items-center justify-between ${
            notice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{notice.text}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW A: ACTIVE VERIFICATION CHECKLIST (Full-width, simplified!)   */}
      {/* ================================================================= */}
      {session ? (
        <div className="space-y-4">
          {/* Top navigation bar of active verification */}
          <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => {
                  setSession(null);
                  setFeedback(null);
                  loadMyScope();
                }}
                className="btn-soft text-xs py-1.5 px-3 shrink-0"
              >
                <ArrowLeft className="w-4 h-4" /> Înapoi
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={
                      session.kind === 'warehouse' ? 'badge-peach text-[11px]' : 'badge-sky text-[11px]'
                    }
                  >
                    {session.kind === 'warehouse' ? 'Verificare gestiune' : 'Verificare persoană'}
                  </span>
                  <span
                    className={
                      session.audit.status === 'in_progress'
                        ? 'badge-mint text-[11px]'
                        : session.audit.status === 'completed'
                          ? 'badge-lavender text-[11px]'
                          : 'badge-rose text-[11px]'
                    }
                  >
                    {session.audit.status === 'in_progress'
                      ? 'În curs (LIVE)'
                      : session.audit.status === 'completed'
                        ? 'Finalizată'
                        : 'Anulată'}
                  </span>
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                  {sessionTitle}
                </h3>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button onClick={() => window.print()} className="btn-soft text-xs py-1.5">
                <Printer className="w-3.5 h-3.5" /> Tipărește PV
              </button>
            </div>
          </div>

          {/* Live Scanner Bar (when in progress) */}
          {session.audit.status === 'in_progress' && (
            <div className="card p-4 sm:p-5 space-y-3 border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="p-2.5 rounded-xl bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
                    <ScanBarcode className="w-5 h-5" />
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                      Scanează produsele pentru a bifa checklist-ul
                    </div>
                    <div className="text-xs text-emerald-700/80 dark:text-emerald-300/80">
                      Cititorul USB HID funcționează direct pe acest ecran
                      {session.kind === 'person' ? ' (cod bare sau nr. inventar).' : '.'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {webSerialSupported &&
                    (serialConnected ? (
                      <button
                        onClick={onDisconnectSerial}
                        className="btn-pastel-mint text-xs py-1.5 px-3"
                      >
                        <Usb className="w-3.5 h-3.5" /> COM conectat
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-1">
                        <select
                          value={baudRate}
                          onChange={(e) => setBaudRate(Number(e.target.value))}
                          className="input-field py-1.5 px-2 text-xs w-20"
                        >
                          {[9600, 19200, 38400, 57600, 115200].map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => onConnectSerial(baudRate)}
                          className="btn-soft text-xs py-1.5 px-2.5"
                        >
                          <Usb className="w-3.5 h-3.5" /> Cititor COM
                        </button>
                      </div>
                    ))}
                  <button
                    onClick={onToggleSound}
                    className="btn-soft text-xs py-1.5 px-2.5"
                    title="Sunet confirmare/eroare"
                  >
                    {soundEnabled ? (
                      <Volume2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <VolumeX className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                </div>
              </div>

              {serialError && (
                <div className="text-xs text-rose-600 dark:text-rose-400">{serialError}</div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!manualCode.trim()) return;
                  handleScan(manualCode.trim(), 'manual');
                  setManualCode('');
                }}
                className="flex gap-2"
              >
                <input
                  ref={scanInputRef}
                  type="text"
                  data-scanner-input="true"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder={
                    session.kind === 'person'
                      ? 'Scanează cod de bare sau nr. inventar...'
                      : 'Scanează codul de bare al produsului de pe raft...'
                  }
                  className="input-field font-mono text-sm py-2.5 flex-1"
                  disabled={scanBusy}
                />
                <button
                  type="submit"
                  disabled={scanBusy || !manualCode.trim()}
                  className="btn-primary text-sm px-5 shrink-0"
                >
                  <Check className="w-4 h-4" /> Verifică
                </button>
              </form>

              {feedback && (
                <div
                  className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                    feedback.outcome === 'matched'
                      ? 'bg-emerald-100/80 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                      : feedback.outcome === 'partial'
                        ? 'bg-sky-100/80 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-200'
                        : feedback.outcome === 'unknown'
                          ? 'bg-rose-100/80 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200'
                          : 'bg-amber-100/80 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  {feedback.outcome === 'matched' || feedback.outcome === 'partial' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : feedback.outcome === 'unknown' ? (
                    <XCircle className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{feedback.message}</span>
                </div>
              )}
            </div>
          )}

          {/* Progress bar + Filter pills */}
          <div className="card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                Progres verificare: {session.audit.summary.verified_units} /{' '}
                {session.audit.summary.expected_units} unități ({session.audit.summary.progress_pct}
                %)
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setFilterMode('all')}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition ${
                    filterMode === 'all'
                      ? 'bg-slate-800 text-white dark:bg-white dark:text-slate-900'
                      : 'bg-slate-100 text-slate-600 dark:bg-night-surface dark:text-slate-300'
                  }`}
                >
                  Toate ({session.audit.items.length})
                </button>
                <button
                  onClick={() => setFilterMode('missing')}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition ${
                    filterMode === 'missing'
                      ? 'bg-amber-600 text-white'
                      : 'bg-amber-100/90 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  Rămase ({session.audit.summary.missing_lines + session.audit.summary.partial_lines})
                </button>
                <button
                  onClick={() => setFilterMode('checked')}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition ${
                    filterMode === 'checked'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-emerald-100/90 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  }`}
                >
                  Verificate ({session.audit.summary.matched_lines})
                </button>
                <button
                  onClick={() => setFilterMode('issues')}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition ${
                    filterMode === 'issues'
                      ? 'bg-rose-600 text-white'
                      : 'bg-rose-100/90 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                  }`}
                >
                  Plus / Neașteptate (
                  {session.audit.summary.over_lines +
                    session.audit.summary.unexpected_lines +
                    session.audit.summary.unknown_lines}
                  )
                </button>
              </div>
            </div>

            <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-night-surface overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500 dark:bg-emerald-400 transition-all duration-300"
                style={{ width: `${session.audit.summary.progress_pct}%` }}
              />
            </div>
          </div>

          {/* Checklist items */}
          <div className="card overflow-hidden">
            {filteredItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Niciun element în această categorie de filtru.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-night-border">
                {filteredItems.map((item) => {
                  const isExpected = item.item_type === 'expected';
                  const isChecked =
                    isExpected && Number(item.scanned_qty) >= Number(item.expected_qty);
                  const editable = session.audit.status === 'in_progress';
                  const isHighlighted = feedback?.matchedItemId === item.id;
                  const shelfOrInv =
                    'shelf_location' in item
                      ? item.shelf_location
                      : item.inventory_number
                        ? `Nr. inv: ${item.inventory_number}`
                        : '';
                  const subLocation =
                    'warehouse_name' in item && item.warehouse_name ? item.warehouse_name : '';

                  const pill =
                    item.check_status === 'matched'
                      ? { label: 'OK', cls: 'badge-mint' }
                      : item.check_status === 'partial'
                        ? { label: 'Parțial', cls: 'badge-sky' }
                        : item.check_status === 'pending'
                          ? { label: 'Neverificat', cls: 'badge-peach' }
                          : item.check_status === 'over'
                            ? { label: 'Plus (+)', cls: 'badge-lavender' }
                            : item.check_status === 'unexpected'
                              ? { label: 'Nu e pe listă', cls: 'badge-rose' }
                              : { label: 'Cod neînregistrat', cls: 'badge-rose' };

                  return (
                    <div
                      key={item.id}
                      className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 transition ${
                        isHighlighted
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 ring-1 ring-inset ring-emerald-300 dark:ring-emerald-700'
                          : isChecked
                            ? 'bg-emerald-50/30 dark:bg-emerald-950/15'
                            : !isExpected
                              ? 'bg-rose-50/40 dark:bg-rose-950/20'
                              : ''
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {isExpected ? (
                          <button
                            type="button"
                            disabled={!editable}
                            onClick={() =>
                              updateItemQty(item.id, isChecked ? 0 : Number(item.expected_qty))
                            }
                            className={`mt-0.5 shrink-0 transition ${
                              isChecked
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-300 dark:text-slate-600 hover:text-sky-500'
                            }`}
                            title={isChecked ? 'Debifează' : 'Bifează integral'}
                          >
                            {isChecked ? (
                              <CheckCircle2 className="w-6 h-6" />
                            ) : (
                              <Circle className="w-6 h-6" />
                            )}
                          </button>
                        ) : (
                          <AlertTriangle className="w-5 h-5 text-rose-500 mt-0.5 shrink-0" />
                        )}

                        <div className="min-w-0">
                          <div
                            className={`text-sm font-medium ${
                              isChecked
                                ? 'text-emerald-900 dark:text-emerald-200'
                                : 'text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {item.product_name}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-400 mt-0.5">
                            <span className="font-mono">{item.barcode}</span>
                            {shelfOrInv && (
                              <span className="text-violet-600 dark:text-violet-300 font-medium">
                                {shelfOrInv}
                              </span>
                            )}
                            {subLocation && <span>{subLocation}</span>}
                          </div>
                          {item.notes && (
                            <div className="text-xs text-rose-600 dark:text-rose-300 mt-0.5">
                              {item.notes}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className={pill.cls}>{pill.label}</span>

                        {editable && isExpected && !isChecked && Number(item.expected_qty) > 1 && (
                          <button
                            type="button"
                            onClick={() => updateItemQty(item.id, Number(item.expected_qty))}
                            className="btn-pastel-mint text-[11px] py-1 px-2"
                            title="Confirmă întreaga cantitate scriptică"
                          >
                            ✓ Toate ({item.expected_qty})
                          </button>
                        )}

                        <div className="flex items-center gap-1 bg-slate-100 dark:bg-night-surface rounded-xl px-2 py-1 text-xs font-mono tabular-nums">
                          {editable && (
                            <button
                              type="button"
                              onClick={() =>
                                updateItemQty(item.id, Math.max(0, Number(item.scanned_qty) - 1))
                              }
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <span className="px-1.5 font-semibold text-sm">
                            {item.scanned_qty}
                            {isExpected ? ` / ${item.expected_qty}` : ''}
                          </span>
                          {editable && (
                            <button
                              type="button"
                              onClick={() => updateItemQty(item.id, Number(item.scanned_qty) + 1)}
                              className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Finalization card */}
          {session.audit.status === 'in_progress' && (
            <div className="card p-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Observații verificare / proces-verbal
                </label>
                <textarea
                  rows={2}
                  value={auditNotes}
                  onChange={(e) => setAuditNotes(e.target.value)}
                  placeholder="Constatări la fața locului, eventuale diferențe sau bunuri deteriorate..."
                  className="input-field text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  onClick={() => completeSession('cancelled')}
                  className="btn-pastel-rose text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Anulează
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => window.print()} className="btn-soft text-xs">
                    <Printer className="w-3.5 h-3.5" /> Tipărește PV
                  </button>
                  <button
                    onClick={() => completeSession('completed')}
                    className="btn-primary text-xs px-5"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Finalizează verificarea
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : adminTab === 'assign' && !standalone && canManageStock ? (
        /* ================================================================= */
        /* VIEW B: VERIFIER SCOPE ASSIGNMENT (Admin & Gestionar)             */
        /* ================================================================= */
        <div className="space-y-4">
          {verifiers.length === 0 ? (
            <div className="card p-8 text-center space-y-2">
              <UserCheck className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-medium">Nu există încă utilizatori cu rolul „Verificator”</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Creează un cont nou cu rolul <strong>Verificator</strong> sau schimbă rolul unui
                utilizator existent din meniul <strong>Administrare → Utilizatori</strong>, apoi
                revino aici pentru a-i aronda gestiuni și persoane.
              </p>
            </div>
          ) : (
            verifiers.map((v) => {
              const draft = draftScopes[v.id] || { warehouse_ids: [], person_ids: [] };
              return (
                <div key={v.id} className="card p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-night-border">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold">{v.full_name}</h3>
                        <span className="badge-peach">Verificator</span>
                      </div>
                      <div className="text-xs text-slate-400">
                        <span className="font-mono">{v.username}</span> · {v.email}
                        {v.department ? ` · ${v.department}` : ''}
                      </div>
                    </div>
                    <button
                      onClick={() => saveVerifierScope(v.id)}
                      disabled={savingUserId === v.id}
                      className="btn-primary text-xs"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingUserId === v.id ? 'Se salvează...' : 'Salvează arondările'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Warehouses checklist */}
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                        <WarehouseIcon className="w-4 h-4 text-amber-500" />
                        Gestiuni întregi arondate ({draft.warehouse_ids.length})
                      </div>
                      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                        {allWhList.map((w) => {
                          const checked = draft.warehouse_ids.includes(w.id);
                          return (
                            <label
                              key={w.id}
                              className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition text-xs ${
                                checked
                                  ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700'
                                  : 'bg-slate-50/50 dark:bg-night-surface/60 border-slate-200/70 dark:border-night-border'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleScope(v.id, 'warehouse_ids', w.id)}
                                className="mt-0.5 rounded"
                              />
                              <div className="min-w-0">
                                <div className="font-medium text-slate-800 dark:text-slate-100">
                                  <span className="font-mono mr-1.5">{w.code}</span>
                                  {w.name}
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {w.location || '/'}
                                  {w.manager_name ? ` · Gestionar: ${w.manager_name}` : ''}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* Persons checklist */}
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-teal-500" />
                        Persoane individuale arondate ({draft.person_ids.length})
                      </div>
                      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                        {allPerList.map((p) => {
                          const checked = draft.person_ids.includes(p.id);
                          return (
                            <label
                              key={p.id}
                              className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition text-xs ${
                                checked
                                  ? 'bg-teal-50/80 dark:bg-teal-950/30 border-teal-300 dark:border-teal-700'
                                  : 'bg-slate-50/50 dark:bg-night-surface/60 border-slate-200/70 dark:border-night-border'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleScope(v.id, 'person_ids', p.id)}
                                className="mt-0.5 rounded"
                              />
                              <div className="min-w-0">
                                <div className="font-medium text-slate-800 dark:text-slate-100">
                                  {p.full_name}
                                  {p.employee_code && (
                                    <span className="font-mono text-[11px] text-slate-400 ml-1.5">
                                      ({p.employee_code})
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {p.department || 'Fără departament'}
                                  {p.room_location ? ` · ${p.room_location}` : ''}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* ================================================================= */
        /* VIEW C: SIMPLIFIED VERIFICATION HUB (Warehouses + Persons list)   */
        /* ================================================================= */
        <div className="space-y-6">
          {standalone && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold tracking-tight">
                  Verificările mele asignate
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Alege o gestiune sau o persoană din lista arondată ție și verifică bunurile direct prin scanare.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge-peach">{warehouses.length} gestiuni arondate</span>
                <span className="badge-sky">{persons.length} persoane arondate</span>
              </div>
            </div>
          )}

          {loading ? (
            <div className="card p-10 text-center text-xs text-slate-400">
              Se încarcă lista de verificări...
            </div>
          ) : (
            <>
              {/* 1. Assigned Warehouses (Full-warehouse verification) */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="p-2 rounded-xl bg-amber-100/90 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                    <WarehouseIcon className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold">
                      {standalone ? 'Gestiuni arondate mie (Verificare completă)' : 'Verificare gestiuni întregi'}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Inventariere pe întreaga gestiune cu verificare faptic vs. scriptic prin scanare.
                    </p>
                  </div>
                </div>

                {warehouses.length === 0 ? (
                  <div className="card p-6 text-center text-xs text-slate-400">
                    Nu ai nicio gestiune arondată momentan. Solicită Administratorului arondarea unei gestiuni.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {warehouses.map((w) => (
                      <div
                        key={w.id}
                        className="card p-4 flex flex-col justify-between gap-4 hover:border-amber-300 dark:hover:border-amber-700 transition"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="badge-peach font-mono">{w.code}</span>
                            {w.active_audit_id ? (
                              <span className="badge-mint">În curs</span>
                            ) : w.last_audit_at ? (
                              <span className="text-[11px] text-slate-400">
                                Verificată: {w.last_audit_at.slice(0, 10)}
                              </span>
                            ) : (
                              <span className="badge-slate text-[10px]">Neverificată</span>
                            )}
                          </div>
                          <div className="text-sm font-semibold text-slate-900 dark:text-white">
                            {w.name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
                            {w.location && (
                              <div className="flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="truncate">{w.location}</span>
                              </div>
                            )}
                            <div>
                              Stoc scriptic:{' '}
                              <strong className="text-slate-700 dark:text-slate-200">
                                {w.product_count} produse · {w.total_units} unități
                              </strong>
                            </div>
                          </div>
                        </div>

                        <button
                          onClick={() => openWarehouseVerification(w.id)}
                          className="btn-primary w-full text-xs py-2.5"
                        >
                          <ScanBarcode className="w-4 h-4" />
                          {w.active_audit_id ? 'Continuă verificarea gestiunii' : 'Verifică gestiunea (Scanare)'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 2. Assigned Persons (Individual inventory verification) */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="p-2 rounded-xl bg-teal-100/90 dark:bg-teal-900/40 text-teal-700 dark:text-indigo-300">
                    <Users className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold">
                      {standalone ? 'Persoane arondate mie (Inventar individual)' : 'Verificare inventar pe persoană'}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Checklist nominal al bunurilor aflate în custodia fiecărei persoane, bifat prin scanare.
                    </p>
                  </div>
                </div>

                {persons.length === 0 ? (
                  <div className="card p-6 text-center text-xs text-slate-400">
                    Nu ai nicio persoană arondată momentan pentru verificare.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {persons.map((p) => (
                      <div
                        key={p.id}
                        className="card p-4 flex flex-col justify-between gap-4 hover:border-teal-300 dark:hover:border-teal-700 transition"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            {p.employee_code ? (
                              <span className="badge-lavender font-mono">{p.employee_code}</span>
                            ) : (
                              <span className="badge-slate">Persoană</span>
                            )}
                            {p.active_audit_id ? (
                              <span className="badge-mint">În curs</span>
                            ) : p.last_audit_at ? (
                              <span className="text-[11px] text-slate-400">
                                Verificată: {p.last_audit_at.slice(0, 10)}
                              </span>
                            ) : (
                              <span className="badge-slate text-[10px]">Neverificată</span>
                            )}
                          </div>
                          <div className="text-sm font-semibold text-slate-900 dark:text-white">
                            {p.full_name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
                            {p.department && (
                              <div className="flex items-center gap-1">
                                <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="truncate">{p.department}</span>
                              </div>
                            )}
                            {p.room_location && (
                              <div className="flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="truncate">{p.room_location}</span>
                              </div>
                            )}
                            <div>
                              Bunuri în custodie:{' '}
                              <strong className="text-slate-700 dark:text-slate-200">
                                {p.active_assignments_count} poziții · {p.active_units} unități
                              </strong>
                            </div>
                          </div>
                        </div>

                        <button
                          onClick={() => openPersonVerification(p.id)}
                          className="btn-pastel-mint w-full text-xs py-2.5 justify-center"
                        >
                          <ClipboardCheck className="w-4 h-4" />
                          {p.active_audit_id ? 'Continuă verificarea' : 'Verifică prin scanare'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Recent verifications log */}
              {recentAudits.length > 0 && (
                <div className="card overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200/70 dark:border-night-border flex items-center gap-2">
                    <History className="w-4 h-4 text-slate-400" />
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Verificări recente ({recentAudits.length})
                    </h4>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-night-border">
                    {recentAudits.slice(0, 10).map((r) => (
                      <div
                        key={`${r.audit_kind}-${r.id}`}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={
                                r.audit_kind === 'warehouse'
                                  ? 'badge-peach text-[10px]'
                                  : 'badge-sky text-[10px]'
                              }
                            >
                              {r.audit_kind === 'warehouse' ? 'Gestiune' : 'Persoană'}
                            </span>
                            <span className="font-medium text-slate-800 dark:text-slate-100">
                              {r.target_name}
                            </span>
                            <span
                              className={
                                r.status === 'completed'
                                  ? 'badge-mint text-[10px]'
                                  : r.status === 'in_progress'
                                    ? 'badge-peach text-[10px]'
                                    : 'badge-rose text-[10px]'
                              }
                            >
                              {r.status === 'completed'
                                ? 'Finalizată'
                                : r.status === 'in_progress'
                                  ? 'În curs'
                                  : 'Anulată'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {r.started_at}
                            {r.started_by_name ? ` · Verificator: ${r.started_by_name}` : ''}
                            {r.notes ? ` · ${r.notes}` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="badge-slate text-[11px]">
                            {r.verified_lines} / {r.expected_lines} verificate
                          </span>
                          {r.extra_lines > 0 && (
                            <span className="badge-rose text-[11px]">+{r.extra_lines} extra</span>
                          )}
                          <button
                            onClick={() => inspectPastVerification(r)}
                            className="btn-soft text-[11px] py-1 px-2.5"
                          >
                            Deschide
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Printable Proces-verbal for active/inspected verification */}
      {session && (
        <div id="print-verifier-area" className="hidden print:block text-black bg-white">
          <div className="flex justify-between items-start border-b border-black pb-3 mb-4">
            <div>
              <div className="font-bold text-sm">
                {settings.institution_name || 'Instituție Publică'}
              </div>
              <div className="text-xs">{settings.institution_address || ''}</div>
            </div>
            <div className="text-right text-xs">
              <div>Data: {new Date().toLocaleDateString('ro-RO')}</div>
              <div>Verificator: {session.audit.started_by_name || user?.full_name}</div>
            </div>
          </div>

          <h1 className="text-center font-bold text-base uppercase mb-3">
            {session.kind === 'warehouse'
              ? `Proces-verbal de Verificare Gestiune (#${session.audit.id})`
              : `Proces-verbal de Inventariere pe Persoană (#${session.audit.id})`}
          </h1>

          <div className="text-xs mb-4">
            <strong>Obiect verificare:</strong> {sessionTitle}
          </div>

          <table className="w-full border-collapse text-xs mb-4">
            <thead>
              <tr>
                <th className="border border-black p-1.5 text-left">Nr.</th>
                <th className="border border-black p-1.5 text-left">Produs</th>
                <th className="border border-black p-1.5 text-left">Cod bare</th>
                <th className="border border-black p-1.5 text-right">Scriptic</th>
                <th className="border border-black p-1.5 text-right">Faptic</th>
                <th className="border border-black p-1.5 text-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {session.audit.items.map((it, idx) => (
                <tr key={it.id}>
                  <td className="border border-black p-1.5">{idx + 1}</td>
                  <td className="border border-black p-1.5">{it.product_name}</td>
                  <td className="border border-black p-1.5 font-mono">{it.barcode}</td>
                  <td className="border border-black p-1.5 text-right">
                    {it.expected_qty} {it.unit}
                  </td>
                  <td className="border border-black p-1.5 text-right">
                    {it.scanned_qty} {it.unit}
                  </td>
                  <td className="border border-black p-1.5">
                    {it.check_status === 'matched'
                      ? 'OK'
                      : it.check_status === 'pending'
                        ? 'LIPSĂ'
                        : it.check_status === 'partial'
                          ? 'PARȚIAL'
                          : it.check_status === 'over'
                            ? 'PLUS'
                            : 'NEAȘTEPTAT'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {auditNotes && (
            <div className="text-xs mb-6">
              <strong>Observații:</strong> {auditNotes}
            </div>
          )}

          <div className="grid grid-cols-2 gap-10 mt-10 text-xs">
            <div>
              <div className="font-bold">Verificator / Comisie inventariere,</div>
              <div className="mt-8 border-t border-black pt-1">
                {session.audit.started_by_name || user?.full_name}
              </div>
            </div>
            <div>
              <div className="font-bold">
                {session.kind === 'warehouse' ? 'Gestionar,' : 'Titular inventar,'}
              </div>
              <div className="mt-8 border-t border-black pt-1">Semnătură</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  // Standalone simplified shell for Verificator role (no complex sidebar!)
  if (standalone) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-night-bg text-slate-800 dark:text-slate-100 flex flex-col">
        <header className="sticky top-0 z-30 bg-white/90 dark:bg-night-surface/90 backdrop-blur-md border-b border-slate-200/80 dark:border-night-border px-4 sm:px-7 py-3">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                <ClipboardCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm text-slate-900 dark:text-white">
                    StocGest · Portal verificator
                  </span>
                  <span className="badge-peach text-[10px]">Verificator</span>
                </div>
                <div className="text-[11px] text-slate-400">
                  {user?.full_name}
                  {user?.department ? ` · ${user.department}` : ''}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={toggleTheme}
                className="btn-icon-theme"
                title={isDark ? 'Comută la modul zi' : 'Comută la modul noapte'}
                aria-label={isDark ? 'Comută la modul zi' : 'Comută la modul noapte'}
              >
                {isDark ? (
                  <Sun className="w-4 h-4 text-amber-300" />
                ) : (
                  <Moon className="w-4 h-4 text-violet-500" />
                )}
              </button>
              <button
                onClick={logout}
                className="btn-soft text-xs py-1.5 px-3 text-rose-600 dark:text-rose-400"
              >
                <LogOut className="w-3.5 h-3.5" /> Ieșire
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-7">{content}</main>
      </div>
    );
  }

  return content;
};
