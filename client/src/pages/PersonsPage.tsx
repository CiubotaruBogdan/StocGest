import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Users,
  Plus,
  Search,
  Edit3,
  Trash2,
  ClipboardCheck,
  ScanBarcode,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  CheckCircle2,
  Circle,
  AlertTriangle,
  XCircle,
  Printer,
  Download,
  Usb,
  Volume2,
  VolumeX,
  History,
  PackagePlus,
  X,
  Building2,
  MapPin,
  Phone,
  Mail,
  RotateCcw,
  Check,
  Minus,
} from 'lucide-react';
import { apiFetch, ApiError, downloadFile } from '../api/client';
import {
  Person,
  PersonAssignment,
  PersonAudit,
  PersonAuditHistoryItem,
  Product,
  Warehouse,
} from '../types';
import { useAuth } from '../context/AuthContext';
import { useSoundFeedback } from '../hooks/useSoundFeedback';
import { useEscapeKey } from '../hooks/useEscapeKey';

export type AuditScanHandler = (code: string, source: 'hid' | 'serial' | 'manual') => Promise<void> | void;

interface PersonsPageProps {
  warehouses: Warehouse[];
  products: Product[];
  onRefreshCore: () => Promise<void>;
  soundEnabled: boolean;
  onToggleSound: () => void;
  serialConnected: boolean;
  serialError: string | null;
  webSerialSupported: boolean;
  onConnectSerial: (baudRate: number) => void;
  onDisconnectSerial: () => void;
  registerAuditScanHandler: (handler: AuditScanHandler | null) => void;
  onModalStateChange: (open: boolean) => void;
}

interface PersonDetailResponse {
  person: Person;
  active_assignments: PersonAssignment[];
  returned_assignments: PersonAssignment[];
  active_audit: PersonAudit | null;
  audits: PersonAuditHistoryItem[];
}

interface ScanFeedbackState {
  outcome: 'matched' | 'partial' | 'over' | 'unexpected' | 'unknown';
  message: string;
  scannedCode: string;
  matchedItemId?: number;
  productId?: number;
  at: string;
}

export const PersonsPage: React.FC<PersonsPageProps> = ({
  warehouses,
  products,
  onRefreshCore,
  soundEnabled,
  onToggleSound,
  serialConnected,
  serialError,
  webSerialSupported,
  onConnectSerial,
  onDisconnectSerial,
  registerAuditScanHandler,
  onModalStateChange,
}) => {
  const { canManageStock, settings } = useAuth();
  const { playSuccess, playError } = useSoundFeedback();

  const [persons, setPersons] = useState<Person[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [selectedPersonId, setSelectedPersonId] = useState<number | null>(null);
  const [detail, setDetail] = useState<PersonDetailResponse | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [activeTab, setActiveTab] = useState<'inventory' | 'audit' | 'history'>('inventory');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Active or inspected audit
  const [viewedAudit, setViewedAudit] = useState<PersonAudit | null>(null);
  const [manualScanCode, setManualScanCode] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [lastScanFeedback, setLastScanFeedback] = useState<ScanFeedbackState | null>(null);
  const [auditNotes, setAuditNotes] = useState('');
  const [baudRate, setBaudRate] = useState(9600);
  const scanInputRef = useRef<HTMLInputElement | null>(null);

  // Print mode: 'inventory' (fișă personală) or 'audit' (proces-verbal inventariere)
  const [printMode, setPrintMode] = useState<'inventory' | 'audit'>('inventory');

  // Modals
  const [personModal, setPersonModal] = useState<{ open: boolean; editing: Person | null }>({
    open: false,
    editing: null,
  });
  const [personForm, setPersonForm] = useState({
    employee_code: '',
    full_name: '',
    department: '',
    job_title: '',
    room_location: '',
    phone: '',
    email: '',
    notes: '',
    mission_status: 'prezent' as 'prezent' | 'misiune_externa' | 'detasat' | 'concediu_lung',
    mission_details: '',
  });

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignForm, setAssignForm] = useState({
    warehouse_id: 0,
    product_id: 0,
    quantity: '1',
    inventory_number: '',
    condition_status: 'Bună',
    document_no: '',
    notes: '',
  });
  const [assignProductFilter, setAssignProductFilter] = useState('');

  const [returnTarget, setReturnTarget] = useState<PersonAssignment | null>(null);
  const [returnForm, setReturnForm] = useState({
    quantity: '1',
    return_warehouse_id: 0,
    document_no: '',
    notes: '',
  });

  const [transferTarget, setTransferTarget] = useState<PersonAssignment | null>(null);
  const [transferForm, setTransferForm] = useState({
    target_person_id: 0,
    quantity: '1',
    document_no: '',
    notes: '',
  });

  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const anyModalOpen =
    personModal.open || assignModalOpen || Boolean(returnTarget) || Boolean(transferTarget);

  useEscapeKey(() => {
    if (transferTarget) setTransferTarget(null);
    else if (returnTarget) setReturnTarget(null);
    else if (assignModalOpen) setAssignModalOpen(false);
    else if (personModal.open) setPersonModal({ open: false, editing: null });
  }, anyModalOpen);

  useEffect(() => {
    onModalStateChange(anyModalOpen);
    return () => onModalStateChange(false);
  }, [anyModalOpen, onModalStateChange]);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }, []);

  const loadPersons = useCallback(async () => {
    try {
      const res = await apiFetch<{ persons: Person[] }>('/api/persons');
      setPersons(res.persons);
      setSelectedPersonId((prev) => {
        if (prev && res.persons.some((p) => p.id === prev)) return prev;
        return res.persons[0]?.id ?? null;
      });
    } catch {
      // ignore
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadPersonDetail = useCallback(async (personId: number) => {
    setLoadingDetail(true);
    try {
      const res = await apiFetch<PersonDetailResponse>(`/api/persons/${personId}`);
      setDetail(res);
      if (res.active_audit) {
        setViewedAudit(res.active_audit);
        setAuditNotes(res.active_audit.notes || '');
      } else {
        setViewedAudit(null);
        setAuditNotes('');
      }
    } catch {
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    loadPersons();
  }, [loadPersons]);

  useEffect(() => {
    if (selectedPersonId) {
      setLastScanFeedback(null);
      loadPersonDetail(selectedPersonId);
    } else {
      setDetail(null);
      setViewedAudit(null);
    }
  }, [selectedPersonId, loadPersonDetail]);

  const activeAudit = detail?.active_audit ?? null;

  // Barcode scan handler for active person inventory checklist
  const handleAuditScan = useCallback(
    async (rawCode: string, source: 'hid' | 'serial' | 'manual' = 'hid') => {
      const code = rawCode.trim();
      if (!code || !activeAudit || activeAudit.status !== 'in_progress') return;

      setScanBusy(true);
      try {
        const res = await apiFetch<{
          outcome: 'matched' | 'partial' | 'over' | 'unexpected' | 'unknown';
          message: string;
          scanned_code: string;
          matched_item_id?: number;
          product_id?: number;
          audit: PersonAudit;
        }>(`/api/persons/audits/${activeAudit.id}/scan`, {
          method: 'POST',
          body: JSON.stringify({ code, source }),
        });

        if (soundEnabled) {
          if (res.outcome === 'matched' || res.outcome === 'partial') {
            playSuccess();
          } else {
            playError();
          }
        }

        setDetail((prev) => (prev ? { ...prev, active_audit: res.audit } : prev));
        setViewedAudit(res.audit);
        setActiveTab('audit');
        setLastScanFeedback({
          outcome: res.outcome,
          message: res.message,
          scannedCode: res.scanned_code,
          matchedItemId: res.matched_item_id,
          productId: res.product_id,
          at: new Date().toISOString(),
        });
      } catch (err: unknown) {
        if (soundEnabled) playError();
        showToast('err', err instanceof ApiError ? err.message : 'Eroare la procesarea scanării.');
      } finally {
        setScanBusy(false);
      }
    },
    [activeAudit, soundEnabled, playSuccess, playError, showToast]
  );

  // Register global USB HID / Serial COM scanner interceptor while an audit is active on this page!
  useEffect(() => {
    if (activeAudit && activeAudit.status === 'in_progress' && !anyModalOpen) {
      registerAuditScanHandler(handleAuditScan);
    } else {
      registerAuditScanHandler(null);
    }
    return () => registerAuditScanHandler(null);
  }, [activeAudit, anyModalOpen, handleAuditScan, registerAuditScanHandler]);

  const filteredPersons = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return persons;
    return persons.filter((p) =>
      [p.full_name, p.employee_code, p.department, p.job_title, p.room_location]
        .map((v) => String(v || '').toLowerCase())
        .some((v) => v.includes(q))
    );
  }, [persons, searchQ]);

  // Products available for selected warehouse in Assign modal
  const warehouseProducts = useMemo(() => {
    const q = assignProductFilter.trim().toLowerCase();
    return products
      .map((p) => {
        const stock = p.stocks.find((s) => s.warehouse_id === assignForm.warehouse_id);
        return { product: p, available: stock ? Number(stock.quantity) : 0 };
      })
      .filter(({ product }) => {
        if (!q) return true;
        return (
          product.name.toLowerCase().includes(q) ||
          product.barcode.toLowerCase().includes(q) ||
          (product.sku || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.available - a.available || a.product.name.localeCompare(b.product.name));
  }, [products, assignForm.warehouse_id, assignProductFilter]);

  // Open modals helpers
  const openCreatePerson = () => {
    setModalError(null);
    setPersonForm({
      employee_code: '',
      full_name: '',
      department: '',
      job_title: '',
      room_location: '',
      phone: '',
      email: '',
      notes: '',
      mission_status: 'prezent',
      mission_details: '',
    });
    setPersonModal({ open: true, editing: null });
  };

  const openEditPerson = (p: Person) => {
    setModalError(null);
    setPersonForm({
      employee_code: p.employee_code || '',
      full_name: p.full_name,
      department: p.department || '',
      job_title: p.job_title || '',
      room_location: p.room_location || '',
      phone: p.phone || '',
      email: p.email || '',
      notes: p.notes || '',
      mission_status: p.mission_status || 'prezent',
      mission_details: p.mission_details || '',
    });
    setPersonModal({ open: true, editing: p });
  };

  const openAssignModal = (prefillProductId?: number) => {
    setModalError(null);
    setAssignProductFilter('');
    let whId = warehouses[0]?.id ?? 0;
    let prodId = prefillProductId ?? 0;

    if (prefillProductId) {
      const prod = products.find((p) => p.id === prefillProductId);
      const bestStock = prod?.stocks.find((s) => s.quantity > 0) || prod?.stocks[0];
      if (bestStock) whId = bestStock.warehouse_id;
    } else if (whId) {
      const firstAvail = products.find((p) =>
        p.stocks.some((s) => s.warehouse_id === whId && s.quantity > 0)
      );
      prodId = firstAvail?.id ?? products[0]?.id ?? 0;
    }

    setAssignForm({
      warehouse_id: whId,
      product_id: prodId,
      quantity: '1',
      inventory_number: '',
      condition_status: 'Bună',
      document_no: '',
      notes: '',
    });
    setAssignModalOpen(true);
  };

  const openReturnModal = (a: PersonAssignment) => {
    setModalError(null);
    setReturnForm({
      quantity: String(a.quantity),
      return_warehouse_id: a.warehouse_id,
      document_no: '',
      notes: '',
    });
    setReturnTarget(a);
  };

  const openTransferModal = (a: PersonAssignment) => {
    setModalError(null);
    const other = persons.find((p) => p.id !== a.person_id);
    setTransferForm({
      target_person_id: other?.id ?? 0,
      quantity: String(a.quantity),
      document_no: '',
      notes: '',
    });
    setTransferTarget(a);
  };

  // CRUD & workflow submissions
  const submitPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      if (personModal.editing) {
        await apiFetch(`/api/persons/${personModal.editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(personForm),
        });
        showToast('ok', 'Datele persoanei au fost actualizate.');
      } else {
        const res = await apiFetch<{ person: Person }>('/api/persons', {
          method: 'POST',
          body: JSON.stringify(personForm),
        });
        setSelectedPersonId(res.person.id);
        showToast('ok', `Persoana „${res.person.full_name}” a fost adăugată.`);
      }
      setPersonModal({ open: false, editing: null });
      await loadPersons();
      if (personModal.editing) {
        await loadPersonDetail(personModal.editing.id);
      }
    } catch (err: unknown) {
      setModalError(err instanceof ApiError ? err.message : 'Eroare la salvarea persoanei.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeactivatePerson = async (p: Person) => {
    if (!window.confirm(`Dezactivați fișa persoanei „${p.full_name}”?`)) return;
    try {
      await apiFetch(`/api/persons/${p.id}`, { method: 'DELETE' });
      showToast('ok', `Persoana „${p.full_name}” a fost dezactivată.`);
      setSelectedPersonId(null);
      await loadPersons();
    } catch (err: unknown) {
      showToast('err', err instanceof ApiError ? err.message : 'Nu s-a putut dezactiva persoana.');
    }
  };

  const submitAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPersonId) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await apiFetch<{ message: string }>(`/api/persons/${selectedPersonId}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(assignForm.product_id),
          warehouse_id: Number(assignForm.warehouse_id),
          quantity: Number(assignForm.quantity),
          inventory_number: assignForm.inventory_number,
          condition_status: assignForm.condition_status,
          document_no: assignForm.document_no,
          notes: assignForm.notes,
        }),
      });
      setAssignModalOpen(false);
      showToast('ok', res.message);
      await Promise.all([loadPersons(), loadPersonDetail(selectedPersonId), onRefreshCore()]);
    } catch (err: unknown) {
      setModalError(err instanceof ApiError ? err.message : 'Eroare la predarea bunului.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget || !selectedPersonId) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/persons/assignments/${returnTarget.id}/return`,
        {
          method: 'POST',
          body: JSON.stringify({
            quantity: Number(returnForm.quantity),
            return_warehouse_id: Number(returnForm.return_warehouse_id),
            document_no: returnForm.document_no,
            notes: returnForm.notes,
          }),
        }
      );
      setReturnTarget(null);
      showToast('ok', res.message);
      await Promise.all([loadPersons(), loadPersonDetail(selectedPersonId), onRefreshCore()]);
    } catch (err: unknown) {
      setModalError(err instanceof ApiError ? err.message : 'Eroare la restituire.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget || !selectedPersonId) return;
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/persons/assignments/${transferTarget.id}/transfer`,
        {
          method: 'POST',
          body: JSON.stringify({
            target_person_id: Number(transferForm.target_person_id),
            quantity: Number(transferForm.quantity),
            document_no: transferForm.document_no,
            notes: transferForm.notes,
          }),
        }
      );
      setTransferTarget(null);
      showToast('ok', res.message);
      await Promise.all([loadPersons(), loadPersonDetail(selectedPersonId)]);
    } catch (err: unknown) {
      setModalError(err instanceof ApiError ? err.message : 'Eroare la transfer.');
    } finally {
      setSubmitting(false);
    }
  };

  // Start or resume audit
  const startAudit = async () => {
    if (!selectedPersonId) return;
    try {
      const res = await apiFetch<{ audit: PersonAudit; resumed: boolean }>(
        `/api/persons/${selectedPersonId}/audits`,
        { method: 'POST' }
      );
      setDetail((prev) => (prev ? { ...prev, active_audit: res.audit } : prev));
      setViewedAudit(res.audit);
      setAuditNotes(res.audit.notes || '');
      setLastScanFeedback(null);
      setActiveTab('audit');
      showToast(
        'ok',
        res.resumed
          ? 'Sesiunea de inventariere în curs a fost reluată.'
          : 'Inventarierea a început! Scanați codurile de bare ale bunurilor.'
      );
      await loadPersons();
      setTimeout(() => scanInputRef.current?.focus(), 100);
    } catch (err: unknown) {
      showToast('err', err instanceof ApiError ? err.message : 'Nu s-a putut porni inventarierea.');
    }
  };

  const inspectPastAudit = async (auditId: number) => {
    try {
      const res = await apiFetch<{ audit: PersonAudit }>(`/api/persons/audits/${auditId}`);
      setViewedAudit(res.audit);
      setAuditNotes(res.audit.notes || '');
      setActiveTab('audit');
    } catch (err: unknown) {
      showToast('err', err instanceof ApiError ? err.message : 'Nu s-a putut încărca inventarierea.');
    }
  };

  const updateAuditItemQty = async (auditId: number, itemId: number, nextQty: number) => {
    if (nextQty < 0) return;
    try {
      const res = await apiFetch<{ audit: PersonAudit }>(
        `/api/persons/audits/${auditId}/items/${itemId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ scanned_qty: nextQty }),
        }
      );
      setDetail((prev) => (prev ? { ...prev, active_audit: res.audit } : prev));
      setViewedAudit(res.audit);
    } catch (err: unknown) {
      showToast('err', err instanceof ApiError ? err.message : 'Eroare la actualizarea bifării.');
    }
  };

  const finishAudit = async (status: 'completed' | 'cancelled') => {
    if (!activeAudit || !selectedPersonId) return;
    if (
      status === 'cancelled' &&
      !window.confirm('Anulați sesiunea curentă de inventariere?')
    ) {
      return;
    }
    try {
      const res = await apiFetch<{ audit: PersonAudit }>(
        `/api/persons/audits/${activeAudit.id}/complete`,
        {
          method: 'POST',
          body: JSON.stringify({ status, notes: auditNotes }),
        }
      );
      setViewedAudit(res.audit);
      setLastScanFeedback(null);
      showToast(
        'ok',
        status === 'completed'
          ? 'Inventarierea a fost finalizată și salvată în istoric.'
          : 'Sesiunea de inventariere a fost anulată.'
      );
      await Promise.all([loadPersons(), loadPersonDetail(selectedPersonId)]);
      setViewedAudit(res.audit);
    } catch (err: unknown) {
      showToast('err', err instanceof ApiError ? err.message : 'Eroare la finalizarea inventarierii.');
    }
  };

  const triggerPrint = (mode: 'inventory' | 'audit') => {
    setPrintMode(mode);
    setTimeout(() => window.print(), 80);
  };

  const printFisaM87 = () => {
    if (!detail) return;
    const p = detail.person;
    const echelon = settings.doc_header_echelon || 'MINISTERUL APĂRĂRII NAȚIONALE';
    const unitName = settings.institution_name || 'Unitatea Militară';
    const win = window.open('', '_blank', 'width=940,height=760');
    if (!win) return;
    const productMap = new Map(products.map((pr) => [pr.id, pr]));
    const rowsHtml = detail.active_assignments
      .map((a, idx) => {
        const prod = productMap.get(a.product_id);
        const lifespan = prod?.norm_lifespan_months || 0;
        let dueDateStr = 'Fără durată normată';
        if (lifespan > 0 && a.assigned_at) {
          const d = new Date(a.assigned_at.slice(0, 10));
          if (!isNaN(d.getTime())) {
            d.setMonth(d.getMonth() + lifespan);
            dueDateStr = `${lifespan} luni (scadent ${d.toISOString().slice(0, 10)})`;
          }
        }
        return `<tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td>${a.product_name}<br/><small>${a.product_barcode}</small></td>
          <td style="text-align:center;">${a.inventory_number || 'N/A'}</td>
          <td style="text-align:center;">${a.quantity} ${a.product_unit}</td>
          <td>${a.assigned_at.slice(0, 10)}</td>
          <td>${dueDateStr}</td>
          <td>${a.document_no || 'N/A'}</td>
          <td style="text-align:right;">${(Number(a.quantity) * Number(a.unit_price || 0)).toFixed(2)}</td>
        </tr>`;
      })
      .join('');
    win.document.write(`<!doctype html><html lang="ro"><head><meta charset="utf-8"/><title>Fișă individuală M.87/2009 ${p.full_name}</title>
<style>
body{font-family:"Times New Roman",serif;padding:26px;color:#111;font-size:12px;}
h1{font-size:16px;text-align:center;margin:10px 0 4px;}
.sub{text-align:center;font-size:11px;color:#444;margin-bottom:14px;}
.meta{display:flex;justify-content:space-between;margin-bottom:10px;}
.box{border:1px solid #222;padding:8px 10px;margin-bottom:12px;display:grid;grid-template-columns:1fr 1fr;gap:6px;}
table{width:100%;border-collapse:collapse;}
th,td{border:1px solid #222;padding:6px 7px;text-align:left;}
th{background:#f0f3f8;text-align:center;}
.signs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:36px;text-align:center;}
@media print{button{display:none!important;}}
</style></head><body>
<div class="meta"><div><strong>${echelon}</strong><br/>${unitName}</div><div style="text-align:right;">Ordin MApN nr. M.87/2009<br/>Data: ${new Date().toISOString().slice(0, 10)}</div></div>
<h1>FIȘĂ INDIVIDUALĂ DE ECHIPARE ȘI EVIDENȚĂ NOMINALĂ</h1>
<div class="sub">Evidența bunurilor aflate în folosința personală și a duratelor normate de uzură</div>
<div class="box">
  <div><strong>Grad, nume și prenume:</strong> ${p.full_name}</div>
  <div><strong>Marcă / Cod:</strong> ${p.employee_code || 'N/A'}</div>
  <div><strong>Subunitate / Departament:</strong> ${p.department || 'N/A'}</div>
  <div><strong>Funcție:</strong> ${p.job_title || 'N/A'}</div>
  <div><strong>Situație prezență (Fi.-12 art. 32):</strong> ${p.mission_status || 'prezent'} ${p.mission_details ? `(${p.mission_details})` : ''}</div>
  <div><strong>Valoare totală în folosință:</strong> ${activeTotalValue.toFixed(2)} RON</div>
</div>
<table>
  <thead><tr><th>Nr.</th><th>Denumire bun material</th><th>Nr. inv. / Serie</th><th>Cant.</th><th>Data primirii</th><th>Durată normată (M.87/2009)</th><th>Document</th><th>Valoare (RON)</th></tr></thead>
  <tbody>${rowsHtml || '<tr><td colspan="8" style="text-align:center;">Fără bunuri în folosință activă.</td></tr>'}</tbody>
</table>
<div class="signs"><div><strong>Șef logistică / Intendență</strong><br/><br/>${settings.doc_logistics_chief || '...........................'}</div><div><strong>Gestionar</strong><br/><br/>...........................</div><div><strong>Semnătura titularului</strong><br/><br/>${p.full_name}</div></div>
<div style="margin-top:20px;text-align:center;"><button onclick="window.print()" style="padding:8px 18px;font-size:13px;cursor:pointer;">Tipărește Fișa M.87/2009</button></div>
</body></html>`);
    win.document.close();
  };

  const selectedPerson = detail?.person ?? null;
  const activeTotalValue = useMemo(
    () =>
      (detail?.active_assignments || []).reduce(
        (acc, a) => acc + Number(a.quantity) * Number(a.unit_price || 0),
        0
      ),
    [detail]
  );

  const displayAudit = viewedAudit || activeAudit;

  return (
    <div className="space-y-5">
      {/* Page header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Gestiune pe persoană</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Inventar nominal pe angajat, predări-restituiri din gestiuni și inventariere rapidă cu checklist prin scanare.
          </p>
        </div>
        {canManageStock && (
          <button onClick={openCreatePerson} className="btn-primary">
            <Plus className="w-4 h-4" /> Persoană nouă
          </button>
        )}
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 border ${
            toast.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main 2-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Persons directory */}
        <div className="lg:col-span-4 card p-4 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Caută persoană, marcă, departament..."
              className="input-field pl-9 py-2 text-xs"
            />
          </div>

          {loadingList ? (
            <div className="py-8 text-center text-xs text-slate-400">Se încarcă persoanele...</div>
          ) : filteredPersons.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-xs text-slate-400">Nu s-au găsit persoane.</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[680px] overflow-y-auto pr-1">
              {filteredPersons.map((p) => {
                const selected = p.id === selectedPersonId;
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      setSelectedPersonId(p.id);
                      setActiveTab(p.active_audit_id ? 'audit' : 'inventory');
                    }}
                    className={`w-full text-left p-3.5 rounded-xl border transition ${
                      selected
                        ? 'bg-sky-50/80 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700'
                        : 'bg-slate-50/60 dark:bg-night-surface/70 border-slate-200/70 dark:border-night-border hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-sm text-slate-900 dark:text-white truncate">
                          {p.full_name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {p.department || 'Fără departament'}
                          {p.room_location ? ` · ${p.room_location}` : ''}
                        </div>
                      </div>
                      {p.employee_code && (
                        <span className="badge-slate font-mono text-[10px] shrink-0">
                          {p.employee_code}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                      <span className="badge-sky text-[11px]">
                        {p.active_assignments_count || 0} poziții · {p.active_units || 0} unit.
                      </span>
                      <span className="badge-slate text-[11px] tabular-nums">
                        {Number(p.active_value || 0).toLocaleString('ro-RO', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        RON
                      </span>
                      {p.active_audit_id && (
                        <span className="badge-peach text-[10px]">Inventariere activă</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Selected person detail & inventory / scan checklist */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedPersonId || loadingDetail ? (
            <div className="card p-10 text-center text-xs text-slate-400">
              {loadingDetail ? 'Se încarcă fișa persoanei...' : 'Selectați o persoană din listă.'}
            </div>
          ) : !selectedPerson || !detail ? (
            <div className="card p-10 text-center text-xs text-slate-400">
              Fișa persoanei nu este disponibilă.
            </div>
          ) : (
            <>
              {/* Person header card */}
              <div className="card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                        {selectedPerson.full_name}
                      </h3>
                      {selectedPerson.employee_code && (
                        <span className="badge-lavender font-mono text-[11px]">
                          {selectedPerson.employee_code}
                        </span>
                      )}
                      {selectedPerson.mission_status && selectedPerson.mission_status !== 'prezent' && (
                        <span className="badge-rose text-[11px]" title={selectedPerson.mission_details || ''}>
                          {selectedPerson.mission_status === 'misiune_externa'
                            ? 'Misiune externă (Fi.-12 art. 32)'
                            : selectedPerson.mission_status === 'detasat'
                              ? 'Detașat > 60 zile'
                              : 'Concediu prelungit'}
                        </span>
                      )}
                      {activeAudit && (
                        <span className="badge-peach text-[11px]">
                          Inventariere în curs ({activeAudit.summary.progress_pct}%)
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      {selectedPerson.department && (
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          {selectedPerson.department}
                          {selectedPerson.job_title ? ` · ${selectedPerson.job_title}` : ''}
                        </span>
                      )}
                      {selectedPerson.room_location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          {selectedPerson.room_location}
                        </span>
                      )}
                      {selectedPerson.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          {selectedPerson.phone}
                        </span>
                      )}
                      {selectedPerson.email && (
                        <span className="inline-flex items-center gap-1">
                          <Mail className="w-3.5 h-3.5 text-slate-400" />
                          {selectedPerson.email}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Quick edit/delete/export */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() =>
                        downloadFile(
                          `/api/persons/${selectedPerson.id}/export.csv`,
                          `inventar-${selectedPerson.employee_code || selectedPerson.id}.csv`
                        )
                      }
                      className="btn-soft text-xs py-1.5 px-2.5"
                      title="Export CSV"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                    <button
                      onClick={() => triggerPrint('inventory')}
                      className="btn-soft text-xs py-1.5 px-2.5"
                      title="Tipărește fișă inventar personal"
                    >
                      <Printer className="w-3.5 h-3.5" /> Fișă
                    </button>
                    <button
                      onClick={printFisaM87}
                      className="btn-soft text-xs py-1.5 px-2.5"
                      title="Tipărește Fișa individuală de echipare conform Ordinului M.87/2009"
                    >
                      <Printer className="w-3.5 h-3.5" /> M.87/2009
                    </button>
                    {canManageStock && (
                      <>
                        <button
                          onClick={() => openEditPerson(selectedPerson)}
                          className="btn-soft text-xs py-1.5 px-2.5"
                          title="Editează date persoană"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeactivatePerson(selectedPerson)}
                          className="btn-soft text-xs py-1.5 px-2.5 text-rose-600 dark:text-rose-400"
                          title="Dezactivează persoană"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Summary strip + primary workflow buttons */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200/70 dark:border-night-border">
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <div>
                      <span className="text-slate-400">Bunuri active: </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {detail.active_assignments.length} poziții
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">Valoare inventar: </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                        {activeTotalValue.toLocaleString('ro-RO', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        RON
                      </span>
                    </div>
                  </div>

                  {canManageStock && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button onClick={() => openAssignModal()} className="btn-pastel-mint text-xs">
                        <PackagePlus className="w-4 h-4" /> Predă bun din gestiune
                      </button>
                      <button onClick={startAudit} className="btn-primary text-xs">
                        <ClipboardCheck className="w-4 h-4" />
                        {activeAudit ? 'Continuă inventarierea' : 'Pornește inventariere (Scanare)'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Tabs */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    onClick={() => setActiveTab('inventory')}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition ${
                      activeTab === 'inventory'
                        ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200'
                        : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-night-surface'
                    }`}
                  >
                    Inventar activ ({detail.active_assignments.length})
                  </button>
                  <button
                    onClick={() => setActiveTab('audit')}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition inline-flex items-center gap-1.5 ${
                      activeTab === 'audit'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                        : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-night-surface'
                    }`}
                  >
                    <ScanBarcode className="w-3.5 h-3.5" />
                    Inventariere prin scanare
                    {activeAudit && (
                      <span className="px-1.5 py-0.2 rounded-full bg-amber-200/90 text-amber-900 dark:bg-amber-800 dark:text-amber-100 text-[10px]">
                        LIVE
                      </span>
                    )}
                  </button>
                  <button
                    onClick={() => setActiveTab('history')}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition inline-flex items-center gap-1.5 ${
                      activeTab === 'history'
                        ? 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200'
                        : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-night-surface'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    Istoric ({detail.audits.length + detail.returned_assignments.length})
                  </button>
                </div>
              </div>

              {/* TAB 1: Active Inventory */}
              {activeTab === 'inventory' && (
                <div className="card overflow-hidden">
                  {detail.active_assignments.length === 0 ? (
                    <div className="p-10 text-center space-y-3">
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        {selectedPerson.full_name} nu are încă bunuri predate în gestiune personală.
                      </p>
                      {canManageStock && (
                        <button onClick={() => openAssignModal()} className="btn-pastel-mint text-xs">
                          <PackagePlus className="w-4 h-4" /> Predă primul bun din gestiune
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200/80 dark:border-night-border bg-slate-50/80 dark:bg-night-surface/60 text-slate-500 dark:text-slate-400">
                            <th className="py-3 px-4 font-medium">Produs / Cod bare</th>
                            <th className="py-3 px-3 font-medium">Nr. inv.</th>
                            <th className="py-3 px-3 font-medium">Gestiune origine</th>
                            <th className="py-3 px-3 font-medium text-right">Cant.</th>
                            <th className="py-3 px-3 font-medium">Stare / PV</th>
                            {canManageStock && <th className="py-3 px-4 font-medium text-right">Acțiuni</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                          {detail.active_assignments.map((a) => (
                            <tr
                              key={a.id}
                              className="hover:bg-slate-50/70 dark:hover:bg-night-surface/40 transition"
                            >
                              <td className="py-3 px-4">
                                <div className="font-medium text-slate-800 dark:text-slate-100">
                                  {a.product_name}
                                </div>
                                <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                                  {a.product_barcode}
                                </div>
                                {a.notes && (
                                  <div className="text-[11px] text-slate-400 mt-0.5 italic">
                                    {a.notes}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3">
                                {a.inventory_number ? (
                                  <span className="badge-lavender font-mono text-[11px]">
                                    {a.inventory_number}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">/</span>
                                )}
                              </td>
                              <td className="py-3 px-3">
                                <span className="badge-peach text-[11px]">{a.warehouse_code}</span>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  {a.warehouse_name}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right tabular-nums">
                                <div className="font-semibold text-slate-800 dark:text-slate-100">
                                  {a.quantity} {a.product_unit}
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {(Number(a.quantity) * Number(a.unit_price || 0)).toLocaleString(
                                    'ro-RO',
                                    { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                                  )}{' '}
                                  RON
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <span className="badge-mint text-[11px]">{a.condition_status}</span>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                  {a.document_no || '/'} · {a.assigned_at.slice(0, 10)}
                                </div>
                              </td>
                              {canManageStock && (
                                <td className="py-3 px-4 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      onClick={() => openReturnModal(a)}
                                      className="btn-pastel-lavender text-[11px] py-1 px-2"
                                      title="Restituie bunul înapoi în gestiune"
                                    >
                                      <ArrowDownLeft className="w-3.5 h-3.5" /> Restituie
                                    </button>
                                    {persons.length > 1 && (
                                      <button
                                        onClick={() => openTransferModal(a)}
                                        className="btn-soft text-[11px] py-1 px-2"
                                        title="Transferă către altă persoană"
                                      >
                                        <ArrowLeftRight className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: Barcode-driven Inventory Audit Checklist */}
              {activeTab === 'audit' && (
                <div className="space-y-4">
                  {!displayAudit ? (
                    <div className="card p-8 text-center space-y-4">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-100/90 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center mx-auto">
                        <ScanBarcode className="w-6 h-6" />
                      </div>
                      <div className="max-w-md mx-auto space-y-1">
                        <h4 className="text-base font-semibold">
                          Inventariere prin scanare pentru {selectedPerson.full_name}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Pornește o sesiune de verificare: aplicația generează automat checklist-ul
                          cu cele {detail.active_assignments.length} poziții active, iar fiecare
                          scanare cu cititorul bifează instant produsul, semnalând lipsurile sau
                          bunurile care nu aparțin persoanei.
                        </p>
                      </div>
                      {canManageStock && (
                        <button onClick={startAudit} className="btn-primary">
                          <ClipboardCheck className="w-4 h-4" /> Pornește inventariere acum
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Live Scanner Bar when audit is in progress */}
                      {displayAudit.status === 'in_progress' && canManageStock ? (
                        <div className="card p-4 space-y-3 border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
                                <ScanBarcode className="w-4 h-4" />
                              </span>
                              <div>
                                <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                                  Mod inventariere LIVE · Cititorul bifează direct checklist-ul
                                </div>
                                <div className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                                  Scanați codul de bare al produsului sau nr. de inventar (USB HID / COM).
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {webSerialSupported && (
                                serialConnected ? (
                                  <button
                                    onClick={onDisconnectSerial}
                                    className="btn-pastel-mint text-[11px] py-1 px-2.5"
                                  >
                                    <Usb className="w-3.5 h-3.5" /> COM conectat
                                  </button>
                                ) : (
                                  <div className="inline-flex items-center gap-1">
                                    <select
                                      value={baudRate}
                                      onChange={(e) => setBaudRate(Number(e.target.value))}
                                      className="input-field py-1 px-2 text-[11px] w-20"
                                    >
                                      {[9600, 19200, 38400, 57600, 115200].map((b) => (
                                        <option key={b} value={b}>
                                          {b}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      onClick={() => onConnectSerial(baudRate)}
                                      className="btn-soft text-[11px] py-1 px-2.5"
                                    >
                                      <Usb className="w-3.5 h-3.5" /> Cititor COM
                                    </button>
                                  </div>
                                )
                              )}
                              <button
                                onClick={onToggleSound}
                                className="btn-soft text-[11px] py-1 px-2.5"
                                title="Feedback audio"
                              >
                                {soundEnabled ? (
                                  <Volume2 className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                                )}
                              </button>
                            </div>
                          </div>

                          {serialError && (
                            <div className="text-[11px] text-rose-600 dark:text-rose-400">
                              {serialError}
                            </div>
                          )}

                          {/* Manual / focused barcode input */}
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!manualScanCode.trim()) return;
                              handleAuditScan(manualScanCode.trim(), 'manual');
                              setManualScanCode('');
                            }}
                            className="flex gap-2"
                          >
                            <input
                              ref={scanInputRef}
                              type="text"
                              data-scanner-input="true"
                              value={manualScanCode}
                              onChange={(e) => setManualScanCode(e.target.value)}
                              placeholder="Scanează cu cititorul sau introdu cod bare / nr. inventar și apasă Enter..."
                              className="input-field font-mono text-xs flex-1"
                              disabled={scanBusy}
                            />
                            <button
                              type="submit"
                              disabled={scanBusy || !manualScanCode.trim()}
                              className="btn-primary text-xs shrink-0"
                            >
                              <Check className="w-4 h-4" /> Verifică
                            </button>
                          </form>

                          {/* Instant scan feedback banner */}
                          {lastScanFeedback && (
                            <div
                              className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                                lastScanFeedback.outcome === 'matched'
                                  ? 'bg-emerald-100/80 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                                  : lastScanFeedback.outcome === 'partial'
                                    ? 'bg-sky-100/80 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-200'
                                    : lastScanFeedback.outcome === 'unknown'
                                      ? 'bg-rose-100/80 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200'
                                      : 'bg-amber-100/80 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                              }`}
                            >
                              <div className="flex items-center gap-2 font-medium">
                                {lastScanFeedback.outcome === 'matched' ||
                                lastScanFeedback.outcome === 'partial' ? (
                                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                                ) : lastScanFeedback.outcome === 'unknown' ? (
                                  <XCircle className="w-4 h-4 shrink-0" />
                                ) : (
                                  <AlertTriangle className="w-4 h-4 shrink-0" />
                                )}
                                <span>{lastScanFeedback.message}</span>
                              </div>
                              {lastScanFeedback.outcome === 'unexpected' &&
                                lastScanFeedback.productId && (
                                  <button
                                    onClick={() => openAssignModal(lastScanFeedback.productId)}
                                    className="btn-pastel-mint text-[11px] py-1 px-2.5"
                                  >
                                    <PackagePlus className="w-3.5 h-3.5" /> Predă din gestiune
                                  </button>
                                )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="card p-4 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-night-surface/70">
                          <div className="text-xs">
                            <span className="font-semibold">
                              Inventariere #{displayAudit.id}
                            </span>{' '}
                            <span
                              className={
                                displayAudit.status === 'completed'
                                  ? 'badge-mint ml-1'
                                  : 'badge-rose ml-1'
                              }
                            >
                              {displayAudit.status === 'completed' ? 'Finalizată' : 'Anulată'}
                            </span>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              Începută: {displayAudit.started_at}
                              {displayAudit.completed_at
                                ? ` · Finalizată: ${displayAudit.completed_at}`
                                : ''}
                              {displayAudit.started_by_name
                                ? ` · Operator: ${displayAudit.started_by_name}`
                                : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => triggerPrint('audit')}
                              className="btn-soft text-xs py-1.5"
                            >
                              <Printer className="w-3.5 h-3.5" /> Tipărește PV
                            </button>
                            {canManageStock && (
                              <button onClick={startAudit} className="btn-primary text-xs py-1.5">
                                <ClipboardCheck className="w-3.5 h-3.5" /> Inventariere nouă
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Progress summary */}
                      <div className="card p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-700 dark:text-slate-200">
                            Progres verificare: {displayAudit.summary.verified_units} /{' '}
                            {displayAudit.summary.expected_units} unități (
                            {displayAudit.summary.progress_pct}%)
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="badge-mint">
                              Bifate: {displayAudit.summary.matched_lines}
                            </span>
                            {displayAudit.summary.partial_lines > 0 && (
                              <span className="badge-sky">
                                Parțial: {displayAudit.summary.partial_lines}
                              </span>
                            )}
                            <span className="badge-peach">
                              Rămase / Lipsă: {displayAudit.summary.missing_lines}
                            </span>
                            {displayAudit.summary.over_lines +
                              displayAudit.summary.unexpected_lines +
                              displayAudit.summary.unknown_lines >
                              0 && (
                              <span className="badge-rose">
                                Plus / Neașteptate:{' '}
                                {displayAudit.summary.over_lines +
                                  displayAudit.summary.unexpected_lines +
                                  displayAudit.summary.unknown_lines}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-night-surface overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500 dark:bg-emerald-400 transition-all duration-300"
                            style={{ width: `${displayAudit.summary.progress_pct}%` }}
                          />
                        </div>
                      </div>

                      {/* Checklist items */}
                      <div className="card overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-200/70 dark:border-night-border flex items-center justify-between">
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            Checklist bunuri în gestiunea lui {selectedPerson.full_name}
                          </h4>
                          <span className="text-[11px] text-slate-400">
                            Click pe bifă pentru ajustare manuală
                          </span>
                        </div>

                        {displayAudit.items.length === 0 ? (
                          <div className="p-8 text-center text-xs text-slate-400">
                            Persoana nu are bunuri scriptice în listă. Puteți totuși scana bunuri găsite faptic.
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-100 dark:divide-night-border">
                            {displayAudit.items.map((item) => {
                              const isHighlighted = lastScanFeedback?.matchedItemId === item.id;
                              const isExpected = item.item_type === 'expected';
                              const isChecked =
                                isExpected && Number(item.scanned_qty) >= Number(item.expected_qty);
                              const editable =
                                displayAudit.status === 'in_progress' && canManageStock;

                              const statusPill =
                                item.check_status === 'matched'
                                  ? { label: 'Verificat', cls: 'badge-mint' }
                                  : item.check_status === 'partial'
                                    ? { label: 'Parțial', cls: 'badge-sky' }
                                    : item.check_status === 'pending'
                                      ? { label: 'Lipsă / Neverificat', cls: 'badge-peach' }
                                      : item.check_status === 'over'
                                        ? { label: 'Plus (+)', cls: 'badge-lavender' }
                                        : item.check_status === 'unexpected'
                                          ? { label: 'Nu e pe fișă', cls: 'badge-rose' }
                                          : { label: 'Cod neînregistrat', cls: 'badge-rose' };

                              return (
                                <div
                                  key={item.id}
                                  className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 transition ${
                                    isHighlighted
                                      ? 'bg-emerald-50/90 dark:bg-emerald-950/40 ring-1 ring-inset ring-emerald-300 dark:ring-emerald-700'
                                      : isChecked
                                        ? 'bg-emerald-50/30 dark:bg-emerald-950/15'
                                        : item.item_type !== 'expected'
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
                                          updateAuditItemQty(
                                            displayAudit.id,
                                            item.id,
                                            isChecked ? 0 : Number(item.expected_qty)
                                          )
                                        }
                                        className={`mt-0.5 shrink-0 transition ${
                                          isChecked
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-slate-300 dark:text-slate-600 hover:text-sky-500'
                                        }`}
                                        title={
                                          isChecked
                                            ? 'Debifează manual'
                                            : 'Bifează complet manual'
                                        }
                                      >
                                        {isChecked ? (
                                          <CheckCircle2 className="w-5 h-5" />
                                        ) : (
                                          <Circle className="w-5 h-5" />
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
                                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
                                        <span className="font-mono">{item.barcode}</span>
                                        {item.inventory_number && (
                                          <span className="text-violet-600 dark:text-violet-300 font-mono">
                                            Nr. inv: {item.inventory_number}
                                          </span>
                                        )}
                                        {item.warehouse_name && <span>{item.warehouse_name}</span>}
                                      </div>
                                      {item.notes && (
                                        <div className="text-[11px] text-rose-600 dark:text-rose-300 mt-0.5">
                                          {item.notes}
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2.5 shrink-0">
                                    <span className={statusPill.cls}>{statusPill.label}</span>

                                    <div className="flex items-center gap-1 bg-slate-100 dark:bg-night-surface rounded-lg px-2 py-1 text-xs font-mono tabular-nums">
                                      {editable && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateAuditItemQty(
                                              displayAudit.id,
                                              item.id,
                                              Math.max(0, Number(item.scanned_qty) - 1)
                                            )
                                          }
                                          className="p-0.5 text-slate-500 hover:text-slate-800 dark:hover:text-white"
                                          title="Scade 1"
                                        >
                                          <Minus className="w-3 h-3" />
                                        </button>
                                      )}
                                      <span className="px-1 font-semibold">
                                        {item.scanned_qty}
                                        {isExpected ? ` / ${item.expected_qty}` : ''}
                                      </span>
                                      {editable && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateAuditItemQty(
                                              displayAudit.id,
                                              item.id,
                                              Number(item.scanned_qty) + 1
                                            )
                                          }
                                          className="p-0.5 text-slate-500 hover:text-slate-800 dark:hover:text-white"
                                          title="Adaugă 1"
                                        >
                                          <Plus className="w-3 h-3" />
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

                      {/* Complete / Print controls for active audit */}
                      {displayAudit.status === 'in_progress' && canManageStock && (
                        <div className="card p-4 space-y-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                              Observații / concluzii proces-verbal inventariere
                            </label>
                            <textarea
                              rows={2}
                              value={auditNotes}
                              onChange={(e) => setAuditNotes(e.target.value)}
                              placeholder="Ex: Toate bunurile verificate corespund stării fizice; lipsurile se vor clarifica prin referat..."
                              className="input-field text-xs"
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              onClick={() => finishAudit('cancelled')}
                              className="btn-pastel-rose text-xs"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Anulează sesiunea
                            </button>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                onClick={() => triggerPrint('audit')}
                                className="btn-soft text-xs"
                              >
                                <Printer className="w-3.5 h-3.5" /> Tipărește PV
                              </button>
                              <button
                                onClick={() => finishAudit('completed')}
                                className="btn-primary text-xs"
                              >
                                <CheckCircle2 className="w-4 h-4" /> Finalizează inventarierea
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* TAB 3: History (past audits + returned/transferred items) */}
              {activeTab === 'history' && (
                <div className="space-y-4">
                  <div className="card overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200/70 dark:border-night-border">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Istoric inventarieri pe persoană ({detail.audits.length})
                      </h4>
                    </div>
                    {detail.audits.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">
                        Nu există încă inventarieri înregistrate pentru această persoană.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-night-border">
                        {detail.audits.map((a) => (
                          <div
                            key={a.id}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <div className="font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                <span>Inventariere #{a.id}</span>
                                <span
                                  className={
                                    a.status === 'completed'
                                      ? 'badge-mint'
                                      : a.status === 'in_progress'
                                        ? 'badge-peach'
                                        : 'badge-rose'
                                  }
                                >
                                  {a.status === 'completed'
                                    ? 'Finalizată'
                                    : a.status === 'in_progress'
                                      ? 'În curs'
                                      : 'Anulată'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {a.started_at}
                                {a.started_by_name ? ` · ${a.started_by_name}` : ''}
                                {a.notes ? ` · ${a.notes}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="badge-sky">
                                {a.verified_lines} / {a.expected_lines} verificate
                              </span>
                              {a.extra_lines > 0 && (
                                <span className="badge-rose">+{a.extra_lines} neașteptate</span>
                              )}
                              <button
                                onClick={() => inspectPastAudit(a.id)}
                                className="btn-soft text-[11px] py-1 px-2.5"
                              >
                                Deschide
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="card overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200/70 dark:border-night-border">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Bunuri restituite sau transferate ({detail.returned_assignments.length})
                      </h4>
                    </div>
                    {detail.returned_assignments.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">
                        Nu există restituiri sau transferuri în istoric.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-night-border">
                        {detail.returned_assignments.map((r) => (
                          <div
                            key={r.id}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <div className="font-medium text-slate-700 dark:text-slate-200">
                                {r.product_name}{' '}
                                <span className="font-mono text-[11px] text-slate-400">
                                  ({r.product_barcode})
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                Predat: {r.assigned_at.slice(0, 10)} · Închis:{' '}
                                {r.returned_at?.slice(0, 10) || '/'}
                                {r.return_warehouse_code
                                  ? ` → Gestiunea ${r.return_warehouse_code}`
                                  : ''}
                                {r.return_notes ? ` · ${r.return_notes}` : ''}
                              </div>
                            </div>
                            <span className="badge-slate tabular-nums">
                              {r.quantity} {r.product_unit}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* MODAL 1: Creare / Editare Persoană                                */}
      {/* ================================================================= */}
      {personModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="card w-full max-w-lg p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {personModal.editing ? 'Editează persoană' : 'Persoană nouă (Titular inventar)'}
              </h3>
              <button
                onClick={() => setPersonModal({ open: false, editing: null })}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
                {modalError}
              </div>
            )}

            <form onSubmit={submitPerson} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Cod / Marcă</label>
                  <input
                    type="text"
                    value={personForm.employee_code}
                    onChange={(e) =>
                      setPersonForm({ ...personForm, employee_code: e.target.value })
                    }
                    placeholder="Ex: ANG-004"
                    className="input-field font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">Nume și prenume *</label>
                  <input
                    type="text"
                    required
                    value={personForm.full_name}
                    onChange={(e) => setPersonForm({ ...personForm, full_name: e.target.value })}
                    placeholder="Ex: Ion Vasilescu"
                    className="input-field text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Departament / Serviciu</label>
                  <input
                    type="text"
                    value={personForm.department}
                    onChange={(e) => setPersonForm({ ...personForm, department: e.target.value })}
                    placeholder="Ex: Direcția Economică"
                    className="input-field text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Funcție</label>
                  <input
                    type="text"
                    value={personForm.job_title}
                    onChange={(e) => setPersonForm({ ...personForm, job_title: e.target.value })}
                    placeholder="Ex: Referent de specialitate"
                    className="input-field text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Birou / Cameră</label>
                  <input
                    type="text"
                    value={personForm.room_location}
                    onChange={(e) =>
                      setPersonForm({ ...personForm, room_location: e.target.value })
                    }
                    placeholder="Corp A, Cam. 204"
                    className="input-field text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Telefon</label>
                  <input
                    type="text"
                    value={personForm.phone}
                    onChange={(e) => setPersonForm({ ...personForm, phone: e.target.value })}
                    placeholder="021-..."
                    className="input-field text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Email</label>
                  <input
                    type="email"
                    value={personForm.email}
                    onChange={(e) => setPersonForm({ ...personForm, email: e.target.value })}
                    placeholder="nume@institutie.local"
                    className="input-field text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Observații</label>
                <textarea
                  rows={2}
                  value={personForm.notes}
                  onChange={(e) => setPersonForm({ ...personForm, notes: e.target.value })}
                  className="input-field text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 dark:border-night-border">
                <div>
                  <label className="block text-xs font-medium mb-1">Situație prezență (Fi.-12 art. 32)</label>
                  <select
                    value={personForm.mission_status}
                    onChange={(e) =>
                      setPersonForm({
                        ...personForm,
                        mission_status: e.target.value as
                          | 'prezent'
                          | 'misiune_externa'
                          | 'detasat'
                          | 'concediu_lung',
                      })
                    }
                    className="input-field text-xs"
                  >
                    <option value="prezent">Prezent în unitate</option>
                    <option value="misiune_externa">Misiune externă (&gt; 60 zile)</option>
                    <option value="detasat">Detașat la altă unitate</option>
                    <option value="concediu_lung">Concediu medical / studii prelungit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Detalii misiune / OZU</label>
                  <input
                    type="text"
                    value={personForm.mission_details}
                    onChange={(e) => setPersonForm({ ...personForm, mission_details: e.target.value })}
                    placeholder="ex. Misiune NATO 180 zile, OZU 112"
                    className="input-field text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPersonModal({ open: false, editing: null })}
                  className="btn-soft text-xs"
                >
                  Anulează
                </button>
                <button type="submit" disabled={submitting} className="btn-primary text-xs">
                  {submitting ? 'Se salvează...' : 'Salvează'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 2: Predare bun din gestiune către persoană                  */}
      {/* ================================================================= */}
      {assignModalOpen && selectedPerson && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="card w-full max-w-lg p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Predă bun din gestiune</h3>
                <p className="text-xs text-slate-400">
                  Destinatar: <span className="font-medium text-slate-700 dark:text-slate-200">{selectedPerson.full_name}</span> (scade automat stocul din gestiune)
                </p>
              </div>
              <button
                onClick={() => setAssignModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
                {modalError}
              </div>
            )}

            <form onSubmit={submitAssign} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Gestiune sursă *</label>
                <select
                  required
                  value={assignForm.warehouse_id}
                  onChange={(e) =>
                    setAssignForm({ ...assignForm, warehouse_id: Number(e.target.value) })
                  }
                  className="input-field text-xs"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Caută / Selectează produs *</label>
                <input
                  type="text"
                  value={assignProductFilter}
                  onChange={(e) => setAssignProductFilter(e.target.value)}
                  placeholder="Filtrează după nume sau cod de bare..."
                  className="input-field text-xs mb-2"
                />
                <select
                  required
                  value={assignForm.product_id}
                  onChange={(e) =>
                    setAssignForm({ ...assignForm, product_id: Number(e.target.value) })
                  }
                  className="input-field text-xs"
                >
                  <option value={0}>Alege produsul...</option>
                  {warehouseProducts.map(({ product, available }) => (
                    <option key={product.id} value={product.id}>
                      [{product.barcode}] {product.name} · Disponibil: {available} {product.unit}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Cantitate *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    value={assignForm.quantity}
                    onChange={(e) => setAssignForm({ ...assignForm, quantity: e.target.value })}
                    className="input-field text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Nr. inventar / Serie</label>
                  <input
                    type="text"
                    value={assignForm.inventory_number}
                    onChange={(e) =>
                      setAssignForm({ ...assignForm, inventory_number: e.target.value })
                    }
                    placeholder="Ex: INV-IT-010"
                    className="input-field font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Stare la predare</label>
                  <select
                    value={assignForm.condition_status}
                    onChange={(e) =>
                      setAssignForm({ ...assignForm, condition_status: e.target.value })
                    }
                    className="input-field text-xs"
                  >
                    {['Nou', 'Bună', 'Uzură medie', 'Necesită verificare'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Nr. Proces-verbal (opțional)</label>
                  <input
                    type="text"
                    value={assignForm.document_no}
                    onChange={(e) => setAssignForm({ ...assignForm, document_no: e.target.value })}
                    placeholder="Ex: PV-2026-015"
                    className="input-field text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Observații</label>
                  <input
                    type="text"
                    value={assignForm.notes}
                    onChange={(e) => setAssignForm({ ...assignForm, notes: e.target.value })}
                    placeholder="Accesorii, mențiuni..."
                    className="input-field text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAssignModalOpen(false)}
                  className="btn-soft text-xs"
                >
                  Anulează
                </button>
                <button
                  type="submit"
                  disabled={submitting || !assignForm.product_id}
                  className="btn-primary text-xs"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  {submitting ? 'Se predă...' : 'Confirmă predarea'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 3: Restituire bun în gestiune                               */}
      {/* ================================================================= */}
      {returnTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="card w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Restituire bun în gestiune</h3>
              <button
                onClick={() => setReturnTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface text-xs space-y-0.5">
              <div className="font-medium">{returnTarget.product_name}</div>
              <div className="text-slate-400">
                În custodie: {returnTarget.quantity} {returnTarget.product_unit}
                {returnTarget.inventory_number ? ` · Nr. inv: ${returnTarget.inventory_number}` : ''}
              </div>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
                {modalError}
              </div>
            )}

            <form onSubmit={submitReturn} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Cantitate restituită *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    max={returnTarget.quantity}
                    required
                    value={returnForm.quantity}
                    onChange={(e) => setReturnForm({ ...returnForm, quantity: e.target.value })}
                    className="input-field text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Document retur</label>
                  <input
                    type="text"
                    value={returnForm.document_no}
                    onChange={(e) => setReturnForm({ ...returnForm, document_no: e.target.value })}
                    placeholder="RET-2026-..."
                    className="input-field text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Gestiune destinație *</label>
                <select
                  required
                  value={returnForm.return_warehouse_id}
                  onChange={(e) =>
                    setReturnForm({ ...returnForm, return_warehouse_id: Number(e.target.value) })
                  }
                  className="input-field text-xs"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Observații la restituire</label>
                <input
                  type="text"
                  value={returnForm.notes}
                  onChange={(e) => setReturnForm({ ...returnForm, notes: e.target.value })}
                  placeholder="Stare la predare înapoi în magazie..."
                  className="input-field text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReturnTarget(null)}
                  className="btn-soft text-xs"
                >
                  Anulează
                </button>
                <button type="submit" disabled={submitting} className="btn-primary text-xs">
                  <ArrowDownLeft className="w-4 h-4" />
                  {submitting ? 'Se procesează...' : 'Confirmă restituirea'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 4: Transfer bun către o altă persoană                       */}
      {/* ================================================================= */}
      {transferTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="card w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Transfer către altă persoană</h3>
              <button
                onClick={() => setTransferTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface text-xs">
              <div className="font-medium">{transferTarget.product_name}</div>
              <div className="text-slate-400">
                Disponibil: {transferTarget.quantity} {transferTarget.product_unit}
              </div>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
                {modalError}
              </div>
            )}

            <form onSubmit={submitTransfer} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Persoană destinatară *</label>
                <select
                  required
                  value={transferForm.target_person_id}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, target_person_id: Number(e.target.value) })
                  }
                  className="input-field text-xs"
                >
                  {persons
                    .filter((p) => p.id !== transferTarget.person_id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} {p.department ? `(${p.department})` : ''}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Cantitate *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    max={transferTarget.quantity}
                    required
                    value={transferForm.quantity}
                    onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })}
                    className="input-field text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Nr. Document</label>
                  <input
                    type="text"
                    value={transferForm.document_no}
                    onChange={(e) =>
                      setTransferForm({ ...transferForm, document_no: e.target.value })
                    }
                    placeholder="TR-P-2026-..."
                    className="input-field text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Observații</label>
                <input
                  type="text"
                  value={transferForm.notes}
                  onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
                  className="input-field text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferTarget(null)}
                  className="btn-soft text-xs"
                >
                  Anulează
                </button>
                <button type="submit" disabled={submitting} className="btn-primary text-xs">
                  <ArrowLeftRight className="w-4 h-4" />
                  {submitting ? 'Se transferă...' : 'Confirmă transferul'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* PRINTABLE AREA: Fișă de inventar personală / Proces-verbal        */}
      {/* ================================================================= */}
      {selectedPerson && detail && (
        <div id="print-person-area" className="hidden print:block text-black bg-white">
          <div className="flex justify-between items-start border-b border-black pb-3 mb-4">
            <div>
              <div className="font-bold text-sm">
                {settings.institution_name || 'Instituție Publică'}
              </div>
              <div className="text-xs">{settings.institution_address || ''}</div>
            </div>
            <div className="text-right text-xs">
              <div>Data tipăririi: {new Date().toLocaleDateString('ro-RO')}</div>
              {selectedPerson.employee_code && <div>Marcă: {selectedPerson.employee_code}</div>}
            </div>
          </div>

          <h1 className="text-center font-bold text-base uppercase mb-3">
            {printMode === 'audit' && displayAudit
              ? `Proces-verbal de Inventariere pe Persoană (#${displayAudit.id})`
              : 'Fișă de Inventar pe Persoană'}
          </h1>

          <div className="text-xs mb-4 space-y-0.5">
            <div>
              <strong>Titular:</strong> {selectedPerson.full_name}
              {selectedPerson.job_title ? ` · ${selectedPerson.job_title}` : ''}
            </div>
            <div>
              <strong>Departament:</strong> {selectedPerson.department || '/'}
              {selectedPerson.room_location ? ` · Birou: ${selectedPerson.room_location}` : ''}
            </div>
          </div>

          {printMode === 'audit' && displayAudit ? (
            <>
              <table className="w-full border-collapse text-xs mb-4">
                <thead>
                  <tr>
                    <th className="border border-black p-1.5 text-left">Nr.</th>
                    <th className="border border-black p-1.5 text-left">Produs</th>
                    <th className="border border-black p-1.5 text-left">Cod bare / Nr. inv.</th>
                    <th className="border border-black p-1.5 text-right">Scriptic</th>
                    <th className="border border-black p-1.5 text-right">Faptic (Scanat)</th>
                    <th className="border border-black p-1.5 text-left">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {displayAudit.items.map((it, idx) => (
                    <tr key={it.id}>
                      <td className="border border-black p-1.5">{idx + 1}</td>
                      <td className="border border-black p-1.5">{it.product_name}</td>
                      <td className="border border-black p-1.5 font-mono">
                        {it.barcode}
                        {it.inventory_number ? ` / ${it.inventory_number}` : ''}
                      </td>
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
            </>
          ) : (
            <table className="w-full border-collapse text-xs mb-6">
              <thead>
                <tr>
                  <th className="border border-black p-1.5 text-left">Nr.</th>
                  <th className="border border-black p-1.5 text-left">Denumire produs</th>
                  <th className="border border-black p-1.5 text-left">Cod bare / Nr. inv.</th>
                  <th className="border border-black p-1.5 text-left">Gestiune</th>
                  <th className="border border-black p-1.5 text-right">Cantitate</th>
                  <th className="border border-black p-1.5 text-right">Valoare (RON)</th>
                  <th className="border border-black p-1.5 text-left">PV / Dată</th>
                </tr>
              </thead>
              <tbody>
                {detail.active_assignments.map((a, idx) => (
                  <tr key={a.id}>
                    <td className="border border-black p-1.5">{idx + 1}</td>
                    <td className="border border-black p-1.5">{a.product_name}</td>
                    <td className="border border-black p-1.5 font-mono">
                      {a.product_barcode}
                      {a.inventory_number ? ` / ${a.inventory_number}` : ''}
                    </td>
                    <td className="border border-black p-1.5">{a.warehouse_code}</td>
                    <td className="border border-black p-1.5 text-right">
                      {a.quantity} {a.product_unit}
                    </td>
                    <td className="border border-black p-1.5 text-right">
                      {(Number(a.quantity) * Number(a.unit_price || 0)).toFixed(2)}
                    </td>
                    <td className="border border-black p-1.5">
                      {a.document_no || '/'} ({a.assigned_at.slice(0, 10)})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="grid grid-cols-2 gap-10 mt-10 text-xs">
            <div>
              <div className="font-bold">Gestionar / Comisie inventariere,</div>
              <div className="mt-8 border-t border-black pt-1">Semnătură</div>
            </div>
            <div>
              <div className="font-bold">Titular inventar ({selectedPerson.full_name}),</div>
              <div className="mt-8 border-t border-black pt-1">Semnătură</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
