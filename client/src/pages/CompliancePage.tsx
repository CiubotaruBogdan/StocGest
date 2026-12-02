import React, { useCallback, useEffect, useState } from 'react';
import {
  Scale,
  FileSpreadsheet,
  CalendarClock,
  Barcode,
  ClipboardList,
  ArrowLeftRight,
  Trash2,
  ShieldAlert,
  Plus,
  Printer,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Unlock,
  X,
  FileText,
  Search,
  Calculator,
} from 'lucide-react';
import { apiFetch, downloadFile } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { AmortizationCasareSection } from '../components/AmortizationCasareSection';
import {
  ComplianceAlertsResponse,
  DamageCase,
  DisposalProposal,
  ManagerGuarantee,
  OfficialInventory,
  Person,
  Product,
  ProductSerialUnit,
  Warehouse,
  WarehouseHandover,
} from '../types';

type TabKey = 'alerts' | 'amortization' | 'serials' | 'inventories' | 'handovers' | 'disposals' | 'damages';

interface CompliancePageProps {
  warehouses: Warehouse[];
  products: Product[];
  onRefreshCore: () => void;
}

const QUALITY_LABELS: Record<string, string> = {
  nou: 'Nou',
  in_folosinta: 'În folosință',
  necesita_reparatii: 'Necesită reparații',
  propus_declasare: 'Propus declasare',
  casat: 'Casat',
  custodie: 'Custodie',
};

const INV_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  planificata: { label: 'Planificată', cls: 'badge-slate' },
  declaratie_luata: { label: 'Declarație luată', cls: 'badge-sky' },
  in_desfasurare: { label: 'În desfășurare', cls: 'badge-peach' },
  finalizata: { label: 'Finalizată', cls: 'badge-lavender' },
  aprobata: { label: 'Aprobată', cls: 'badge-mint' },
};

const DISPOSAL_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  propus: { label: 'Propus', cls: 'badge-slate' },
  avizat_cfp_juridic: { label: 'Avizat CFP / Juridic', cls: 'badge-sky' },
  aprobat: { label: 'Aprobat (termen 20z)', cls: 'badge-peach' },
  casat: { label: 'Casat și scăzut din stoc', cls: 'badge-mint' },
  respins: { label: 'Respins', cls: 'badge-rose' },
};

const DAMAGE_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  constatat: { label: 'Constatat', cls: 'badge-rose' },
  cercetare_administrativa: { label: 'Cercetare administrativă', cls: 'badge-peach' },
  angajament_plata: { label: 'Angajament de plată', cls: 'badge-sky' },
  decizie_imputare: { label: 'Decizie de imputare', cls: 'badge-lavender' },
  solutionat: { label: 'Soluționat', cls: 'badge-mint' },
};

const MEMBER_ROLE_LABELS: Record<string, string> = {
  presedinte: 'președinte',
  membru: 'membru',
  specialist_tehnic: 'specialist tehnic',
};

const NATO_CLASS_LABELS: Record<string, string> = {
  CLASA_I: 'Clasa I',
  CLASA_II: 'Clasa a II-a',
  CLASA_III: 'Clasa a III-a',
  CLASA_IIIA: 'Clasa a III-a A',
  CLASA_IV: 'Clasa a IV-a',
  CLASA_V: 'Clasa a V-a',
};

export const CompliancePage: React.FC<CompliancePageProps> = ({
  warehouses,
  products,
  onRefreshCore,
}) => {
  const { isAdmin, canManageStock, canApproveCompliance, settings } = useAuth();
  const [activeTab, setActiveTab] = useState<TabKey>('alerts');
  const [loading, setLoading] = useState(true);
  const [exportYear, setExportYear] = useState(new Date().getFullYear());
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Data states
  const [alerts, setAlerts] = useState<ComplianceAlertsResponse | null>(null);
  const [serials, setSerials] = useState<ProductSerialUnit[]>([]);
  const [serialSearch, setSerialSearch] = useState('');
  const [inventories, setInventories] = useState<OfficialInventory[]>([]);
  const [handovers, setHandovers] = useState<WarehouseHandover[]>([]);
  const [guarantees, setGuarantees] = useState<ManagerGuarantee[]>([]);
  const [disposals, setDisposals] = useState<DisposalProposal[]>([]);
  const [damages, setDamages] = useState<DamageCase[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);

  // Modals
  const [serialModalOpen, setSerialModalOpen] = useState(false);
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [declInventory, setDeclInventory] = useState<OfficialInventory | null>(null);
  const [listsModal, setListsModal] = useState<{
    inventory: OfficialInventory;
    lists: Record<string, Array<Record<string, unknown>>>;
  } | null>(null);
  const [handoverModalOpen, setHandoverModalOpen] = useState(false);
  const [guaranteeModalOpen, setGuaranteeModalOpen] = useState(false);
  const [disposalModalOpen, setDisposalModalOpen] = useState(false);
  const [damageModalOpen, setDamageModalOpen] = useState(false);

  const closeAnyModal = useCallback(() => {
    setSerialModalOpen(false);
    setInvModalOpen(false);
    setDeclInventory(null);
    setListsModal(null);
    setHandoverModalOpen(false);
    setGuaranteeModalOpen(false);
    setDisposalModalOpen(false);
    setDamageModalOpen(false);
  }, []);

  useEscapeKey(
    closeAnyModal,
    serialModalOpen ||
      invModalOpen ||
      Boolean(declInventory) ||
      Boolean(listsModal) ||
      handoverModalOpen ||
      guaranteeModalOpen ||
      disposalModalOpen ||
      damageModalOpen
  );

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 5000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [alRes, serRes, invRes, handRes, guarRes, dispRes, dmgRes, perRes] = await Promise.all([
        apiFetch<ComplianceAlertsResponse>('/api/compliance/alerts'),
        apiFetch<{ serials: ProductSerialUnit[] }>('/api/compliance/serials'),
        apiFetch<{ inventories: OfficialInventory[] }>('/api/compliance/inventories'),
        apiFetch<{ handovers: WarehouseHandover[] }>('/api/compliance/handovers'),
        apiFetch<{ guarantees: ManagerGuarantee[] }>('/api/compliance/guarantees'),
        apiFetch<{ disposals: DisposalProposal[] }>('/api/compliance/disposals'),
        apiFetch<{ damages: DamageCase[] }>('/api/compliance/damages'),
        apiFetch<{ persons: Person[] }>('/api/persons').catch(() => ({ persons: [] })),
      ]);
      setAlerts(alRes);
      setSerials(serRes.serials);
      setInventories(invRes.inventories);
      setHandovers(handRes.handovers);
      setGuarantees(guarRes.guarantees);
      setDisposals(dispRes.disposals);
      setDamages(dmgRes.damages);
      setPersons(perRes.persons);
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la încărcarea datelor de conformitate.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Form states: Serial
  const [serForm, setSerForm] = useState({
    product_id: '',
    serial_number: '',
    inventory_number: '',
    unit_barcode: '',
    auto_barcode: true,
    warehouse_id: '',
    person_id: '',
    quality_status: 'nou',
    regime: 'serviciu',
    put_in_use_date: '',
    metrology_due_date: '',
    notes: '',
  });

  // Form states: Official Inventory Fi.-12
  const todayStr = new Date().toISOString().slice(0, 10);
  const [invForm, setInvForm] = useState({
    ozu_number: '',
    ozu_date: todayStr,
    title: '',
    inventory_type: 'anuala',
    warehouse_id: '',
    period_start: todayStr,
    period_end: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    freeze_movements: true,
    president_name: '',
    member1_name: '',
    specialist_name: '',
  });

  // Form states: Manager declaration (Anexa 3)
  const [declForm, setDeclForm] = useState({
    manager_name: '',
    other_storage_places: 'Nu dețin valori materiale în alte locuri de depozitare.',
    third_party_goods: 'Nu dețin bunuri aparținând terților.',
    known_discrepancies: 'Nu am cunoștință de plusuri sau lipsuri în gestiune.',
    undocumented_ops: 'Nu am primit și nu am eliberat bunuri fără documente legale.',
    unreceived_or_undispatched: 'Nu există bunuri nerecepționate sau neexpediate.',
    cash_or_valuables: 'Nu dețin numerar sau valori din valorificări.',
    unregistered_docs: 'Toate documentele justificative au fost înregistrate la zi.',
    last_in_doc: '',
    last_out_doc: '',
    signed_date: todayStr,
  });

  // Form states: Handover
  const [handForm, setHandForm] = useState({
    warehouse_id: '',
    ozu_number: '',
    ozu_date: todayStr,
    order_ref: '',
    handover_type: 'predare_primire',
    from_manager_name: '',
    to_manager_name: '',
    delegate_name: '',
    start_date: todayStr,
    inventory_id: '',
    seals_applied: true,
    discrepancies_notes: '',
  });

  // Form states: Guarantee
  const [guarForm, setGuarForm] = useState({
    full_name: '',
    role_category: 'anexa_1_gestionar',
    function_title: 'Gestionar depozit',
    warehouse_id: '',
    contract_no: '',
    contract_date: todayStr,
    base_salary_net: '5500',
    guarantee_multiplier: '1',
    retained_amount: '0',
    bank_name: 'CEC Bank',
    status: 'in_constituire',
    notes: '',
  });

  // Form states: Disposal
  const [dispForm, setDispForm] = useState({
    proposal_no: '',
    proposal_type: 'scoatere_functiune',
    product_id: '',
    serial_unit_id: '',
    warehouse_id: '',
    quantity: '1',
    reason: '',
    inventory_id: '',
    inventory_approved_date: todayStr,
    approval_level: 'comandant_um',
    legal_opinion_no: '',
    cfp_visa_no: '',
  });

  // Form states: Damage Case
  const [dmgForm, setDmgForm] = useState({
    case_no: '',
    inventory_id: '',
    warehouse_id: '',
    product_id: '',
    discrepancy_type: 'minus',
    quantity: '1',
    accounting_value: '0',
    replacement_value: '0',
    responsible_name: '',
    manager_explanation: '',
    commission_notes: '',
    payment_commitment_no: '',
    offer1_supplier: '',
    offer1_price: '',
    offer2_supplier: '',
    offer2_price: '',
    offer3_supplier: '',
    offer3_price: '',
  });

  // Print helpers
  const printDeclaration = (inv: OfficialInventory) => {
    const d = inv.manager_declaration || {};
    const unitName = settings.institution_name || 'Unitatea Militară';
    const win = window.open('', '_blank', 'width=860,height=780');
    if (!win) return;
    win.document.write(`<!doctype html><html lang="ro"><head><meta charset="utf-8"/><title>Declarație gestionar ${inv.ozu_number}</title>
<style>
body{font-family:"Times New Roman",serif;padding:34px;color:#111;font-size:13px;line-height:1.5;}
h1{font-size:16px;text-align:center;margin:12px 0;}
.sub{text-align:center;font-size:12px;margin-bottom:18px;}
ol{padding-left:22px;}
li{margin-bottom:8px;}
.signs{display:flex;justify-content:space-between;margin-top:42px;}
@media print{button{display:none!important;}}
</style></head><body>
<div><strong>${unitName}</strong><br/>Anexa nr. 3 la Normele metodologice Fi.-12 (Ordinul M.150/2012, publicat M.Of. 769/2025)</div>
<h1>DECLARAȚIA GESTIONARULUI ÎNAINTE DE ÎNCEPEREA INVENTARIERII</h1>
<div class="sub">Gestiunea: <strong>${inv.warehouse_code ? `${inv.warehouse_code} ${inv.warehouse_name}` : 'Întreaga unitate'}</strong> | ${inv.ozu_number} din ${inv.ozu_date}</div>
<p>Subsemnatul(a) <strong>${d.manager_name || inv.warehouse_manager || '................................'}</strong>, gestionar al gestiunii menționate, declar pe propria răspundere următoarele:</p>
<ol>
<li>Alte locuri de depozitare: ${d.other_storage_places || ''}</li>
<li>Bunuri aparținând terților: ${d.third_party_goods || ''}</li>
<li>Cunoștință privind plusuri sau lipsuri: ${d.known_discrepancies || ''}</li>
<li>Bunuri primite sau eliberate fără documente: ${d.undocumented_ops || ''}</li>
<li>Bunuri nerecepționate sau neexpediate: ${d.unreceived_or_undispatched || ''}</li>
<li>Numerar sau valori rezultate din valorificare: ${d.cash_or_valuables || ''}</li>
<li>Documente justificative neînregistrate: ${d.unregistered_docs || ''}</li>
<li>Ultimul document de intrare: <strong>${d.last_in_doc || inv.last_in_doc?.document_no || 'N/A'}</strong> | Ultimul document de ieșire: <strong>${d.last_out_doc || inv.last_out_doc?.document_no || 'N/A'}</strong></li>
</ol>
<div class="signs"><div>Data: ${d.signed_date || todayStr}<br/><br/>Gestionar,<br/>Semnătura: ......................</div><div>Dată în fața comisiei de inventariere,<br/><br/>Președinte comisie,<br/>Semnătura: ......................</div></div>
<div style="margin-top:26px;text-align:center;"><button onclick="window.print()" style="padding:8px 18px;cursor:pointer;">Tipărește declarația</button></div>
</body></html>`);
    win.document.close();
  };

  const printSeparateLists = (inv: OfficialInventory, lists: Record<string, Array<Record<string, unknown>>>) => {
    const unitName = settings.institution_name || 'Unitatea Militară';
    const renderTable = (title: string, rows: Array<Record<string, unknown>>, cols: Array<[string, string]>) => {
      if (!rows || rows.length === 0) {
        return `<h3>${title} (0 poziții)</h3><p style="font-style:italic;color:#555;">Fără poziții în această categorie.</p>`;
      }
      return `<h3>${title} (${rows.length} poziții)</h3>
      <table><thead><tr><th>Nr.</th>${cols.map((c) => `<th>${c[1]}</th>`).join('')}<th>Stoc faptic</th></tr></thead>
      <tbody>${rows
        .map(
          (r, i) =>
            `<tr><td style="text-align:center;">${i + 1}</td>${cols
              .map((c) => `<td>${String(r[c[0]] ?? '')}</td>`)
              .join('')}<td></td></tr>`
        )
        .join('')}</tbody></table>`;
    };
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) return;
    win.document.write(`<!doctype html><html lang="ro"><head><meta charset="utf-8"/><title>Liste inventariere Fi.-12 ${inv.ozu_number}</title>
<style>
body{font-family:"Times New Roman",serif;padding:24px;color:#111;font-size:12px;}
h1{font-size:16px;text-align:center;margin:6px 0;}
h3{font-size:13px;margin:16px 0 6px;border-bottom:1px solid #333;padding-bottom:3px;}
table{width:100%;border-collapse:collapse;margin-bottom:10px;}
th,td{border:1px solid #222;padding:5px 6px;text-align:left;}
th{background:#eef2f7;}
.signs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px;margin-top:34px;text-align:center;}
@media print{button{display:none!important;}}
</style></head><body>
<div><strong>${unitName}</strong> | ${inv.ozu_number} / ${inv.ozu_date} | Perioada: ${inv.period_start} .. ${inv.period_end}</div>
<h1>LISTE SEPARATE DE INVENTARIERE ȘI PROCES-VERBAL (FI.-12)</h1>
<p><strong>Sesiune:</strong> ${inv.title} | <strong>Gestiune:</strong> ${inv.warehouse_name || 'Întreaga unitate'} | <strong>Comisie:</strong> ${inv.members.map((m) => `${m.full_name} (${MEMBER_ROLE_LABELS[m.member_role] || m.member_role})`).join(', ')}</p>
${renderTable('1. Bunuri aflate în magazie / depozit', lists.depot_goods, [
  ['barcode', 'Cod bare'],
  ['name', 'Denumire bun'],
  ['nato_class', 'Clasă'],
  ['warehouse_code', 'Gestiune'],
  ['quantity', 'Scriptic'],
  ['unit', 'U.M.'],
])}
${renderTable('2. Bunuri în folosință individuală (personal prezent, art. 31)', lists.personal_use, [
  ['person_name', 'Deținător'],
  ['product_name', 'Bun material'],
  ['inventory_number', 'Nr. inventar'],
  ['quantity', 'Cantitate'],
  ['condition_status', 'Stare'],
])}
${renderTable('3. Personal plecat în misiuni > 60 zile / detașat (art. 32)', lists.mission_personnel, [
  ['person_name', 'Militar'],
  ['mission_details', 'Detalii misiune'],
  ['product_name', 'Bun material'],
  ['inventory_number', 'Nr. inventar'],
  ['document_no', 'Document'],
])}
${renderTable('4. Bunuri depreciate / propuse declasare sau casare (art. 40)', lists.degraded_goods, [
  ['barcode', 'Cod bare'],
  ['name', 'Denumire bun'],
  ['quality_status', 'Stare'],
  ['quantity', 'Cantitate'],
])}
${renderTable('5. Evidență pe serii individuale (bucată cu bucată, art. 59)', lists.serialized_units, [
  ['serial_number', 'Serie S/N'],
  ['inventory_number', 'Nr. inv.'],
  ['product_name', 'Produs'],
  ['quality_status', 'Stare'],
  ['person_name', 'Deținător'],
])}
${renderTable('6. Operațiuni efectuate în timpul inventarierii (art. 23 alin. 2)', lists.during_inventory_movements, [
  ['created_at', 'Data'],
  ['movement_type', 'Tip'],
  ['document_no', 'Document'],
  ['product_name', 'Produs'],
  ['quantity', 'Cantitate'],
])}
<div class="signs"><div><strong>Președinte comisie</strong><br/><br/>.....................</div><div><strong>Membri comisie</strong><br/><br/>.....................</div><div><strong>Gestionar</strong><br/><br/>.....................</div></div>
<div style="margin-top:22px;text-align:center;"><button onclick="window.print()" style="padding:8px 18px;cursor:pointer;">Tipărește listele Fi.-12</button></div>
</body></html>`);
    win.document.close();
  };

  const printHandoverPV = (h: WarehouseHandover) => {
    const unitName = settings.institution_name || 'Unitatea Militară';
    const win = window.open('', '_blank', 'width=860,height=720');
    if (!win) return;
    win.document.write(`<!doctype html><html lang="ro"><head><meta charset="utf-8"/><title>PV Predare-Primire ${h.warehouse_code}</title>
<style>
body{font-family:"Times New Roman",serif;padding:34px;color:#111;font-size:13px;line-height:1.5;}
h1{font-size:16px;text-align:center;margin:12px 0;}
.signs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:46px;text-align:center;}
@media print{button{display:none!important;}}
</style></head><body>
<div style="display:flex;justify-content:space-between;"><div><strong>${unitName}</strong><br/>Conform Ordinului MApN nr. M.25/2012</div><div style="text-align:right;"><strong>APROB</strong><br/>Comandantul unității<br/>${settings.institution_director || '.......................'}</div></div>
<h1>PROCES-VERBAL DE ${h.handover_type === 'suplinire_temporara' ? 'SUPLINIRE TEMPORARĂ A GESTIUNII' : 'PREDARE-PRIMIRE A GESTIUNII'}</h1>
<p>Încheiat în baza <strong>${h.ozu_number}</strong> din ${h.ozu_date}${h.order_ref ? ` (${h.order_ref})` : ''}, pentru gestiunea <strong>${h.warehouse_code} ${h.warehouse_name}</strong>.</p>
<p><strong>Gestionar predător:</strong> ${h.from_manager_name}<br/>
<strong>Gestionar primitor / suplinitor:</strong> ${h.to_manager_name}${h.delegate_name ? `<br/><strong>Delegat / reprezentant comisie:</strong> ${h.delegate_name}` : ''}<br/>
<strong>Perioadă derulare:</strong> ${h.start_date} (termen legal: ${h.deadline_date})<br/>
<strong>Sesiune inventariere asociată:</strong> ${h.inventory_ozu || 'Nespecificată'}<br/>
<strong>Sigilii aplicate pe durata inventarierii:</strong> ${h.seals_applied ? 'Da' : 'Nu'}</p>
<p><strong>Constatări și eventuale diferențe:</strong> ${h.discrepancies_notes || 'Fără diferențe constatate la predare-primire.'}</p>
<div class="signs"><div><strong>Am predat</strong><br/><br/>${h.from_manager_name}</div><div><strong>Am primit</strong><br/><br/>${h.to_manager_name}</div><div><strong>Comisie predare-primire</strong><br/><br/>.....................</div></div>
<div style="margin-top:24px;text-align:center;"><button onclick="window.print()" style="padding:8px 18px;cursor:pointer;">Tipărește PV</button></div>
</body></html>`);
    win.document.close();
  };

  // Handlers
  const handleExport3112 = async (regime: 'serviciu' | 'stoc') => {
    try {
      await downloadFile(
        `/api/compliance/export/situatie-31-12?regime=${regime}&year=${exportYear}`,
        `situatie_informativa_31_12_${exportYear}_${regime}.xlsx`
      );
      showToast('ok', `Situația informativă 31.12.${exportYear} (${regime}) a fost descărcată în format Excel.`);
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la exportul Excel.');
    }
  };

  const handleCreateSerial = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/compliance/serials', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(serForm.product_id),
          serial_number: serForm.serial_number,
          inventory_number: serForm.inventory_number,
          unit_barcode: serForm.unit_barcode,
          auto_barcode: serForm.auto_barcode,
          warehouse_id: serForm.warehouse_id ? Number(serForm.warehouse_id) : null,
          person_id: serForm.person_id ? Number(serForm.person_id) : null,
          quality_status: serForm.quality_status,
          regime: serForm.regime,
          put_in_use_date: serForm.put_in_use_date,
          metrology_due_date: serForm.metrology_due_date,
          notes: serForm.notes,
        }),
      });
      setSerialModalOpen(false);
      setSerForm({
        product_id: '',
        serial_number: '',
        inventory_number: '',
        unit_barcode: '',
        auto_barcode: true,
        warehouse_id: '',
        person_id: '',
        quality_status: 'nou',
        regime: 'serviciu',
        put_in_use_date: '',
        metrology_due_date: '',
        notes: '',
      });
      showToast('ok', 'Exemplarul pe serie individuală a fost înregistrat.');
      await loadAll();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la salvarea seriei.');
    }
  };

  const handleUpdateSerialStatus = async (s: ProductSerialUnit, status: string) => {
    try {
      await apiFetch(`/api/compliance/serials/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ quality_status: status }),
      });
      showToast('ok', `Starea seriei ${s.serial_number} a fost actualizată.`);
      await loadAll();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la actualizare.');
    }
  };

  const handleDeleteSerial = async (id: number) => {
    if (!window.confirm('Ștergeți acest exemplar serializat?')) return;
    try {
      await apiFetch(`/api/compliance/serials/${id}`, { method: 'DELETE' });
      showToast('ok', 'Exemplarul a fost șters.');
      await loadAll();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la ștergere.');
    }
  };

  const handleCreateInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    const members: Array<{ full_name: string; rank_title: string; member_role: string }> = [];
    if (invForm.president_name.trim()) {
      members.push({ full_name: invForm.president_name.trim(), rank_title: 'Președinte comisie', member_role: 'presedinte' });
    }
    if (invForm.member1_name.trim()) {
      members.push({ full_name: invForm.member1_name.trim(), rank_title: 'Membru comisie', member_role: 'membru' });
    }
    if (invForm.specialist_name.trim()) {
      members.push({ full_name: invForm.specialist_name.trim(), rank_title: 'Specialist tehnic', member_role: 'specialist_tehnic' });
    }
    try {
      await apiFetch('/api/compliance/inventories', {
        method: 'POST',
        body: JSON.stringify({
          ozu_number: invForm.ozu_number,
          ozu_date: invForm.ozu_date,
          title: invForm.title,
          inventory_type: invForm.inventory_type,
          warehouse_id: invForm.warehouse_id ? Number(invForm.warehouse_id) : null,
          period_start: invForm.period_start,
          period_end: invForm.period_end,
          freeze_movements: invForm.freeze_movements,
          members,
        }),
      });
      setInvModalOpen(false);
      setInvForm((prev) => ({ ...prev, ozu_number: '', title: '', president_name: '', member1_name: '', specialist_name: '' }));
      showToast('ok', 'Sesiunea de inventariere Fi.-12 a fost creată.');
      await loadAll();
      onRefreshCore();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la crearea sesiunii.');
    }
  };

  const openDeclarationModal = (inv: OfficialInventory) => {
    const d = inv.manager_declaration || {};
    setDeclForm({
      manager_name: d.manager_name || inv.warehouse_manager || '',
      other_storage_places: d.other_storage_places || 'Nu dețin valori materiale în alte locuri de depozitare.',
      third_party_goods: d.third_party_goods || 'Nu dețin bunuri aparținând terților.',
      known_discrepancies: d.known_discrepancies || 'Nu am cunoștință de plusuri sau lipsuri în gestiune.',
      undocumented_ops: d.undocumented_ops || 'Nu am primit și nu am eliberat bunuri fără documente legale.',
      unreceived_or_undispatched: d.unreceived_or_undispatched || 'Nu există bunuri nerecepționate sau neexpediate.',
      cash_or_valuables: d.cash_or_valuables || 'Nu dețin numerar sau valori din valorificări.',
      unregistered_docs: d.unregistered_docs || 'Toate documentele justificative au fost înregistrate la zi.',
      last_in_doc: d.last_in_doc || inv.last_in_doc?.document_no || '',
      last_out_doc: d.last_out_doc || inv.last_out_doc?.document_no || '',
      signed_date: d.signed_date || todayStr,
    });
    setDeclInventory(inv);
  };

  const handleSaveDeclaration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declInventory) return;
    try {
      await apiFetch(`/api/compliance/inventories/${declInventory.id}/declaration`, {
        method: 'POST',
        body: JSON.stringify(declForm),
      });
      setDeclInventory(null);
      showToast('ok', 'Declarația prealabilă a gestionarului a fost înregistrată (Fi.-12 Anexa 3).');
      await loadAll();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la salvarea declarației.');
    }
  };

  const handleInventoryStatus = async (inv: OfficialInventory, nextStatus: string, freeze?: boolean) => {
    try {
      await apiFetch(`/api/compliance/inventories/${inv.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({
          status: nextStatus,
          freeze_movements: freeze !== undefined ? freeze : inv.freeze_movements,
          approved_by_name: nextStatus === 'aprobata' ? settings.institution_director || 'Comandant unitate' : undefined,
        }),
      });
      showToast('ok', 'Statusul inventarierii a fost actualizat.');
      await loadAll();
      onRefreshCore();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la actualizarea statusului.');
    }
  };

  const openSeparateLists = async (inv: OfficialInventory) => {
    try {
      const res = await apiFetch<{
        inventory: OfficialInventory;
        lists: Record<string, Array<Record<string, unknown>>>;
      }>(`/api/compliance/inventories/${inv.id}/separate-lists`);
      setListsModal({ inventory: res.inventory, lists: res.lists });
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la generarea listelor separate.');
    }
  };

  const printInventoryDossier = async (inv: OfficialInventory) => {
    try {
      const dossier = await apiFetch<{
        generated_at: string;
        templates: Record<string, string>;
        inventory: OfficialInventory & {
          members: Array<{ full_name: string; rank_title: string; member_role: string }>;
          manager_declaration: Record<string, string>;
        };
        card_bars: Array<{
          created_at: string;
          product_name: string;
          product_barcode: string;
          barred_qty: number;
          ozu_number: string;
          barred_by_name: string;
        }>;
        during_inventory_movements: Array<{
          created_at: string;
          movement_type: string;
          document_no: string;
          product_name: string;
          quantity: number;
        }>;
        stock_snapshot: Array<{
          barcode: string;
          name: string;
          unit: string;
          nato_class: string;
          quantity: number;
          unit_price: number;
        }>;
        damages: Array<{
          case_no: string;
          discrepancy_type: string;
          product_name: string;
          accounting_value: number;
          replacement_value: number;
          status: string;
        }>;
        totals: { total_positions: number; total_units: number; total_value: number };
      }>(`/api/compliance/inventories/${inv.id}/dossier`);

      const t = dossier.templates || {};
      const d = dossier.inventory.manager_declaration || {};
      const win = window.open('', '_blank', 'width=980,height=800');
      if (!win) return;
      win.document.write(`<!doctype html><html lang="ro"><head><meta charset="utf-8"/><title>Dosar complet inventariere ${dossier.inventory.ozu_number}</title>
<style>
body{font-family:"Times New Roman",serif;padding:28px;color:#111;font-size:12px;line-height:1.4;}
h1{font-size:17px;text-align:center;margin:10px 0 4px;}
h2{font-size:13px;border-bottom:1px solid #222;padding-bottom:3px;margin-top:18px;}
.meta{display:flex;justify-content:space-between;margin-bottom:12px;}
table{width:100%;border-collapse:collapse;margin-top:8px;}
th,td{border:1px solid #222;padding:5px 7px;text-align:left;}
th{background:#f0f3f8;text-align:center;}
.num{text-align:right;}
.signs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:36px;text-align:center;}
@media print{button{display:none!important;}}
</style></head><body>
<div class="meta"><div><strong>${t.echelon || 'MINISTERUL APĂRĂRII NAȚIONALE'}</strong><br/>${t.institution_name || settings.institution_name || 'Unitatea Militară'}</div><div style="text-align:right;">DOSAR INVENTARIERE Fi.-12<br/>Generat: ${dossier.generated_at.slice(0, 10)}</div></div>
<h1>DOSAR COMPLET DE INVENTARIERE A PATRIMONIULUI</h1>
<p style="text-align:center;"><strong>${dossier.inventory.title}</strong><br/>${dossier.inventory.ozu_number} / ${dossier.inventory.ozu_date} · Perioadă: ${dossier.inventory.period_start} .. ${dossier.inventory.period_end} · Status: <strong>${dossier.inventory.status}</strong></p>

<h2>1. Comisia de inventariere (Fi.-12 art. 13)</h2>
<ul>${dossier.inventory.members.map((m) => `<li><strong>${m.full_name}</strong> (${m.rank_title || m.member_role})</li>`).join('') || '<li>Niciun membru înregistrat</li>'}</ul>

<h2>2. Declarația prealabilă a gestionarului (Fi.-12 Anexa 3)</h2>
<p><strong>Gestionar:</strong> ${d.manager_name || dossier.inventory.warehouse_manager || 'N/A'} · <strong>Data:</strong> ${d.signed_date || 'Nesemnată'} · <strong>Ultime documente:</strong> Intrare ${d.last_in_doc || 'N/A'} / Ieșire ${d.last_out_doc || 'N/A'}</p>

<h2>3. Barări oficiale Fișe de magazie (Fi.-12 art. 20)</h2>
${dossier.card_bars.length === 0 ? '<p>Nu au fost înregistrate barări individuale pentru această sesiune.</p>' : `<table><thead><tr><th>Data</th><th>Material</th><th>Sold barat</th><th>OZU</th><th>Membru comisie</th></tr></thead><tbody>${dossier.card_bars.map((b) => `<tr><td>${(b.created_at || '').slice(0, 10)}</td><td>${b.product_name} (${b.product_barcode})</td><td class="num">${b.barred_qty}</td><td>${b.ozu_number || 'OZU'}</td><td>${b.barred_by_name || 'Comisie'}</td></tr>`).join('')}</tbody></table>`}

<h2>4. Mișcări aprobate în timpul inventarierii (Fi.-12 art. 23)</h2>
${dossier.during_inventory_movements.length === 0 ? '<p>Nu s-au efectuat mișcări de bunuri pe durata inventarierii.</p>' : `<table><thead><tr><th>Data</th><th>Tip</th><th>Document</th><th>Material</th><th>Cantitate</th></tr></thead><tbody>${dossier.during_inventory_movements.map((m) => `<tr><td>${m.created_at.slice(0, 10)}</td><td>${m.movement_type}</td><td>${m.document_no}</td><td>${m.product_name}</td><td class="num">${m.quantity}</td></tr>`).join('')}</tbody></table>`}

<h2>5. Situația stocurilor scriptice (${dossier.totals.total_positions} poziții · Valoare totală: ${dossier.totals.total_value.toFixed(2)} RON)</h2>
<table><thead><tr><th>Cod bare</th><th>Denumire bun</th><th>Clasă NATO</th><th>U.M.</th><th>Cantitate</th><th>Preț unitar</th><th>Valoare (RON)</th></tr></thead><tbody>${dossier.stock_snapshot.map((s) => `<tr><td>${s.barcode}</td><td>${s.name}</td><td>${s.nato_class}</td><td style="text-align:center;">${s.unit}</td><td class="num">${s.quantity}</td><td class="num">${Number(s.unit_price || 0).toFixed(2)}</td><td class="num">${(Number(s.quantity) * Number(s.unit_price || 0)).toFixed(2)}</td></tr>`).join('')}</tbody></table>

<h2>6. Diferențe și dosare de răspundere materială (M.64/2024)</h2>
${dossier.damages.length === 0 ? '<p>Nu au fost constatate diferențe sau pagube în această sesiune.</p>' : `<table><thead><tr><th>Dosar</th><th>Tip</th><th>Bun material</th><th>Val. contabilă</th><th>Val. înlocuire</th><th>Status</th></tr></thead><tbody>${dossier.damages.map((dm) => `<tr><td>${dm.case_no}</td><td>${dm.discrepancy_type}</td><td>${dm.product_name || 'N/A'}</td><td class="num">${Number(dm.accounting_value).toFixed(2)}</td><td class="num">${Number(dm.replacement_value).toFixed(2)}</td><td>${dm.status}</td></tr>`).join('')}</tbody></table>`}

<div class="signs"><div><strong>APROB,<br/>${t.commander_title || 'COMANDANTUL UNITĂȚII'}</strong><br/><br/>${t.commander_name || '...........................'}</div><div><strong>Președinte comisie</strong><br/><br/>${dossier.inventory.members[0]?.full_name || '...........................'}</div><div><strong>Vizat contabilitate</strong><br/><br/>${t.chief_accountant || '...........................'}</div></div>
<p style="margin-top:24px;font-size:10px;text-align:center;color:#555;">${t.footer_note || ''}</p>
<div style="margin-top:16px;text-align:center;"><button onclick="window.print()" style="padding:8px 18px;font-size:13px;cursor:pointer;">Tipărește Dosarul Complet Fi.-12</button></div>
</body></html>`);
      win.document.close();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la generarea dosarului complet Fi.-12.');
    }
  };

  const handleCreateHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/compliance/handovers', {
        method: 'POST',
        body: JSON.stringify({
          warehouse_id: Number(handForm.warehouse_id),
          ozu_number: handForm.ozu_number,
          ozu_date: handForm.ozu_date,
          order_ref: handForm.order_ref,
          handover_type: handForm.handover_type,
          from_manager_name: handForm.from_manager_name,
          to_manager_name: handForm.to_manager_name,
          delegate_name: handForm.delegate_name,
          start_date: handForm.start_date,
          inventory_id: handForm.inventory_id ? Number(handForm.inventory_id) : null,
          seals_applied: handForm.seals_applied,
          discrepancies_notes: handForm.discrepancies_notes,
        }),
      });
      setHandoverModalOpen(false);
      showToast('ok', 'Fișa de predare-primire gestiune a fost înregistrată (M.25/2012).');
      await loadAll();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la salvare.');
    }
  };

  const handleHandoverStatus = async (h: WarehouseHandover, status: string) => {
    try {
      await apiFetch(`/api/compliance/handovers/${h.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({
          status,
          approved_by_name: status === 'aprobat' ? settings.institution_director || 'Comandant unitate' : undefined,
        }),
      });
      showToast('ok', `Statusul predării-primirii a fost actualizat la "${status}".`);
      await loadAll();
      onRefreshCore();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la actualizare.');
    }
  };

  const handleCreateGuarantee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/compliance/guarantees', {
        method: 'POST',
        body: JSON.stringify({
          full_name: guarForm.full_name,
          role_category: guarForm.role_category,
          function_title: guarForm.function_title,
          warehouse_id: guarForm.warehouse_id ? Number(guarForm.warehouse_id) : null,
          contract_no: guarForm.contract_no,
          contract_date: guarForm.contract_date,
          base_salary_net: Number(guarForm.base_salary_net) || 0,
          guarantee_multiplier: Number(guarForm.guarantee_multiplier) || 1,
          retained_amount: Number(guarForm.retained_amount) || 0,
          bank_name: guarForm.bank_name,
          status: guarForm.status,
          notes: guarForm.notes,
        }),
      });
      setGuaranteeModalOpen(false);
      showToast('ok', 'Garanția gestionarului a fost înregistrată în registru.');
      await loadAll();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la salvare.');
    }
  };

  const handleCreateDisposal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/compliance/disposals', {
        method: 'POST',
        body: JSON.stringify({
          proposal_no: dispForm.proposal_no,
          proposal_type: dispForm.proposal_type,
          product_id: Number(dispForm.product_id),
          serial_unit_id: dispForm.serial_unit_id ? Number(dispForm.serial_unit_id) : null,
          warehouse_id: dispForm.warehouse_id ? Number(dispForm.warehouse_id) : null,
          quantity: Number(dispForm.quantity) || 1,
          reason: dispForm.reason,
          inventory_id: dispForm.inventory_id ? Number(dispForm.inventory_id) : null,
          inventory_approved_date: dispForm.inventory_approved_date,
          approval_level: dispForm.approval_level,
          legal_opinion_no: dispForm.legal_opinion_no,
          cfp_visa_no: dispForm.cfp_visa_no,
        }),
      });
      setDisposalModalOpen(false);
      showToast('ok', 'Propunerea de scoatere din funcțiune / declasare a fost înregistrată.');
      await loadAll();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la salvare.');
    }
  };

  const handleDisposalStatus = async (d: DisposalProposal, nextStatus: string) => {
    let legal = d.legal_opinion_no;
    let cfp = d.cfp_visa_no;
    let recovered = d.recovered_materials;
    if (nextStatus === 'avizat_cfp_juridic' || (nextStatus === 'aprobat' && d.approval_level === 'ordonator_principal' && (!legal || !cfp))) {
      const l = window.prompt('Nr. aviz juridic (Ordin M.207/2021):', legal || 'AV-JUR-2026');
      if (l === null) return;
      const c = window.prompt('Nr. viză CFP:', cfp || 'CFP-2026');
      if (c === null) return;
      legal = l;
      cfp = c;
    }
    if (nextStatus === 'casat') {
      const rec = window.prompt('Materiale / piese recuperate în urma casării (opțional):', recovered || 'Fier vechi / piese de schimb');
      if (rec === null) return;
      recovered = rec;
    }
    try {
      await apiFetch(`/api/compliance/disposals/${d.id}/status`, {
        method: 'PUT',
        body: JSON.stringify({
          status: nextStatus,
          legal_opinion_no: legal,
          cfp_visa_no: cfp,
          recovered_materials: recovered,
        }),
      });
      showToast('ok', nextStatus === 'casat' ? 'Casarea a fost executată și stocul a fost scăzut automat.' : 'Statusul propunerii a fost actualizat.');
      await loadAll();
      onRefreshCore();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la actualizarea propunerii.');
    }
  };

  const handleCreateDamage = async (e: React.FormEvent) => {
    e.preventDefault();
    const marketOffers = [
      { supplier: dmgForm.offer1_supplier.trim(), price: Number(dmgForm.offer1_price) || 0 },
      { supplier: dmgForm.offer2_supplier.trim(), price: Number(dmgForm.offer2_price) || 0 },
      { supplier: dmgForm.offer3_supplier.trim(), price: Number(dmgForm.offer3_price) || 0 },
    ].filter((o) => o.supplier && o.price > 0);
    try {
      await apiFetch('/api/compliance/damages', {
        method: 'POST',
        body: JSON.stringify({
          case_no: dmgForm.case_no,
          inventory_id: dmgForm.inventory_id ? Number(dmgForm.inventory_id) : null,
          warehouse_id: dmgForm.warehouse_id ? Number(dmgForm.warehouse_id) : null,
          product_id: dmgForm.product_id ? Number(dmgForm.product_id) : null,
          discrepancy_type: dmgForm.discrepancy_type,
          quantity: Number(dmgForm.quantity) || 1,
          accounting_value: Number(dmgForm.accounting_value) || 0,
          replacement_value: Number(dmgForm.replacement_value) || 0,
          market_offers: marketOffers,
          responsible_name: dmgForm.responsible_name,
          manager_explanation: dmgForm.manager_explanation,
          commission_notes: dmgForm.commission_notes,
          payment_commitment_no: dmgForm.payment_commitment_no,
        }),
      });
      setDamageModalOpen(false);
      showToast('ok', 'Dosarul de răspundere materială a fost înregistrat (M.64/2024).');
      await loadAll();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la salvarea dosarului.');
    }
  };

  const handleDamageStatus = async (dc: DamageCase, status: string) => {
    try {
      await apiFetch(`/api/compliance/damages/${dc.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      showToast('ok', 'Statusul dosarului a fost actualizat.');
      await loadAll();
    } catch (err: unknown) {
      showToast('err', err instanceof Error ? err.message : 'Eroare la actualizare.');
    }
  };

  const filteredSerials = serials.filter((s) => {
    if (!serialSearch.trim()) return true;
    const q = serialSearch.toLowerCase();
    return (
      s.serial_number.toLowerCase().includes(q) ||
      (s.inventory_number || '').toLowerCase().includes(q) ||
      (s.unit_barcode || '').toLowerCase().includes(q) ||
      (s.product_name || '').toLowerCase().includes(q) ||
      (s.person_name || '').toLowerCase().includes(q)
    );
  });

  const tabs: Array<{ id: TabKey; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'alerts', label: 'Calendar & export 31.12', icon: <CalendarClock className="w-4 h-4" /> },
    { id: 'amortization', label: 'Amortizare & casare (HG 2139)', icon: <Calculator className="w-4 h-4" /> },
    { id: 'serials', label: 'Serii individuale', icon: <Barcode className="w-4 h-4" />, count: serials.length },
    { id: 'inventories', label: 'Inventariere Fi.-12', icon: <ClipboardList className="w-4 h-4" />, count: inventories.length },
    { id: 'handovers', label: 'Predare-primire & garanții', icon: <ArrowLeftRight className="w-4 h-4" />, count: handovers.length },
    { id: 'disposals', label: 'Declasare & casare', icon: <Trash2 className="w-4 h-4" />, count: disposals.length },
    { id: 'damages', label: 'Diferențe & răspundere', icon: <ShieldAlert className="w-4 h-4" />, count: damages.length },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <Scale className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            Conformitate MApN
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ordin M.256/2024, Norme Fi.-12 (M.Of. 769/2025), Ordin M.25/2012, M.92/2013, M.207/2021, M.87/2009 și M.64/2024.
          </p>
        </div>

        {/* Export direct Situație informativă 31.12 Excel Times New Roman */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            min={2020}
            max={2035}
            value={exportYear}
            onChange={(e) => setExportYear(Number(e.target.value) || new Date().getFullYear())}
            className="input-field w-20 py-1.5 text-xs font-mono text-center"
            title="An raportare 31.12"
          />
          <button type="button" onClick={() => handleExport3112('serviciu')} className="btn-pastel-mint text-xs py-1.5">
            <FileSpreadsheet className="w-3.5 h-3.5" /> Situație 31.12 (Serviciu)
          </button>
          <button type="button" onClick={() => handleExport3112('stoc')} className="btn-pastel-sky text-xs py-1.5">
            <FileSpreadsheet className="w-3.5 h-3.5" /> Situație 31.12 (Stoc)
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`rounded-xl px-4 py-3 text-xs border flex items-center justify-between gap-3 ${
            toast.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="p-1 rounded hover:bg-black/5">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="card p-2 flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition ${
              activeTab === t.id
                ? 'bg-sky-100 text-sky-900 dark:bg-sky-900/50 dark:text-sky-100'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-night-surface'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
            {t.count !== undefined && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-white/80 dark:bg-night-bg/80 font-mono">
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading && !alerts ? (
        <div className="card p-8 text-center text-xs text-slate-400">Se încarcă modulele de conformitate MApN...</div>
      ) : null}

      {/* ===================== TAB: AMORTIZARE & CASARE (HG 2139/2004) ===================== */}
      {activeTab === 'amortization' && (
        <AmortizationCasareSection
          warehouses={warehouses}
          onProposalsCreated={() => {
            loadAll();
            onRefreshCore();
          }}
        />
      )}

      {/* ===================== TAB 1: CALENDAR & ALERTE ===================== */}
      {activeTab === 'alerts' && alerts && (
        <div className="space-y-5">
          {/* Summary KPI cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="card p-3.5">
              <div className="text-[11px] text-slate-400">Serii individuale</div>
              <div className="text-xl font-semibold font-mono mt-0.5">{alerts.summary.total_serials}</div>
            </div>
            <div className="card p-3.5">
              <div className="text-[11px] text-slate-400">Inventarieri deschise</div>
              <div className="text-xl font-semibold font-mono mt-0.5">{alerts.summary.open_inventories}</div>
            </div>
            <div className="card p-3.5">
              <div className="text-[11px] text-slate-400">Predări-primiri active</div>
              <div className="text-xl font-semibold font-mono mt-0.5">{alerts.summary.active_handovers}</div>
            </div>
            <div className="card p-3.5">
              <div className="text-[11px] text-slate-400">Declasări / casări</div>
              <div className="text-xl font-semibold font-mono mt-0.5">{alerts.summary.pending_disposals}</div>
            </div>
            <div className="card p-3.5">
              <div className="text-[11px] text-slate-400">Metrologie & expirări</div>
              <div className="text-xl font-semibold font-mono mt-0.5 text-amber-600 dark:text-amber-400">
                {alerts.summary.metrology_count + alerts.summary.expiring_count}
              </div>
            </div>
            <div className="card p-3.5">
              <div className="text-[11px] text-slate-400">Dosare diferențe</div>
              <div className="text-xl font-semibold font-mono mt-0.5 text-rose-600 dark:text-rose-400">
                {alerts.summary.open_damages}
              </div>
            </div>
          </div>

          {/* Calendar automat inventarieri */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200/70 dark:border-night-border flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Calendar automat inventarieri pe gestiuni (Fi.-12 Anexele 1 și 2)</h3>
                <p className="text-[11px] text-slate-400">
                  Comisiile de inventariere se numesc prin OZU cu minimum 15 zile înainte de termen.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 border-b border-slate-200/70 dark:border-night-border">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Gestiune</th>
                    <th className="py-2.5 px-4 font-medium">Regim</th>
                    <th className="py-2.5 px-4 font-medium">Periodicitate</th>
                    <th className="py-2.5 px-4 font-medium">Termen OZU (-15z)</th>
                    <th className="py-2.5 px-4 font-medium">Scadență inventariere</th>
                    <th className="py-2.5 px-4 font-medium">Stare</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                  {alerts.calendar.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-night-surface/50">
                      <td className="py-2.5 px-4">
                        <div className="font-medium">
                          <span className="font-mono text-slate-400 mr-1.5">{c.code}</span>
                          {c.name}
                        </div>
                        <div className="text-[11px] text-slate-400">{c.manager_name || 'Fără gestionar desemnat'}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className={c.regime === 'stoc' ? 'badge-lavender' : 'badge-sky'}>
                          {c.regime === 'stoc' ? 'La stoc' : 'La serviciu'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{c.period_label}</td>
                      <td className="py-2.5 px-4 font-mono">{c.ozu_recommended_by}</td>
                      <td className="py-2.5 px-4 font-mono font-medium">{c.next_due_date}</td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {c.inventory_frozen && (
                            <span className="badge-peach">
                              <Lock className="w-3 h-3" /> Înghețată
                            </span>
                          )}
                          {c.status === 'overdue' ? (
                            <span className="badge-rose">Depășit ({c.days_left}z)</span>
                          ) : c.status === 'ozu_required' ? (
                            <span className="badge-peach">Necesită OZU ({c.days_left}z)</span>
                          ) : c.status === 'upcoming' ? (
                            <span className="badge-sky">Urmează ({c.days_left}z)</span>
                          ) : (
                            <span className="badge-mint">În termen ({c.days_left}z)</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Grid alerte metrologie, expirări, durate M.87/2009, fără mișcare */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-500" /> Scadențe metrologie (&lt; 45 zile)
                </h4>
                <span className="badge-peach">{alerts.metrology_alerts.length}</span>
              </div>
              {alerts.metrology_alerts.length === 0 ? (
                <p className="text-xs text-slate-400">Toate verificările metrologice sunt în termen.</p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {alerts.metrology_alerts.map((m, i) => (
                    <div key={`${m.source}-${m.id}-${i}`} className="p-2.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/50 flex justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{m.name}</div>
                        <div className="font-mono text-[10px] text-slate-400">{m.code}</div>
                      </div>
                      <span className="font-mono font-semibold text-amber-700 dark:text-amber-300 shrink-0">
                        {m.metrology_due_date}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-500" /> Termene de valabilitate (&lt; 60 zile, M.25/2012 art. 41)
                </h4>
                <span className="badge-rose">{alerts.expiring_products.length}</span>
              </div>
              {alerts.expiring_products.length === 0 ? (
                <p className="text-xs text-slate-400">Niciun bun nu expiră în următoarele 60 de zile.</p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {alerts.expiring_products.map((p) => (
                    <div key={p.id} className="p-2.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/25 border border-rose-200/70 dark:border-rose-900/50 flex justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{p.name}</div>
                        <div className="text-[10px] text-slate-400">{p.barcode} · Stoc: {p.total_qty}</div>
                      </div>
                      <span className="font-mono font-semibold text-rose-700 dark:text-rose-300 shrink-0">
                        {p.expiry_date}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================== TAB 2: SERII INDIVIDUALE ===================== */}
      {activeTab === 'serials' && (
        <div className="space-y-4">
          <div className="card p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={serialSearch}
                onChange={(e) => setSerialSearch(e.target.value)}
                placeholder="Caută după serie S/N, nr. inventar, cod bare individual, produs sau deținător..."
                className="input-field pl-9 py-1.5 text-xs"
              />
            </div>
            {canManageStock && (
              <button type="button" onClick={() => setSerialModalOpen(true)} className="btn-primary text-xs py-2">
                <Plus className="w-3.5 h-3.5" /> Adaugă exemplar pe serie
              </button>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 border-b border-slate-200/70 dark:border-night-border">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Serie (S/N) / Nr. inventar</th>
                    <th className="py-2.5 px-4 font-medium">Cod bare exemplar</th>
                    <th className="py-2.5 px-4 font-medium">Produs</th>
                    <th className="py-2.5 px-4 font-medium">Gestiune / Deținător</th>
                    <th className="py-2.5 px-4 font-medium">Stare tehnică</th>
                    <th className="py-2.5 px-4 font-medium">Metrologie</th>
                    {canManageStock && <th className="py-2.5 px-4 font-medium text-right">Acțiuni</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                  {filteredSerials.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Nu există exemplare serializate înregistrate.
                      </td>
                    </tr>
                  ) : (
                    filteredSerials.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/50 dark:hover:bg-night-surface/50">
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-semibold">{s.serial_number}</div>
                          {s.inventory_number && (
                            <div className="font-mono text-[10px] text-slate-400">Inv: {s.inventory_number}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-sky-700 dark:text-sky-300">
                          {s.unit_barcode || '/'}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium">{s.product_name}</div>
                          <div className="text-[10px] text-slate-400">
                            {NATO_CLASS_LABELS[s.nato_class || ''] || s.nato_class} · {s.regime === 'stoc' ? 'la stoc' : 'la serviciu'}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div>{s.warehouse_code ? `${s.warehouse_code} ${s.warehouse_name}` : '/'}</div>
                          {s.person_name && (
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                              Deținător: {s.person_name}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          {canManageStock ? (
                            <select
                              value={s.quality_status}
                              onChange={(e) => handleUpdateSerialStatus(s, e.target.value)}
                              className="input-field py-1 text-[11px] w-36"
                            >
                              {Object.entries(QUALITY_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="badge-slate">{QUALITY_LABELS[s.quality_status] || s.quality_status}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px]">{s.metrology_due_date || '/'}</td>
                        {canManageStock && (
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteSerial(s.id)}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                              title="Șterge serie"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================== TAB 3: INVENTARIERE OFICIALĂ FI.-12 ===================== */}
      {activeTab === 'inventories' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Comisii numite prin OZU cu validare automată a incompatibilităților (Fi.-12 art. 13), declarație gestionar (Anexa 3), liste separate și blocare mișcări.
            </p>
            {canManageStock && (
              <button type="button" onClick={() => setInvModalOpen(true)} className="btn-primary text-xs">
                <Plus className="w-3.5 h-3.5" /> Sesiune nouă prin OZU
              </button>
            )}
          </div>

          <div className="space-y-3">
            {inventories.length === 0 ? (
              <div className="card p-8 text-center text-xs text-slate-400">
                Nu există sesiuni oficiale de inventariere Fi.-12.
              </div>
            ) : (
              inventories.map((inv) => {
                const st = INV_STATUS_LABELS[inv.status] || { label: inv.status, cls: 'badge-slate' };
                const hasDecl = Boolean(inv.manager_declaration_at);
                return (
                  <div key={inv.id} className="card p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-lg bg-sky-100/80 dark:bg-sky-900/40 text-sky-800 dark:text-sky-200">
                            {inv.ozu_number} / {inv.ozu_date}
                          </span>
                          <span className={st.cls}>{st.label}</span>
                          {inv.freeze_movements && inv.status !== 'aprobata' && (
                            <span className="badge-peach">
                              <Lock className="w-3 h-3" /> Mișcări înghețate
                            </span>
                          )}
                          {hasDecl && (
                            <span className="badge-mint">
                              <CheckCircle2 className="w-3 h-3" /> Declarație Anexa 3
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-semibold">{inv.title}</h3>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Gestiune: <strong>{inv.warehouse_code ? `${inv.warehouse_code} ${inv.warehouse_name}` : 'Întreaga unitate'}</strong> | Perioadă: {inv.period_start} .. {inv.period_end}
                          {inv.accounting_deadline && (
                            <span className="ml-2 text-emerald-700 dark:text-emerald-300">
                              | Termen contabilitate (3z lucrătoare): {inv.accounting_deadline}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button type="button" onClick={() => openDeclarationModal(inv)} className="btn-soft text-xs py-1.5">
                          <FileText className="w-3.5 h-3.5" /> Declarație gestionar
                        </button>
                        {hasDecl && (
                          <button type="button" onClick={() => printDeclaration(inv)} className="btn-soft text-xs py-1.5">
                            <Printer className="w-3.5 h-3.5" /> Print declarație
                          </button>
                        )}
                        <button type="button" onClick={() => openSeparateLists(inv)} className="btn-pastel-sky text-xs py-1.5">
                          <ClipboardList className="w-3.5 h-3.5" /> Liste separate Fi.-12
                        </button>
                        <button type="button" onClick={() => printInventoryDossier(inv)} className="btn-pastel-lavender text-xs py-1.5">
                          <Printer className="w-3.5 h-3.5" /> Dosar complet Fi.-12
                        </button>
                      </div>
                    </div>

                    {/* Comisie */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-night-border">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-slate-400">Comisie:</span>
                        {inv.members.length === 0 ? (
                          <span className="text-slate-400 italic">Fără membri introduși</span>
                        ) : (
                          inv.members.map((m) => (
                            <span key={m.id} className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-night-surface text-xs">
                              <strong>{m.full_name}</strong> ({MEMBER_ROLE_LABELS[m.member_role] || m.member_role})
                            </span>
                          ))
                        )}
                      </div>

                      {(canManageStock || canApproveCompliance) && inv.status !== 'aprobata' && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {canManageStock && (
                            <button
                            type="button"
                            onClick={() => handleInventoryStatus(inv, inv.status, !inv.freeze_movements)}
                            className="btn-soft text-xs py-1"
                          >
                            {inv.freeze_movements ? (
                              <>
                                <Unlock className="w-3.5 h-3.5" /> Dezgheață gestiunea
                              </>
                            ) : (
                              <>
                                <Lock className="w-3.5 h-3.5" /> Îngheață gestiunea
                              </>
                            )}
                          </button>
                          )}
                          {canManageStock && inv.status !== 'in_desfasurare' && inv.status !== 'finalizata' && (
                            <button
                              type="button"
                              onClick={() => handleInventoryStatus(inv, 'in_desfasurare', true)}
                              className="btn-pastel-peach text-xs py-1"
                            >
                              Pornește inventarierea
                            </button>
                          )}
                          {canManageStock && inv.status === 'in_desfasurare' && (
                            <button
                              type="button"
                              onClick={() => handleInventoryStatus(inv, 'finalizata', false)}
                              className="btn-pastel-lavender text-xs py-1"
                            >
                              Finalizează
                            </button>
                          )}
                          {canApproveCompliance && (
                          <button
                            type="button"
                            onClick={() => handleInventoryStatus(inv, 'aprobata', false)}
                            className="btn-pastel-mint text-xs py-1"
                          >
                            Aprobă (Comandant)
                          </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ===================== TAB 4: PREDARE-PRIMIRE & GARANȚII ===================== */}
      {activeTab === 'handovers' && (
        <div className="space-y-6">
          {/* Predare-primire gestiuni */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Predare-primire gestiuni și supliniri temporare (Ordin M.25/2012)</h3>
                <p className="text-[11px] text-slate-400">
                  Termen legal: maxim 30 zile calendaristice predare-primire și maxim 60 zile suplinire. Inventarierea este obligatorie la finalizare.
                </p>
              </div>
              {canManageStock && (
                <button type="button" onClick={() => setHandoverModalOpen(true)} className="btn-primary text-xs">
                  <Plus className="w-3.5 h-3.5" /> Predare-primire nouă
                </button>
              )}
            </div>

            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 border-b border-slate-200/70 dark:border-night-border">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Gestiune / OZU</th>
                      <th className="py-2.5 px-4 font-medium">Tip</th>
                      <th className="py-2.5 px-4 font-medium">Predător / Primitor</th>
                      <th className="py-2.5 px-4 font-medium">Termen legal</th>
                      <th className="py-2.5 px-4 font-medium">Inventariere</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Acțiuni</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                    {handovers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          Nu există operațiuni de predare-primire înregistrate.
                        </td>
                      </tr>
                    ) : (
                      handovers.map((h) => (
                        <tr key={h.id} className="hover:bg-slate-50/50 dark:hover:bg-night-surface/50">
                          <td className="py-2.5 px-4">
                            <div className="font-medium">{h.warehouse_code} · {h.warehouse_name}</div>
                            <div className="font-mono text-[10px] text-slate-400">{h.ozu_number} / {h.ozu_date}</div>
                          </td>
                          <td className="py-2.5 px-4">
                            <span className={h.handover_type === 'suplinire_temporara' ? 'badge-lavender' : 'badge-sky'}>
                              {h.handover_type === 'suplinire_temporara' ? 'Suplinire (60z)' : 'Predare-primire (30z)'}
                            </span>
                            {h.handover_type === 'suplinire_temporara' && h.days_elapsed !== undefined && h.status !== 'aprobat' && (
                              <div className="mt-1">
                                <span className={h.exceeded_60_days || h.days_elapsed >= 45 ? 'badge-rose text-[10px]' : 'badge-peach text-[10px]'}>
                                  {h.days_elapsed} / 60 zile scurse
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            <div>De la: <strong>{h.from_manager_name}</strong></div>
                            <div>Către: <strong>{h.to_manager_name}</strong></div>
                          </td>
                          <td className="py-2.5 px-4 font-mono">
                            <div>{h.deadline_date}</div>
                            {h.days_left !== undefined && h.status !== 'aprobat' && (
                              <span className={h.days_left < 0 ? 'text-rose-600 font-semibold' : 'text-slate-400 text-[10px]'}>
                                {h.days_left < 0 ? `Depășit cu ${Math.abs(h.days_left)}z` : `${h.days_left}z rămase`}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-xs">
                            {h.inventory_ozu ? (
                              <span className="badge-mint">{h.inventory_ozu}</span>
                            ) : (
                              <span className="badge-rose">Lipsă inventariere</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            <span className={h.status === 'aprobat' ? 'badge-mint' : h.status === 'semnat' ? 'badge-sky' : 'badge-peach'}>
                              {h.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1">
                            <button type="button" onClick={() => printHandoverPV(h)} className="btn-soft py-1 px-2 text-[11px]">
                              <Printer className="w-3 h-3" /> PV
                            </button>
                            {canManageStock && h.status === 'in_derulare' && (
                              <button type="button" onClick={() => handleHandoverStatus(h, 'semnat')} className="btn-pastel-sky py-1 px-2 text-[11px]">
                                Semnează
                              </button>
                            )}
                            {canApproveCompliance && h.status !== 'aprobat' && (
                              <button type="button" onClick={() => handleHandoverStatus(h, 'aprobat')} className="btn-pastel-mint py-1 px-2 text-[11px]">
                                Aprobă
                              </button>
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

          {/* Registrul garanțiilor gestionarilor */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Registrul garanțiilor gestionarilor (Ordin M.25/2012 Anexele 1 și 2)</h3>
                <p className="text-[11px] text-slate-400">
                  Evidența garanțiilor constituite (1 până la 3 solde nete lunare, rețineri 1/10 din soldă) în conturile de consemnare.
                </p>
              </div>
              {isAdmin && (
                <button type="button" onClick={() => setGuaranteeModalOpen(true)} className="btn-pastel-lavender text-xs">
                  <Plus className="w-3.5 h-3.5" /> Înregistrează garanție
                </button>
              )}
            </div>

            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 border-b border-slate-200/70 dark:border-night-border">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Gestionar / Funcție</th>
                      <th className="py-2.5 px-4 font-medium">Gestiune</th>
                      <th className="py-2.5 px-4 font-medium">Contract / Bancă</th>
                      <th className="py-2.5 px-4 font-medium text-right">Garanție necesară</th>
                      <th className="py-2.5 px-4 font-medium text-right">Reținut curent</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                    {guarantees.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400">
                          Nu există garanții înregistrate.
                        </td>
                      </tr>
                    ) : (
                      guarantees.map((g) => {
                        const pct = g.required_amount > 0 ? Math.min(100, Math.round((g.retained_amount / g.required_amount) * 100)) : 100;
                        return (
                          <tr key={g.id} className="hover:bg-slate-50/50 dark:hover:bg-night-surface/50">
                            <td className="py-2.5 px-4">
                              <div className="font-medium">{g.full_name}</div>
                              <div className="text-[10px] text-slate-400">
                                {g.function_title} ({g.role_category === 'anexa_1_gestionar' ? 'Anexa 1' : 'Anexa 2'})
                              </div>
                            </td>
                            <td className="py-2.5 px-4">{g.warehouse_code ? `${g.warehouse_code} ${g.warehouse_name}` : '/'}</td>
                            <td className="py-2.5 px-4">
                              <div className="font-mono">{g.contract_no || '/'}</div>
                              <div className="text-[10px] text-slate-400">{g.bank_name}</div>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono">
                              {g.required_amount.toFixed(2)} RON
                              <div className="text-[10px] text-slate-400">{g.guarantee_multiplier}x soldă</div>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono">
                              <div className="font-semibold">{g.retained_amount.toFixed(2)} RON</div>
                              <div className="text-[10px] text-slate-400">{pct}%</div>
                            </td>
                            <td className="py-2.5 px-4">
                              <span className={g.status === 'constituita' ? 'badge-mint' : g.status === 'in_constituire' ? 'badge-peach' : 'badge-slate'}>
                                {g.status === 'constituita' ? 'Constituită' : g.status === 'in_constituire' ? 'În constituire' : g.status}
                              </span>
                              {g.refund_deadline && (
                                <div className="text-[10px] text-amber-700 dark:text-amber-300 font-mono mt-0.5">
                                  Restituire (10z lucr.): {g.refund_deadline}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================== TAB 5: DECLASARE & CASARE ===================== */}
      {activeTab === 'disposals' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Flux conform M.92/2013 și M.207/2021: termen 15 zile lucrătoare propunere, aviz juridic + CFP obligatoriu la ordonator principal, termen 20 zile lucrătoare casare cu scădere automată din stoc.
            </p>
            {canManageStock && (
              <button type="button" onClick={() => setDisposalModalOpen(true)} className="btn-primary text-xs">
                <Plus className="w-3.5 h-3.5" /> Propunere nouă declasare / casare
              </button>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 border-b border-slate-200/70 dark:border-night-border">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Propunere / Tip</th>
                    <th className="py-2.5 px-4 font-medium">Bun material / Serie</th>
                    <th className="py-2.5 px-4 font-medium">Nivel aprobare & avize</th>
                    <th className="py-2.5 px-4 font-medium">Termene M.207/2021</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Acțiuni</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                  {disposals.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Nu există propuneri de scoatere din funcțiune, declasare sau casare.
                      </td>
                    </tr>
                  ) : (
                    disposals.map((d) => {
                      const st = DISPOSAL_STATUS_LABELS[d.status] || { label: d.status, cls: 'badge-slate' };
                      return (
                        <tr key={d.id} className="hover:bg-slate-50/50 dark:hover:bg-night-surface/50">
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-semibold">{d.proposal_no}</div>
                            <div className="text-[10px] text-slate-400">{d.proposal_type}</div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium">{d.product_name} ({d.quantity} {d.product_unit})</div>
                            <div className="text-[10px] text-slate-400">
                              {d.warehouse_code || ''} {d.serial_number ? `| S/N: ${d.serial_number}` : ''}
                            </div>
                            <div className="text-[11px] text-slate-500 max-w-xs truncate" title={d.reason}>
                              {d.reason}
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium">{d.approval_level}</div>
                            <div className="text-[10px] text-slate-400">
                              Juridic: {d.legal_opinion_no || 'Lipsă'} | CFP: {d.cfp_visa_no || 'Lipsă'}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[11px]">
                            {d.proposal_deadline && <div>Propunere (15z): {d.proposal_deadline}</div>}
                            {d.scrapping_deadline && <div className="text-amber-700 dark:text-amber-300">Casare (20z): {d.scrapping_deadline}</div>}
                            {d.scrapped_at && <div className="text-emerald-700 dark:text-emerald-300">Casat la: {d.scrapped_at}</div>}
                          </td>
                          <td className="py-2.5 px-4">
                            <span className={st.cls}>{st.label}</span>
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1">
                            {canManageStock && d.status === 'propus' && (
                              <button type="button" onClick={() => handleDisposalStatus(d, 'avizat_cfp_juridic')} className="btn-pastel-sky py-1 px-2 text-[11px]">
                                Avize CFP/Juridic
                              </button>
                            )}
                            {canApproveCompliance && (d.status === 'propus' || d.status === 'avizat_cfp_juridic') && (
                              <button type="button" onClick={() => handleDisposalStatus(d, 'aprobat')} className="btn-pastel-peach py-1 px-2 text-[11px]">
                                Aprobă
                              </button>
                            )}
                            {canManageStock && d.status === 'aprobat' && (
                              <button type="button" onClick={() => handleDisposalStatus(d, 'casat')} className="btn-pastel-mint py-1 px-2 text-[11px]">
                                Execută casarea
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================== TAB 6: DIFERENȚE & RĂSPUNDERE MATERIALĂ ===================== */}
      {activeTab === 'damages' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Gestionarea lipsurilor, degradărilor și uzurii premature conform O.G. nr. 121/1998 și Ordinului MApN nr. M.64/2024.
            </p>
            {canManageStock && (
              <button type="button" onClick={() => setDamageModalOpen(true)} className="btn-primary text-xs">
                <Plus className="w-3.5 h-3.5" /> Deschide dosar diferențe
              </button>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 border-b border-slate-200/70 dark:border-night-border">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Dosar / Tip</th>
                    <th className="py-2.5 px-4 font-medium">Bun / Gestiune</th>
                    <th className="py-2.5 px-4 font-medium">Responsabil & explicație</th>
                    <th className="py-2.5 px-4 font-medium text-right">Valori (RON)</th>
                    <th className="py-2.5 px-4 font-medium">Status M.64/2024</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                  {damages.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Nu există dosare de diferențe sau răspundere materială.
                      </td>
                    </tr>
                  ) : (
                    damages.map((dc) => {
                      const st = DAMAGE_STATUS_LABELS[dc.status] || { label: dc.status, cls: 'badge-slate' };
                      return (
                        <tr key={dc.id} className="hover:bg-slate-50/50 dark:hover:bg-night-surface/50">
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-semibold">{dc.case_no}</div>
                            <span className="badge-rose text-[10px]">{dc.discrepancy_type}</span>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium">{dc.product_name || 'Nespecificat'} (x{dc.quantity})</div>
                            <div className="text-[10px] text-slate-400">
                              {dc.warehouse_code ? `${dc.warehouse_code} ${dc.warehouse_name}` : '/'}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 max-w-xs">
                            <div className="font-medium">{dc.responsible_name || 'În curs de stabilire'}</div>
                            <div className="text-[11px] text-slate-500 truncate" title={dc.manager_explanation}>
                              {dc.manager_explanation || dc.commission_notes || '/'}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono">
                            <div>Contabil: {dc.accounting_value.toFixed(2)}</div>
                            <div className="text-rose-600 dark:text-rose-400 font-semibold">
                              Înlocuire: {dc.replacement_value.toFixed(2)}
                            </div>
                            {dc.market_offers && dc.market_offers.length > 0 && (
                              <div className="text-[10px] text-slate-400 font-sans mt-0.5">
                                {dc.market_offers.length} oferte piață M.64
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            {canManageStock ? (
                              <select
                                value={dc.status}
                                onChange={(e) => handleDamageStatus(dc, e.target.value)}
                                className="input-field py-1 text-[11px] w-44"
                              >
                                {Object.entries(DAMAGE_STATUS_LABELS).map(([k, v]) => (
                                  <option key={k} value={k}>
                                    {v.label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className={st.cls}>{st.label}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================== MODAL: ADAUGĂ SERIE INDIVIDUALĂ ===================== */}
      {serialModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-sm font-semibold">Înregistrare exemplar pe serie individuală (Fi.-12 art. 59)</h3>
              <button type="button" onClick={() => setSerialModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSerial} className="overflow-y-auto p-5 space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Produs catalog *</label>
                <select
                  required
                  value={serForm.product_id}
                  onChange={(e) => setSerForm({ ...serForm, product_id: e.target.value })}
                  className="input-field"
                >
                  <option value="">Selectează produs...</option>
                  {products.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.barcode} · {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Serie producător (S/N) *</label>
                  <input
                    type="text"
                    required
                    value={serForm.serial_number}
                    onChange={(e) => setSerForm({ ...serForm, serial_number: e.target.value })}
                    placeholder="ex. SN-RF-7800-010"
                    className="input-field font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Număr inventar</label>
                  <input
                    type="text"
                    value={serForm.inventory_number}
                    onChange={(e) => setSerForm({ ...serForm, inventory_number: e.target.value })}
                    placeholder="ex. INV-UM-305"
                    className="input-field font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block font-medium mb-1">Cod bare exemplar (opțional)</label>
                  <input
                    type="text"
                    value={serForm.unit_barcode}
                    onChange={(e) => setSerForm({ ...serForm, unit_barcode: e.target.value })}
                    placeholder="Lăsați gol pt. generare automată"
                    className="input-field font-mono"
                  />
                </div>
                <label className="flex items-center gap-2 py-2 px-3 rounded-xl border border-slate-200 dark:border-night-border cursor-pointer">
                  <input
                    type="checkbox"
                    checked={serForm.auto_barcode}
                    onChange={(e) => setSerForm({ ...serForm, auto_barcode: e.target.checked })}
                  />
                  <span>Generează automat cod SER-...</span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Gestiune</label>
                  <select
                    value={serForm.warehouse_id}
                    onChange={(e) => setSerForm({ ...serForm, warehouse_id: e.target.value })}
                    className="input-field"
                  >
                    <option value="">Fără gestiune</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={String(w.id)}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Deținător individual</label>
                  <select
                    value={serForm.person_id}
                    onChange={(e) => setSerForm({ ...serForm, person_id: e.target.value })}
                    className="input-field"
                  >
                    <option value="">În magazie (neatribuit)</option>
                    {persons.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Stare tehnică</label>
                  <select
                    value={serForm.quality_status}
                    onChange={(e) => setSerForm({ ...serForm, quality_status: e.target.value })}
                    className="input-field"
                  >
                    {Object.entries(QUALITY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Regim</label>
                  <select
                    value={serForm.regime}
                    onChange={(e) => setSerForm({ ...serForm, regime: e.target.value })}
                    className="input-field"
                  >
                    <option value="serviciu">La serviciu</option>
                    <option value="stoc">La stoc</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Scadență metrologie</label>
                  <input
                    type="date"
                    value={serForm.metrology_due_date}
                    onChange={(e) => setSerForm({ ...serForm, metrology_due_date: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/70 dark:border-night-border">
                <button type="button" onClick={() => setSerialModalOpen(false)} className="btn-soft">Anulează</button>
                <button type="submit" className="btn-primary">Salvează exemplarul</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== MODAL: SESIUNE INVENTARIERE OZU ===================== */}
      {invModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-sm font-semibold">Planificare inventariere oficială prin OZU (Fi.-12)</h3>
              <button type="button" onClick={() => setInvModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateInventory} className="overflow-y-auto p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Număr OZU *</label>
                  <input
                    type="text"
                    required
                    value={invForm.ozu_number}
                    onChange={(e) => setInvForm({ ...invForm, ozu_number: e.target.value })}
                    placeholder="ex. OZU nr. 215"
                    className="input-field font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Data OZU *</label>
                  <input
                    type="date"
                    required
                    value={invForm.ozu_date}
                    onChange={(e) => setInvForm({ ...invForm, ozu_date: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Denumire sesiune de inventariere *</label>
                <input
                  type="text"
                  required
                  value={invForm.title}
                  onChange={(e) => setInvForm({ ...invForm, title: e.target.value })}
                  placeholder="ex. Inventariere anuală gestiune CIS 2026"
                  className="input-field"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Tip inventariere</label>
                  <select
                    value={invForm.inventory_type}
                    onChange={(e) => setInvForm({ ...invForm, inventory_type: e.target.value })}
                    className="input-field"
                  >
                    <option value="anuala">Anuală</option>
                    <option value="predare_primire">Predare-primire gestiune</option>
                    <option value="inopinata">Inopinată</option>
                    <option value="reorganizare">Reorganizare / desființare</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Gestiune vizată</label>
                  <select
                    value={invForm.warehouse_id}
                    onChange={(e) => setInvForm({ ...invForm, warehouse_id: e.target.value })}
                    className="input-field"
                  >
                    <option value="">Întreaga unitate</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={String(w.id)}>
                        {w.code} · {w.name} ({w.manager_name || 'fără titular'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Data început *</label>
                  <input
                    type="date"
                    required
                    value={invForm.period_start}
                    onChange={(e) => setInvForm({ ...invForm, period_start: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Data sfârșit *</label>
                  <input
                    type="date"
                    required
                    value={invForm.period_end}
                    onChange={(e) => setInvForm({ ...invForm, period_end: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>
              <div className="pt-2 border-t border-slate-200/70 dark:border-night-border space-y-2">
                <div className="font-semibold text-slate-500">Componență comisie (validare automată incompatibilitate Fi.-12 art. 13)</div>
                <input
                  type="text"
                  value={invForm.president_name}
                  onChange={(e) => setInvForm({ ...invForm, president_name: e.target.value })}
                  placeholder="Președinte comisie (ex. Mr. Dan Tudor)"
                  className="input-field"
                />
                <input
                  type="text"
                  value={invForm.member1_name}
                  onChange={(e) => setInvForm({ ...invForm, member1_name: e.target.value })}
                  placeholder="Membru comisie (ex. Cpt. Ioana Vasilescu)"
                  className="input-field"
                />
                <input
                  type="text"
                  value={invForm.specialist_name}
                  onChange={(e) => setInvForm({ ...invForm, specialist_name: e.target.value })}
                  placeholder="Specialist tehnic (opțional)"
                  className="input-field"
                />
              </div>
              <label className="flex items-center gap-2 py-2 px-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={invForm.freeze_movements}
                  onChange={(e) => setInvForm({ ...invForm, freeze_movements: e.target.checked })}
                />
                <span>Îngheață mișcările gestiunii selectate pe durata inventarierii (Fi.-12 art. 23)</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/70 dark:border-night-border">
                <button type="button" onClick={() => setInvModalOpen(false)} className="btn-soft">Anulează</button>
                <button type="submit" className="btn-primary">Creează sesiunea</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== MODAL: DECLARAȚIE GESTIONAR ANEXA 3 ===================== */}
      {declInventory && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-sm font-semibold">Declarația prealabilă a gestionarului (Anexa 3 Fi.-12)</h3>
              <button type="button" onClick={() => setDeclInventory(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDeclaration} className="overflow-y-auto p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Nume și grad gestionar *</label>
                  <input
                    type="text"
                    required
                    value={declForm.manager_name}
                    onChange={(e) => setDeclForm({ ...declForm, manager_name: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Data declarației</label>
                  <input
                    type="date"
                    value={declForm.signed_date}
                    onChange={(e) => setDeclForm({ ...declForm, signed_date: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Ultimul document de intrare</label>
                  <input
                    type="text"
                    value={declForm.last_in_doc}
                    onChange={(e) => setDeclForm({ ...declForm, last_in_doc: e.target.value })}
                    className="input-field font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Ultimul document de ieșire</label>
                  <input
                    type="text"
                    value={declForm.last_out_doc}
                    onChange={(e) => setDeclForm({ ...declForm, last_out_doc: e.target.value })}
                    className="input-field font-mono"
                  />
                </div>
              </div>
              {[
                ['other_storage_places', '1. Alte locuri de depozitare'],
                ['third_party_goods', '2. Bunuri aparținând terților'],
                ['known_discrepancies', '3. Cunoștință privind plusuri sau lipsuri'],
                ['undocumented_ops', '4. Bunuri primite sau eliberate fără documente'],
                ['unreceived_or_undispatched', '5. Bunuri nerecepționate sau neexpediate'],
                ['cash_or_valuables', '6. Numerar sau alte valori'],
                ['unregistered_docs', '7. Documente justificative neînregistrate'],
              ].map(([field, label]) => (
                <div key={field}>
                  <label className="block font-medium mb-1">{label}</label>
                  <input
                    type="text"
                    value={(declForm as Record<string, string>)[field]}
                    onChange={(e) => setDeclForm({ ...declForm, [field]: e.target.value })}
                    className="input-field"
                  />
                </div>
              ))}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/70 dark:border-night-border">
                <button type="button" onClick={() => setDeclInventory(null)} className="btn-soft">Anulează</button>
                <button type="submit" className="btn-primary">Înregistrează declarația</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== MODAL: LISTE SEPARATE FI.-12 ===================== */}
      {listsModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <div>
                <h3 className="text-sm font-semibold">Liste separate de inventariere (Fi.-12)</h3>
                <p className="text-[11px] text-slate-400">
                  {listsModal.inventory.ozu_number} · {listsModal.inventory.title}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => printSeparateLists(listsModal.inventory, listsModal.lists)}
                  className="btn-pastel-mint text-xs py-1.5"
                >
                  <Printer className="w-3.5 h-3.5" /> Tipărește listele și PV
                </button>
                <button type="button" onClick={() => setListsModal(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto p-5 space-y-4 text-xs">
              {[
                ['depot_goods', '1. Bunuri în magazie / depozit'],
                ['personal_use', '2. Bunuri în folosință individuală (personal prezent, art. 31)'],
                ['mission_personnel', '3. Personal plecat în misiuni > 60 zile / detașat (art. 32)'],
                ['degraded_goods', '4. Bunuri depreciate / propuse declasare sau casare (art. 40)'],
                ['custody_goods', '5. Bunuri în custodie (art. 33)'],
                ['serialized_units', '6. Bunuri pe serii individuale (bucată cu bucată, art. 59)'],
                ['during_inventory_movements', '7. Mișcări aprobate în timpul inventarierii (art. 23 alin. 2)'],
              ].map(([key, title]) => {
                const rows = listsModal.lists[key] || [];
                return (
                  <div key={key} className="rounded-xl border border-slate-200/80 dark:border-night-border overflow-hidden">
                    <div className="px-4 py-2 bg-slate-50 dark:bg-night-surface font-semibold flex justify-between">
                      <span>{title}</span>
                      <span className="font-mono text-sky-600 dark:text-sky-400">{rows.length} poziții</span>
                    </div>
                    {rows.length === 0 ? (
                      <div className="px-4 py-2.5 text-slate-400 italic">Fără poziții în această listă.</div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-night-border max-h-40 overflow-y-auto">
                        {rows.slice(0, 20).map((r, idx) => (
                          <div key={idx} className="px-4 py-1.5 flex justify-between gap-2">
                            <span className="truncate">
                              {String(r.name || r.product_name || '')}
                              {r.serial_number ? ` (S/N ${r.serial_number})` : ''}
                              {r.person_name ? ` | ${r.person_name}` : ''}
                              {r.mission_details ? ` [${r.mission_details}]` : ''}
                            </span>
                            <span className="font-mono shrink-0 text-slate-500">
                              {r.quantity !== undefined ? `${r.quantity} ${r.unit || ''}` : String(r.quality_status || '')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ===================== MODAL: PREDARE-PRIMIRE GESTIUNE ===================== */}
      {handoverModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-sm font-semibold">Predare-primire gestiune / Suplinire (M.25/2012)</h3>
              <button type="button" onClick={() => setHandoverModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateHandover} className="overflow-y-auto p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Gestiune *</label>
                  <select
                    required
                    value={handForm.warehouse_id}
                    onChange={(e) => {
                      const wid = e.target.value;
                      const wh = warehouses.find((w) => String(w.id) === wid);
                      setHandForm({ ...handForm, warehouse_id: wid, from_manager_name: wh?.manager_name || handForm.from_manager_name });
                    }}
                    className="input-field"
                  >
                    <option value="">Selectează gestiune...</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={String(w.id)}>{w.code} · {w.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Tip procedură</label>
                  <select
                    value={handForm.handover_type}
                    onChange={(e) => setHandForm({ ...handForm, handover_type: e.target.value })}
                    className="input-field"
                  >
                    <option value="predare_primire">Predare-primire definitivă (max. 30 zile)</option>
                    <option value="suplinire_temporara">Suplinire temporară (max. 60 zile)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Număr OZU *</label>
                  <input type="text" required value={handForm.ozu_number} onChange={(e) => setHandForm({ ...handForm, ozu_number: e.target.value })} placeholder="ex. OZU nr. 220" className="input-field font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Data OZU *</label>
                  <input type="date" required value={handForm.ozu_date} onChange={(e) => setHandForm({ ...handForm, ozu_date: e.target.value })} className="input-field" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Gestionar predător *</label>
                  <input type="text" required value={handForm.from_manager_name} onChange={(e) => setHandForm({ ...handForm, from_manager_name: e.target.value })} className="input-field" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Gestionar primitor *</label>
                  <input type="text" required value={handForm.to_manager_name} onChange={(e) => setHandForm({ ...handForm, to_manager_name: e.target.value })} className="input-field" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Data începerii *</label>
                  <input type="date" required value={handForm.start_date} onChange={(e) => setHandForm({ ...handForm, start_date: e.target.value })} className="input-field" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Sesiune inventariere asociată</label>
                  <select value={handForm.inventory_id} onChange={(e) => setHandForm({ ...handForm, inventory_id: e.target.value })} className="input-field">
                    <option value="">Fără inventariere (se atașează ulterior)</option>
                    {inventories.map((inv) => (
                      <option key={inv.id} value={String(inv.id)}>{inv.ozu_number} · {inv.title}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/70 dark:border-night-border">
                <button type="button" onClick={() => setHandoverModalOpen(false)} className="btn-soft">Anulează</button>
                <button type="submit" className="btn-primary">Salvează predarea-primirea</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== MODAL: GARANȚIE GESTIONAR ===================== */}
      {guaranteeModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-sm font-semibold">Înregistrare garanție gestionar (M.25/2012)</h3>
              <button type="button" onClick={() => setGuaranteeModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGuarantee} className="overflow-y-auto p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Nume și grad gestionar *</label>
                  <input type="text" required value={guarForm.full_name} onChange={(e) => setGuarForm({ ...guarForm, full_name: e.target.value })} className="input-field" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Funcție *</label>
                  <input type="text" required value={guarForm.function_title} onChange={(e) => setGuarForm({ ...guarForm, function_title: e.target.value })} className="input-field" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Categorie M.25/2012</label>
                  <select value={guarForm.role_category} onChange={(e) => setGuarForm({ ...guarForm, role_category: e.target.value })} className="input-field">
                    <option value="anexa_1_gestionar">Anexa 1 (Funcție de gestionar)</option>
                    <option value="anexa_2_negestionar">Anexa 2 (Personal negestionar cu atribuții)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Gestiune</label>
                  <select value={guarForm.warehouse_id} onChange={(e) => setGuarForm({ ...guarForm, warehouse_id: e.target.value })} className="input-field">
                    <option value="">Selectează...</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={String(w.id)}>{w.code} · {w.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Soldă netă (RON)</label>
                  <input type="number" min="0" value={guarForm.base_salary_net} onChange={(e) => setGuarForm({ ...guarForm, base_salary_net: e.target.value })} className="input-field font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Multiplicator (1..3)</label>
                  <input type="number" step="0.5" min="0.5" max="3" value={guarForm.guarantee_multiplier} onChange={(e) => setGuarForm({ ...guarForm, guarantee_multiplier: e.target.value })} className="input-field font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Sumă reținută (RON)</label>
                  <input type="number" min="0" value={guarForm.retained_amount} onChange={(e) => setGuarForm({ ...guarForm, retained_amount: e.target.value })} className="input-field font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Nr. contract garanție</label>
                  <input type="text" value={guarForm.contract_no} onChange={(e) => setGuarForm({ ...guarForm, contract_no: e.target.value })} className="input-field font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Bancă / Consemnare</label>
                  <input type="text" value={guarForm.bank_name} onChange={(e) => setGuarForm({ ...guarForm, bank_name: e.target.value })} className="input-field" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/70 dark:border-night-border">
                <button type="button" onClick={() => setGuaranteeModalOpen(false)} className="btn-soft">Anulează</button>
                <button type="submit" className="btn-primary">Salvează garanția</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== MODAL: PROPUNERE DECLASARE / CASARE ===================== */}
      {disposalModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-sm font-semibold">Propunere scoatere din funcțiune / declasare / casare (M.92/2013)</h3>
              <button type="button" onClick={() => setDisposalModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDisposal} className="overflow-y-auto p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Nr. propunere *</label>
                  <input type="text" required value={dispForm.proposal_no} onChange={(e) => setDispForm({ ...dispForm, proposal_no: e.target.value })} placeholder="ex. PROP-2026-02" className="input-field font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Tip propunere</label>
                  <select value={dispForm.proposal_type} onChange={(e) => setDispForm({ ...dispForm, proposal_type: e.target.value })} className="input-field">
                    <option value="scoatere_functiune">Scoatere din funcțiune (mijloc fix)</option>
                    <option value="declasare">Declasare (bun material)</option>
                    <option value="casare">Casare</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Produs *</label>
                  <select required value={dispForm.product_id} onChange={(e) => setDispForm({ ...dispForm, product_id: e.target.value })} className="input-field">
                    <option value="">Selectează produs...</option>
                    {products.map((p) => (
                      <option key={p.id} value={String(p.id)}>{p.barcode} · {p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Gestiune</label>
                  <select value={dispForm.warehouse_id} onChange={(e) => setDispForm({ ...dispForm, warehouse_id: e.target.value })} className="input-field">
                    <option value="">Selectează gestiune...</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={String(w.id)}>{w.code} · {w.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Cantitate</label>
                  <input type="number" min="1" step="any" value={dispForm.quantity} onChange={(e) => setDispForm({ ...dispForm, quantity: e.target.value })} className="input-field font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Nivel aprobare</label>
                  <select value={dispForm.approval_level} onChange={(e) => setDispForm({ ...dispForm, approval_level: e.target.value })} className="input-field">
                    <option value="comandant_um">Comandant U.M.</option>
                    <option value="ordonator_secundar">Ordonator secundar</option>
                    <option value="ordonator_principal">Ordonator principal</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Data PV inventar</label>
                  <input type="date" value={dispForm.inventory_approved_date} onChange={(e) => setDispForm({ ...dispForm, inventory_approved_date: e.target.value })} className="input-field" />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Motivație tehnică *</label>
                <textarea rows={2} required value={dispForm.reason} onChange={(e) => setDispForm({ ...dispForm, reason: e.target.value })} placeholder="Descriere uzură fizică/morală, durată normală depășită..." className="input-field" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/70 dark:border-night-border">
                <button type="button" onClick={() => setDisposalModalOpen(false)} className="btn-soft">Anulează</button>
                <button type="submit" className="btn-primary">Înregistrează propunerea</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== MODAL: DOSAR DIFERENȚE / RĂSPUNDERE ===================== */}
      {damageModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-sm font-semibold">Deschidere dosar diferențe / răspundere materială (M.64/2024)</h3>
              <button type="button" onClick={() => setDamageModalOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDamage} className="overflow-y-auto p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Nr. dosar *</label>
                  <input type="text" required value={dmgForm.case_no} onChange={(e) => setDmgForm({ ...dmgForm, case_no: e.target.value })} placeholder="ex. DOS-RM-2026-02" className="input-field font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Tip constatare</label>
                  <select value={dmgForm.discrepancy_type} onChange={(e) => setDmgForm({ ...dmgForm, discrepancy_type: e.target.value })} className="input-field">
                    <option value="minus">Minus în gestiune</option>
                    <option value="degradare">Degradare</option>
                    <option value="uzura_prematura">Uzură prematură</option>
                    <option value="plus">Plus în gestiune</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Gestiune</label>
                  <select value={dmgForm.warehouse_id} onChange={(e) => setDmgForm({ ...dmgForm, warehouse_id: e.target.value })} className="input-field">
                    <option value="">Selectează...</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={String(w.id)}>{w.code} · {w.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Produs</label>
                  <select value={dmgForm.product_id} onChange={(e) => setDmgForm({ ...dmgForm, product_id: e.target.value })} className="input-field">
                    <option value="">Selectează...</option>
                    {products.map((p) => (
                      <option key={p.id} value={String(p.id)}>{p.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Cantitate</label>
                  <input type="number" min="1" value={dmgForm.quantity} onChange={(e) => setDmgForm({ ...dmgForm, quantity: e.target.value })} className="input-field font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Valoare contabilă (RON)</label>
                  <input type="number" min="0" step="0.01" value={dmgForm.accounting_value} onChange={(e) => setDmgForm({ ...dmgForm, accounting_value: e.target.value })} className="input-field font-mono" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Valoare înlocuire (RON)</label>
                  <input type="number" min="0" step="0.01" value={dmgForm.replacement_value} onChange={(e) => setDmgForm({ ...dmgForm, replacement_value: e.target.value })} className="input-field font-mono" />
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border space-y-2">
                <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                  Calculator valoare de înlocuire din 3 oferte de piață (M.64/2024, niciodată sub valoarea contabilă)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input type="text" value={dmgForm.offer1_supplier} onChange={(e) => setDmgForm({ ...dmgForm, offer1_supplier: e.target.value })} placeholder="Ofertant 1 (furnizor)" className="input-field" />
                  <input type="number" min="0" step="0.01" value={dmgForm.offer1_price} onChange={(e) => setDmgForm({ ...dmgForm, offer1_price: e.target.value })} placeholder="Preț 1 (RON)" className="input-field font-mono" />
                  <input type="text" value={dmgForm.offer2_supplier} onChange={(e) => setDmgForm({ ...dmgForm, offer2_supplier: e.target.value })} placeholder="Ofertant 2 (furnizor)" className="input-field" />
                  <input type="number" min="0" step="0.01" value={dmgForm.offer2_price} onChange={(e) => setDmgForm({ ...dmgForm, offer2_price: e.target.value })} placeholder="Preț 2 (RON)" className="input-field font-mono" />
                  <input type="text" value={dmgForm.offer3_supplier} onChange={(e) => setDmgForm({ ...dmgForm, offer3_supplier: e.target.value })} placeholder="Ofertant 3 (furnizor)" className="input-field" />
                  <input type="number" min="0" step="0.01" value={dmgForm.offer3_price} onChange={(e) => setDmgForm({ ...dmgForm, offer3_price: e.target.value })} placeholder="Preț 3 (RON)" className="input-field font-mono" />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Persoană responsabilă / gestionar</label>
                <input type="text" value={dmgForm.responsible_name} onChange={(e) => setDmgForm({ ...dmgForm, responsible_name: e.target.value })} className="input-field" />
              </div>
              <div>
                <label className="block font-medium mb-1">Explicație scrisă gestionar / deținător</label>
                <textarea rows={2} value={dmgForm.manager_explanation} onChange={(e) => setDmgForm({ ...dmgForm, manager_explanation: e.target.value })} className="input-field" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/70 dark:border-night-border">
                <button type="button" onClick={() => setDamageModalOpen(false)} className="btn-soft">Anulează</button>
                <button type="submit" className="btn-primary">Deschide dosarul</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
