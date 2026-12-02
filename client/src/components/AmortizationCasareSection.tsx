import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Printer,
  Trash2,
  BookOpen,
  Search,
  Plus,
  CheckCircle2,
  AlertCircle,
  Clock,
  FileSpreadsheet,
} from 'lucide-react';
import { apiFetch, downloadFile } from '../api/client';
import {
  AmortizationItem,
  DepreciationNomenclatureItem,
  Warehouse,
} from '../types';
import { useAuth } from '../context/AuthContext';

interface AmortizationCasareSectionProps {
  warehouses: Warehouse[];
  onProposalsCreated?: () => void;
}

interface AmortizationSummary {
  total_items: number;
  eligible_count: number;
  eligible_value: number;
  expiring_soon_count: number;
  in_progress_count: number;
  unclassified_count: number;
  total_inventory_value: number;
  total_accumulated_depreciation: number;
  total_remaining_value: number;
}

const GROUP_LABELS: Record<number, string> = {
  1: 'Grupa 1 · Construcții',
  2: 'Grupa 2 · Instalații, IT, Transport',
  3: 'Grupa 3 · Mobilier, Birotică, Protecție',
  4: 'Grupa 4 · Norme specifice M.87/2009',
};

export const AmortizationCasareSection: React.FC<AmortizationCasareSectionProps> = ({
  warehouses,
  onProposalsCreated,
}) => {
  const { user, settings, canManageStock } = useAuth();
  const canEditNom = user?.role === 'administrator' || user?.role === 'contabil';

  const [subTab, setSubTab] = useState<'situatie' | 'nomenclator'>('situatie');

  // Situație casare filters
  const [asOfDate, setAsOfDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [warehouseId, setWarehouseId] = useState<string>('');
  const [groupFilter, setGroupFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [items, setItems] = useState<AmortizationItem[]>([]);
  const [summary, setSummary] = useState<AmortizationSummary | null>(null);
  const [loading, setLoading] = useState(false);

  // Batch selection for M.207/2021 disposal
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [proposing, setProposing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Nomenclature tab state
  const [nomItems, setNomItems] = useState<DepreciationNomenclatureItem[]>([]);
  const [nomCounts, setNomCounts] = useState<Record<number, number>>({ 1: 0, 2: 0, 3: 0, 4: 0 });
  const [nomTotal, setNomTotal] = useState(0);
  const [nomGroup, setNomGroup] = useState<string>('');
  const [nomSearch, setNomSearch] = useState<string>('');
  const [nomLoading, setNomLoading] = useState(false);
  const [showAddNom, setShowAddNom] = useState(false);
  const [newNom, setNewNom] = useState({
    code: '',
    group_no: 2,
    name: '',
    min_years: 3,
    max_years: 5,
    default_years: 4,
    source_norm: 'Normă unitate / HG 2139',
    notes: '',
  });

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ as_of_date: asOfDate, status: statusFilter });
      if (warehouseId) qs.set('warehouse_id', warehouseId);
      if (groupFilter) qs.set('group', groupFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{
        items: AmortizationItem[];
        summary: AmortizationSummary;
      }>(`/api/compliance/amortization/casare?${qs.toString()}`);
      setItems(res.items || []);
      setSummary(res.summary || null);
      setSelectedKeys(new Set());
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Eroare la calculul amortizării.' });
    } finally {
      setLoading(false);
    }
  }, [asOfDate, warehouseId, groupFilter, statusFilter, search]);

  const loadNomenclature = useCallback(async () => {
    setNomLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '600' });
      if (nomGroup) qs.set('group', nomGroup);
      if (nomSearch.trim()) qs.set('search', nomSearch.trim());
      const res = await apiFetch<{
        items: DepreciationNomenclatureItem[];
        counts_by_group: Record<number, number>;
        total: number;
      }>(`/api/compliance/nomenclature?${qs.toString()}`);
      setNomItems(res.items || []);
      setNomCounts(res.counts_by_group || { 1: 0, 2: 0, 3: 0, 4: 0 });
      setNomTotal(res.total || 0);
    } finally {
      setNomLoading(false);
    }
  }, [nomGroup, nomSearch]);

  useEffect(() => {
    if (subTab === 'situatie') loadReport();
    else loadNomenclature();
  }, [subTab, loadReport, loadNomenclature]);

  const toggleSelect = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAllEligible = () => {
    const elig = items
      .filter((i) => i.status === 'eligibil_casare' && !i.has_open_disposal)
      .map((i) => i.item_key);
    setSelectedKeys(new Set(elig));
  };

  const handleProposeSelected = async () => {
    const chosen = items.filter((i) => selectedKeys.has(i.item_key));
    if (chosen.length === 0) return;
    setProposing(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ message: string; created_count: number }>(
        '/api/compliance/amortization/propose-disposal',
        {
          method: 'POST',
          body: JSON.stringify({
            items: chosen.map((c) => ({
              product_id: c.product_id,
              serial_id: c.serial_id,
              warehouse_id: c.warehouse_id,
              quantity: c.quantity,
              inventory_value: c.inventory_value,
              classification_code: c.classification_code,
              commissioning_date: c.commissioning_date,
            })),
          }),
        }
      );
      setFeedback({ type: 'ok', text: res.message });
      await loadReport();
      if (onProposalsCreated) onProposalsCreated();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Eroare la generarea propunerilor.' });
    } finally {
      setProposing(false);
    }
  };

  const handleExportExcel = () => {
    const qs = new URLSearchParams({
      as_of_date: asOfDate,
      status: statusFilter === 'all' ? 'eligibil_casare' : statusFilter,
    });
    if (warehouseId) qs.set('warehouse_id', warehouseId);
    if (groupFilter) qs.set('group', groupFilter);
    downloadFile(
      `/api/compliance/amortization/casare/excel?${qs.toString()}`,
      `situatie_casare_amortizate_${asOfDate}.xlsx`
    ).catch((e) => setFeedback({ type: 'err', text: e.message }));
  };

  const handlePrintA4 = () => {
    const echelon = settings.doc_header_echelon || 'MINISTERUL APĂRĂRII NAȚIONALE';
    const unitName = settings.institution_name || 'Unitatea Militară';
    const commander = settings.doc_commander_name || '....................................';
    const rowsToPrint = statusFilter === 'all' ? items.filter((i) => i.status === 'eligibil_casare') : items;
    const win = window.open('', '_blank', 'width=1050,height=780');
    if (!win) return;
    const trs = rowsToPrint
      .map(
        (it, i) => `<tr>
          <td style="text-align:center;">${i + 1}</td>
          <td>${it.product_name}</td>
          <td>${[it.serial_number, it.inventory_number].filter(Boolean).join(' / ') || it.barcode}</td>
          <td>${it.warehouse_code ? `${it.warehouse_code} ${it.warehouse_name}` : 'Neasignat'}</td>
          <td style="text-align:center;">${it.classification_code || '-'}</td>
          <td style="text-align:center;">${it.commissioning_date || '-'}</td>
          <td style="text-align:center;">${it.depreciation_years || '-'} ani</td>
          <td style="text-align:center;">${it.depreciation_end_date || '-'}</td>
          <td style="text-align:right;">${it.inventory_value.toFixed(2)}</td>
          <td style="text-align:right;">${it.accumulated_depreciation.toFixed(2)}</td>
          <td style="text-align:right;">${it.remaining_value.toFixed(2)}</td>
        </tr>`
      )
      .join('');
    const totalInv = rowsToPrint.reduce((s, i) => s + i.inventory_value, 0);
    const totalAcc = rowsToPrint.reduce((s, i) => s + i.accumulated_depreciation, 0);
    const totalRem = rowsToPrint.reduce((s, i) => s + i.remaining_value, 0);

    win.document.write(`<!doctype html><html lang="ro"><head><meta charset="utf-8"/><title>Situație echipamente casare ${asOfDate}</title>
<style>
@page { size: A4 landscape; margin: 14mm; }
body{font-family:"Times New Roman",serif;padding:18px;color:#111;font-size:11.5px;}
h1{font-size:15px;text-align:center;margin:10px 0 3px;}
.sub{text-align:center;font-size:11px;color:#333;margin-bottom:14px;}
.top{display:flex;justify-content:space-between;margin-bottom:10px;}
table{width:100%;border-collapse:collapse;}
th,td{border:1px solid #222;padding:5px 6px;}
th{background:#f1f5f9;text-align:center;}
.signs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:30px;text-align:center;}
@media print{button{display:none!important;}}
</style></head><body>
<div class="top"><div><strong>${echelon}</strong><br/>${unitName}</div><div style="text-align:center;"><strong>APROB,</strong><br/>${settings.doc_commander_title || 'Comandantul unității'}<br/><br/><strong>${commander}</strong></div></div>
<h1>SITUAȚIA ECHIPAMENTELOR ȘI MIJLOACELOR FIXE CE POT FI CASATE</h1>
<div class="sub">Calcul amortizare liniară la data de <strong>${asOfDate}</strong> conform HG nr. 2139/2004, OG nr. 81/2003, M.92/2013 și M.207/2021</div>
<table>
  <thead><tr><th>Nr.</th><th>Denumire echipament</th><th>Serie / Nr. inventar</th><th>Gestiune</th><th>Cod HG 2139</th><th>Dată PIF</th><th>DNF</th><th>Expirare DNF</th><th>Valoare inv. (RON)</th><th>Amortizat (RON)</th><th>Rămas (RON)</th></tr></thead>
  <tbody>${trs || '<tr><td colspan="11" style="text-align:center;">Nu există poziții eligibile la data selectată.</td></tr>'}</tbody>
  <tfoot><tr><th colspan="8" style="text-align:right;">TOTAL (${rowsToPrint.length} poziții)</th><th style="text-align:right;">${totalInv.toFixed(2)}</th><th style="text-align:right;">${totalAcc.toFixed(2)}</th><th style="text-align:right;">${totalRem.toFixed(2)}</th></tr></tfoot>
</table>
<div class="signs"><div><strong>Șeful Structurii de logistică</strong><br/><br/>${settings.doc_logistics_chief || '...........................'}</div><div><strong>Contabil-șef</strong><br/><br/>${settings.doc_chief_accountant || '...........................'}</div><div><strong>Comisia de inventariere / casare</strong><br/><br/>...........................</div></div>
<div style="margin-top:18px;text-align:center;"><button onclick="window.print()" style="padding:8px 18px;cursor:pointer;">Tipărește A4 Landscape</button></div>
</body></html>`);
    win.document.close();
  };

  const handleAddNom = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/compliance/nomenclature', {
        method: 'POST',
        body: JSON.stringify(newNom),
      });
      setShowAddNom(false);
      setNewNom({
        code: '',
        group_no: 2,
        name: '',
        min_years: 3,
        max_years: 5,
        default_years: 4,
        source_norm: 'Normă unitate / HG 2139',
        notes: '',
      });
      setFeedback({ type: 'ok', text: 'Cod nou adăugat în nomenclatorul de amortizare.' });
      loadNomenclature();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Eroare la adăugarea codului.' });
    }
  };

  const handleDeleteNom = async (id: number) => {
    if (!window.confirm('Ștergi acest cod custom din nomenclator?')) return;
    await apiFetch(`/api/compliance/nomenclature/${id}`, { method: 'DELETE' }).catch((e) =>
      setFeedback({ type: 'err', text: e.message })
    );
    loadNomenclature();
  };

  const statusBadge = (s: AmortizationItem['status']) => {
    if (s === 'eligibil_casare') return <span className="badge-rose">Eligibil casare (100%)</span>;
    if (s === 'aproape_amortizat') return <span className="badge-peach">Expiră în &lt;12 luni</span>;
    if (s === 'in_amortizare') return <span className="badge-mint">În amortizare</span>;
    return <span className="badge-slate">Neîncadrat</span>;
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
          <button
            type="button"
            onClick={() => setSubTab('situatie')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
              subTab === 'situatie'
                ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500'
            }`}
          >
            Situație echipamente pentru casare
          </button>
          <button
            type="button"
            onClick={() => setSubTab('nomenclator')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${
              subTab === 'nomenclator'
                ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" /> Nomenclator oficial HG 2139/2004 ({nomTotal || 500})
          </button>
        </div>

        {subTab === 'situatie' && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={handleExportExcel} className="btn-pastel-mint text-xs">
              <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel (.xlsx)
            </button>
            <button type="button" onClick={handlePrintA4} className="btn-soft text-xs">
              <Printer className="w-3.5 h-3.5" /> Tipărește A4
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-xs flex items-center justify-between border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="underline text-[11px]">
            Închide
          </button>
        </div>
      )}

      {subTab === 'situatie' ? (
        <>
          {/* KPI Summary cards */}
          {summary && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="card p-4 bg-rose-50/50 dark:bg-rose-950/20 border-rose-200/70 dark:border-rose-900/50">
                <div className="text-[11px] text-rose-700 dark:text-rose-300 font-medium">Eligibile casare (100% amortizate)</div>
                <div className="text-2xl font-bold font-mono mt-1 text-rose-800 dark:text-rose-200">
                  {summary.eligible_count}
                </div>
                <div className="text-[11px] text-rose-600/80 dark:text-rose-300/80 font-mono">
                  {summary.eligible_value.toLocaleString('ro-RO', { minimumFractionDigits: 2 })} RON
                </div>
              </div>
              <div className="card p-4 bg-amber-50/50 dark:bg-amber-950/20 border-amber-200/70 dark:border-amber-900/50">
                <div className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">Expiră în următoarele 12 luni</div>
                <div className="text-2xl font-bold font-mono mt-1 text-amber-800 dark:text-amber-200">
                  {summary.expiring_soon_count}
                </div>
                <div className="text-[11px] text-amber-600/80 dark:text-amber-300/80">Planificare casare / înlocuire</div>
              </div>
              <div className="card p-4 bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/50">
                <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">În curs de amortizare</div>
                <div className="text-2xl font-bold font-mono mt-1 text-emerald-800 dark:text-emerald-200">
                  {summary.in_progress_count}
                </div>
                <div className="text-[11px] text-emerald-600/80 dark:text-emerald-300/80">
                  Valoare rămasă: {summary.total_remaining_value.toLocaleString('ro-RO', { minimumFractionDigits: 2 })} RON
                </div>
              </div>
              <div className="card p-4 bg-sky-50/50 dark:bg-sky-950/20 border-sky-200/70 dark:border-sky-900/50">
                <div className="text-[11px] text-sky-700 dark:text-sky-300 font-medium">Total evaluat (amortizare OG 81)</div>
                <div className="text-2xl font-bold font-mono mt-1 text-sky-800 dark:text-sky-200">
                  {summary.total_items}
                </div>
                <div className="text-[11px] text-sky-600/80 dark:text-sky-300/80 font-mono">
                  Inv: {summary.total_inventory_value.toLocaleString('ro-RO', { minimumFractionDigits: 2 })} RON
                </div>
              </div>
            </div>
          )}

          {/* Filters & Batch action bar */}
          <div className="card p-3.5 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[10px] font-medium text-slate-500 mb-1">Data de referință calcul</label>
              <input
                type="date"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
                className="input-field py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-slate-500 mb-1">Status amortizare</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="input-field py-1.5 text-xs w-44"
              >
                <option value="all">Toate echipamentele</option>
                <option value="eligibil_casare">Doar eligibile casare (100%)</option>
                <option value="aproape_amortizat">Expiră în &lt;12 luni</option>
                <option value="in_amortizare">În amortizare</option>
                <option value="neincadrat">Neîncadrate</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-slate-500 mb-1">Gestiune</label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="input-field py-1.5 text-xs w-44"
              >
                <option value="">Toate gestiunile</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={String(w.id)}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-slate-500 mb-1">Grupă HG 2139</label>
              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="input-field py-1.5 text-xs w-44"
              >
                <option value="">Toate grupele</option>
                <option value="1">Grupa 1 Construcții</option>
                <option value="2">Grupa 2 Instalații / IT</option>
                <option value="3">Grupa 3 Mobilier / Birotică</option>
                <option value="4">Grupa 4 M.87/2009</option>
              </select>
            </div>
            <div className="flex-1 min-w-[180px]">
              <label className="block text-[10px] font-medium text-slate-500 mb-1">Căutare</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Denumire, serie, nr. inv., cod HG..."
                  className="input-field pl-8 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Batch action bar */}
          {canManageStock && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <button type="button" onClick={selectAllEligible} className="btn-soft py-1.5 px-3 text-xs">
                  Selectează toate eligibile ({items.filter((i) => i.status === 'eligibil_casare' && !i.has_open_disposal).length})
                </button>
                {selectedKeys.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedKeys(new Set())}
                    className="text-xs text-slate-500 hover:underline"
                  >
                    Deselectează ({selectedKeys.size})
                  </button>
                )}
              </div>

              {selectedKeys.size > 0 && (
                <button
                  type="button"
                  disabled={proposing}
                  onClick={handleProposeSelected}
                  className="btn-primary text-xs bg-rose-600 hover:bg-rose-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {proposing
                    ? 'Se generează propunerile...'
                    : `Trimite ${selectedKeys.size} selectate la Casare (M.207/2021)`}
                </button>
              )}
            </div>
          )}

          {/* Table */}
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 border-b border-slate-200/70 dark:border-night-border">
                  <tr>
                    <th className="py-3 px-3 w-8"></th>
                    <th className="py-3 px-3 font-medium">Echipament / Serie</th>
                    <th className="py-3 px-3 font-medium">Gestiune</th>
                    <th className="py-3 px-3 font-medium">Cod HG 2139 / DNF</th>
                    <th className="py-3 px-3 font-medium">PIF / Expirare</th>
                    <th className="py-3 px-3 font-medium">Amortizare (%)</th>
                    <th className="py-3 px-3 font-medium text-right">Val. inventar</th>
                    <th className="py-3 px-3 font-medium text-right">Val. rămasă</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                  {loading ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">
                        Se calculează amortizarea liniară (OG nr. 81/2003)...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">
                        Nu există echipamente pentru filtrele selectate.
                      </td>
                    </tr>
                  ) : (
                    items.map((it) => (
                      <tr key={it.item_key} className="hover:bg-slate-50/60 dark:hover:bg-night-surface/50">
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox"
                            disabled={it.has_open_disposal}
                            checked={selectedKeys.has(it.item_key)}
                            onChange={() => toggleSelect(it.item_key)}
                            className="w-4 h-4 rounded accent-rose-600 cursor-pointer disabled:opacity-30"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-800 dark:text-slate-100">{it.product_name}</div>
                          <div className="font-mono text-[10px] text-slate-400">
                            {it.source_type === 'serial'
                              ? `SN: ${it.serial_number} · Inv: ${it.inventory_number || '-'}`
                              : `Lot ${it.quantity} ${it.unit} · ${it.barcode}`}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {it.warehouse_code ? `${it.warehouse_code} · ${it.warehouse_name}` : 'Neasignat'}
                          {it.person_name && (
                            <div className="text-[10px] text-sky-600 dark:text-sky-400">{it.person_name}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {it.classification_code ? (
                            <div>
                              <span className="badge-peach font-mono text-[10px]">
                                {it.classification_code} · {it.depreciation_years} ani
                              </span>
                              <div className="text-[10px] text-slate-400 truncate max-w-[190px]" title={it.nomenclature_name}>
                                {it.nomenclature_name}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">Fără cod</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">
                          <div>PIF: {it.commissioning_date || '-'}</div>
                          <div className={it.status === 'eligibil_casare' ? 'text-rose-600 font-semibold' : 'text-slate-400'}>
                            Exp: {it.depreciation_end_date || '-'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 min-w-[130px]">
                          <div className="flex items-center justify-between text-[10px] mb-1">
                            <span className="font-mono font-semibold">{it.depreciation_percent}%</span>
                            <span className="text-slate-400">
                              {it.months_overdue > 0
                                ? `+${it.months_overdue} luni depășire`
                                : `${it.months_remaining} luni rămase`}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                it.status === 'eligibil_casare'
                                  ? 'bg-rose-500'
                                  : it.status === 'aproape_amortizat'
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                              }`}
                              style={{ width: `${Math.min(100, it.depreciation_percent)}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {it.inventory_value.toLocaleString('ro-RO', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold">
                          {it.remaining_value.toLocaleString('ro-RO', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {statusBadge(it.status)}
                          {it.has_open_disposal && (
                            <div className="text-[10px] text-amber-600 mt-0.5 flex items-center gap-1">
                              <Clock className="w-3 h-3" /> Propunere activă
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Sub-vedere 2: Nomenclator oficial HG nr. 2139/2004 */
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setNomGroup(nomGroup === String(g) ? '' : String(g))}
                className={`card p-3.5 text-left transition ${
                  nomGroup === String(g) ? 'ring-2 ring-sky-500 bg-sky-50/40 dark:bg-sky-950/20' : ''
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">{GROUP_LABELS[g]}</div>
                <div className="text-xl font-bold font-mono mt-1 text-sky-700 dark:text-sky-300">
                  {nomCounts[g] || 0} <span className="text-xs font-normal text-slate-400">coduri</span>
                </div>
              </button>
            ))}
          </div>

          <div className="card p-3.5 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={nomSearch}
                onChange={(e) => setNomSearch(e.target.value)}
                placeholder="Caută în nomenclatorul HG 2139/2004 după cod (ex. 2.2.9, 3.2.2) sau denumire..."
                className="input-field pl-9 py-1.5 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setNomGroup('');
                setNomSearch('');
              }}
              className="btn-soft text-xs"
            >
              Toate ({nomTotal})
            </button>
            {canEditNom && (
              <button type="button" onClick={() => setShowAddNom((v) => !v)} className="btn-primary text-xs">
                <Plus className="w-3.5 h-3.5" /> Adaugă cod custom
              </button>
            )}
          </div>

          {showAddNom && canEditNom && (
            <form onSubmit={handleAddNom} className="card p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium mb-1">Cod *</label>
                <input
                  type="text"
                  required
                  value={newNom.code}
                  onChange={(e) => setNewNom({ ...newNom, code: e.target.value })}
                  placeholder="ex. M87.7"
                  className="input-field font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium mb-1">Grupă</label>
                <select
                  value={newNom.group_no}
                  onChange={(e) => setNewNom({ ...newNom, group_no: Number(e.target.value) })}
                  className="input-field text-xs"
                >
                  <option value={1}>Grupa 1</option>
                  <option value={2}>Grupa 2</option>
                  <option value={3}>Grupa 3</option>
                  <option value={4}>Grupa 4 (M.87)</option>
                </select>
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-medium mb-1">Denumire echipament / mijloc fix *</label>
                <input
                  type="text"
                  required
                  value={newNom.name}
                  onChange={(e) => setNewNom({ ...newNom, name: e.target.value })}
                  className="input-field text-xs"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="block text-[11px] font-medium mb-1">Min</label>
                <input
                  type="number"
                  min="1"
                  value={newNom.min_years}
                  onChange={(e) => setNewNom({ ...newNom, min_years: Number(e.target.value) })}
                  className="input-field font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="block text-[11px] font-medium mb-1">Max</label>
                <input
                  type="number"
                  min="1"
                  value={newNom.max_years}
                  onChange={(e) => setNewNom({ ...newNom, max_years: Number(e.target.value) })}
                  className="input-field font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <button type="submit" className="btn-primary w-full text-xs">
                  Salvează cod
                </button>
              </div>
            </form>
          )}

          <div className="card overflow-hidden">
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-night-surface text-slate-500 border-b border-slate-200/70 dark:border-night-border sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Cod</th>
                    <th className="py-2.5 px-3 font-medium">Grupă</th>
                    <th className="py-2.5 px-3 font-medium">Denumire mijloc fix / echipament</th>
                    <th className="py-2.5 px-3 font-medium text-center">DNF (ani)</th>
                    <th className="py-2.5 px-3 font-medium text-center">Implicit</th>
                    <th className="py-2.5 px-3 font-medium">Normă</th>
                    <th className="py-2.5 px-3 text-right">Acțiuni</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                  {nomLoading ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Se încarcă nomenclatorul HG nr. 2139/2004...
                      </td>
                    </tr>
                  ) : (
                    nomItems.map((n) => (
                      <tr key={n.id} className="hover:bg-slate-50/60 dark:hover:bg-night-surface/50">
                        <td className="py-2 px-3 font-mono font-semibold text-sky-700 dark:text-sky-300">{n.code}</td>
                        <td className="py-2 px-3 whitespace-nowrap">Gr. {n.group_no}</td>
                        <td className="py-2 px-3">{n.name}</td>
                        <td className="py-2 px-3 text-center font-mono whitespace-nowrap">
                          {n.min_years === n.max_years ? `${n.min_years} ani` : `${n.min_years} la ${n.max_years} ani`}
                        </td>
                        <td className="py-2 px-3 text-center font-mono font-semibold">{n.default_years} ani</td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span className={n.is_custom ? 'badge-lavender text-[10px]' : 'badge-slate text-[10px]'}>
                            {n.source_norm}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right">
                          {n.is_custom === 1 && user?.role === 'administrator' && (
                            <button
                              type="button"
                              onClick={() => handleDeleteNom(n.id)}
                              className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                              title="Șterge cod custom"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
      )}
    </div>
  );
};
