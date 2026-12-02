import React, { useEffect, useState } from 'react';
import {
  X,
  FileSpreadsheet,
  Upload,
  Plus,
  Trash2,
  Printer,
  Download,
  CheckCircle2,
  AlertCircle,
  FileText,
} from 'lucide-react';
import { apiFetch, downloadFile } from '../api/client';
import { Person, Product, Warehouse } from '../types';
import { useAuth } from '../context/AuthContext';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface DocumentTransferModalProps {
  warehouses: Warehouse[];
  onClose: () => void;
  onExecuted: () => void;
}

type DocType = 'TRANSFER' | 'BPTR' | 'PREDARE_PRIMIRE' | 'BON_CONSUM' | 'NIR';

interface DraftLine {
  product_id: number;
  barcode: string;
  product_name: string;
  unit: string;
  unit_price: number;
  quantity: number;
  available_stock?: number | null;
  inventory_number: string;
  shelf_location: string;
  notes: string;
  valid?: boolean;
  errors?: string[];
}

interface ExecutedDoc {
  document_no: string;
  doc_type: string;
  doc_title: string;
  executed_at: string;
  executed_by: string;
  from_warehouse?: { code: string; name: string; manager_name?: string } | null;
  to_warehouse?: { code: string; name: string; manager_name?: string } | null;
  to_person?: { full_name: string; department?: string; employee_code?: string } | null;
  notes: string;
  total_value: number;
  items: Array<{
    barcode: string;
    product_name: string;
    unit: string;
    unit_price: number;
    quantity: number;
    line_total: number;
    inventory_number?: string;
    notes?: string;
  }>;
}

const DOC_OPTIONS: Array<{ value: DocType; label: string; desc: string }> = [
  { value: 'BPTR', label: 'Bon de predare, transfer, restituire (BPTR)', desc: 'Transfer oficial între două gestiuni (cod 14-3-3A).' },
  { value: 'TRANSFER', label: 'Bon de transfer între gestiuni', desc: 'Mutare stoc între gestiuni/magazii ale unității.' },
  { value: 'PREDARE_PRIMIRE', label: 'Bon / Proces-verbal de predare-primire', desc: 'Predare către altă gestiune sau nominal către o persoană.' },
  { value: 'BON_CONSUM', label: 'Bon de consum (ieșire stoc)', desc: 'Eliberare materiale în consum din gestiunea sursă.' },
  { value: 'NIR', label: 'Notă de intrare-recepție (NIR)', desc: 'Recepție materiale noi în gestiunea destinație.' },
];

export const DocumentTransferModal: React.FC<DocumentTransferModalProps> = ({
  warehouses,
  onClose,
  onExecuted,
}) => {
  const { settings } = useAuth();
  useEscapeKey(onClose);

  const [mode, setMode] = useState<'manual' | 'file'>('file');
  const [docType, setDocType] = useState<DocType>('BPTR');
  const [fromWhId, setFromWhId] = useState<string>(warehouses[0] ? String(warehouses[0].id) : '');
  const [toWhId, setToWhId] = useState<string>(warehouses[1] ? String(warehouses[1].id) : '');
  const [ppTargetType, setPpTargetType] = useState<'warehouse' | 'person'>('warehouse');
  const [toPersonId, setToPersonId] = useState<string>('');
  const [docNo, setDocNo] = useState('');
  const [notes, setNotes] = useState('');
  const [countersignedBy, setCountersignedBy] = useState('');
  const [sourceFilename, setSourceFilename] = useState('');

  const [products, setProducts] = useState<Product[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);
  const [selectedProdId, setSelectedProdId] = useState<string>('');
  const [addQty, setAddQty] = useState<string>('1');
  const [addInvNo, setAddInvNo] = useState<string>('');

  const [lines, setLines] = useState<DraftLine[]>([]);
  const [parsing, setParsing] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [executedDoc, setExecutedDoc] = useState<ExecutedDoc | null>(null);

  useEffect(() => {
    apiFetch<{ products: Product[] }>('/api/products')
      .then((res) => {
        setProducts(res.products || []);
        if (res.products?.[0]) setSelectedProdId(String(res.products[0].id));
      })
      .catch(() => {});
    apiFetch<{ persons: Person[] }>('/api/persons')
      .then((res) => {
        setPersons(res.persons || []);
        if (res.persons?.[0]) setToPersonId(String(res.persons[0].id));
      })
      .catch(() => {});
  }, []);

  const needsFromWh = docType !== 'NIR';
  const needsToWh =
    docType === 'TRANSFER' ||
    docType === 'BPTR' ||
    docType === 'NIR' ||
    (docType === 'PREDARE_PRIMIRE' && ppTargetType === 'warehouse');
  const needsToPerson = docType === 'PREDARE_PRIMIRE' && ppTargetType === 'person';

  const handleDownloadTemplate = (includeStock: boolean) => {
    const qs = new URLSearchParams({ doc_type: docType });
    if (includeStock && fromWhId) {
      qs.set('warehouse_id', fromWhId);
      qs.set('include_stock', '1');
    }
    downloadFile(
      `/api/stock/documents/template?${qs.toString()}`,
      `sablon_${docType.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.xlsx`
    ).catch((e) => setError(e.message));
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setParsing(true);
    setSourceFilename(file.name);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = String(reader.result || '');
          resolve(res.includes(',') ? res.split(',')[1] : res);
        };
        reader.onerror = () => reject(new Error('Nu s-a putut citi fișierul selectat.'));
        reader.readAsDataURL(file);
      });

      const parsed = await apiFetch<{
        detected_doc_type?: DocType | null;
        rows: DraftLine[];
        valid_count: number;
        error_count: number;
      }>('/api/stock/documents/parse-file', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          content_base64: base64,
          from_warehouse_id: needsFromWh && fromWhId ? Number(fromWhId) : null,
        }),
      });

      if (parsed.detected_doc_type) setDocType(parsed.detected_doc_type);
      setLines(parsed.rows || []);
      if ((parsed.rows || []).length === 0) {
        setError('Fișierul nu conține poziții de produse valide.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Eroare la analizarea fișierului.');
    } finally {
      setParsing(false);
      e.target.value = '';
    }
  };

  const handleAddManualLine = () => {
    const prod = products.find((p) => String(p.id) === selectedProdId);
    const qty = Number(addQty);
    if (!prod || !Number.isFinite(qty) || qty <= 0) return;
    const avail = needsFromWh && fromWhId
      ? prod.stocks.find((s) => String(s.warehouse_id) === fromWhId)?.quantity ?? 0
      : null;

    setLines((prev) => [
      ...prev,
      {
        product_id: prod.id,
        barcode: prod.barcode,
        product_name: prod.name,
        unit: prod.unit,
        unit_price: prod.unit_price,
        quantity: qty,
        available_stock: avail,
        inventory_number: addInvNo.trim(),
        shelf_location: '',
        notes: '',
        valid: avail === null || qty <= avail,
        errors: avail !== null && qty > avail ? [`Stoc disponibil: ${avail}`] : [],
      },
    ]);
    setAddQty('1');
    setAddInvNo('');
  };

  const handleExecute = async () => {
    setError(null);
    const validLines = lines.filter((l) => l.product_id && l.quantity > 0);
    if (validLines.length === 0) {
      setError('Adăugați sau importați cel puțin un produs valid.');
      return;
    }

    setExecuting(true);
    try {
      const res = await apiFetch<{ document: ExecutedDoc; message: string }>('/api/stock/documents/execute', {
        method: 'POST',
        body: JSON.stringify({
          doc_type: docType,
          from_warehouse_id: needsFromWh && fromWhId ? Number(fromWhId) : null,
          to_warehouse_id: needsToWh && toWhId ? Number(toWhId) : null,
          to_person_id: needsToPerson && toPersonId ? Number(toPersonId) : null,
          document_no: docNo.trim(),
          notes: notes.trim(),
          countersigned_by: countersignedBy.trim(),
          source_filename: sourceFilename,
          items: validLines.map((l) => ({
            product_id: l.product_id,
            quantity: Number(l.quantity),
            inventory_number: l.inventory_number || '',
            shelf_location: l.shelf_location || '',
            notes: l.notes || '',
          })),
        }),
      });
      setExecutedDoc(res.document);
      onExecuted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Eroare la executarea documentului.');
    } finally {
      setExecuting(false);
    }
  };

  const printExecutedDocument = (doc: ExecutedDoc) => {
    const echelon = settings.doc_header_echelon || 'MINISTERUL APĂRĂRII NAȚIONALE';
    const unitName = settings.institution_name || 'Unitatea Militară';
    const win = window.open('', '_blank', 'width=900,height=740');
    if (!win) return;
    const rowsHtml = doc.items
      .map(
        (it, i) => `<tr>
          <td style="text-align:center;">${i + 1}</td>
          <td>${it.barcode}</td>
          <td>${it.product_name}${it.inventory_number ? ` (Nr. inv: ${it.inventory_number})` : ''}</td>
          <td style="text-align:center;">${it.unit}</td>
          <td style="text-align:right;">${it.quantity}</td>
          <td style="text-align:right;">${Number(it.unit_price).toFixed(2)}</td>
          <td style="text-align:right;">${Number(it.line_total).toFixed(2)}</td>
        </tr>`
      )
      .join('');
    win.document.write(`<!doctype html><html lang="ro"><head><meta charset="utf-8"/><title>${doc.doc_title} ${doc.document_no}</title>
<style>
body{font-family:"Times New Roman",serif;padding:28px;color:#111;font-size:13px;}
h1{font-size:16px;text-align:center;margin:10px 0 4px;}
.sub{text-align:center;font-size:12px;margin-bottom:14px;}
.meta{display:flex;justify-content:space-between;margin-bottom:10px;font-size:12px;}
table{width:100%;border-collapse:collapse;margin-top:10px;}
th,td{border:1px solid #222;padding:6px 8px;}
th{background:#f1f5f9;}
.signs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:38px;text-align:center;}
@media print{button{display:none!important;}}
</style></head><body>
<div class="meta"><div><strong>${echelon}</strong><br/>${unitName}</div><div style="text-align:right;">Data: ${doc.executed_at.slice(0, 10)}<br/>Operator: ${doc.executed_by}</div></div>
<h1>${doc.doc_title}</h1>
<div class="sub">Document nr. <strong>${doc.document_no}</strong></div>
<p><strong>Predător / Sursă:</strong> ${doc.from_warehouse ? `${doc.from_warehouse.code} ${doc.from_warehouse.name}` : 'Extern'} &nbsp; | &nbsp; <strong>Primitor / Destinație:</strong> ${doc.to_person ? `${doc.to_person.full_name} (${doc.to_person.department || 'Personal'})` : doc.to_warehouse ? `${doc.to_warehouse.code} ${doc.to_warehouse.name}` : 'Consum unitate'}</p>
<table>
  <thead><tr><th>Nr. crt.</th><th>Cod bare</th><th>Denumirea bunului material</th><th>U.M.</th><th>Cantitate</th><th>Preț unitar</th><th>Valoare (RON)</th></tr></thead>
  <tbody>${rowsHtml}</tbody>
  <tfoot><tr><th colspan="6" style="text-align:right;">TOTAL VALOARE (RON)</th><th style="text-align:right;">${doc.total_value.toFixed(2)}</th></tr></tfoot>
</table>
${doc.notes ? `<p style="margin-top:10px;"><strong>Observații:</strong> ${doc.notes}</p>` : ''}
<div class="signs"><div><strong>Am predat,</strong><br/><br/>...........................</div><div><strong>Am primit,</strong><br/><br/>...........................</div><div><strong>Vizat contabilitate / logistică,</strong><br/><br/>...........................</div></div>
<div style="margin-top:20px;text-align:center;"><button onclick="window.print()" style="padding:8px 18px;cursor:pointer;">Tipărește A4</button></div>
</body></html>`);
    win.document.close();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="card w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-night-border">
          <div>
            <h3 className="text-base font-semibold flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-sky-600" /> Transfer și operațiuni prin documente / fișiere
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Execută atomic Bonuri de transfer, BPTR, Procese-verbale de predare-primire, Bonuri de consum sau NIR direct din fișiere Excel/CSV ori multi-articol.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {executedDoc ? (
            <div className="space-y-4">
              <div className="rounded-xl p-4 bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Document executat cu succes: {executedDoc.document_no}
                  </div>
                  <div className="text-emerald-700 dark:text-emerald-300">
                    {executedDoc.doc_title} · {executedDoc.items.length} poziții · Valoare totală{' '}
                    <strong>{executedDoc.total_value.toFixed(2)} RON</strong>.
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => printExecutedDocument(executedDoc)}
                  className="btn-primary text-xs"
                >
                  <Printer className="w-4 h-4" /> Tipărește document A4 (M.256/2024)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `/api/stock/documents/export-xlsx?document_no=${encodeURIComponent(executedDoc.document_no)}`,
                      `document_${executedDoc.document_no}.xlsx`
                    )
                  }
                  className="btn-pastel-mint text-xs"
                >
                  <Download className="w-4 h-4" /> Descarcă fișier Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExecutedDoc(null);
                    setLines([]);
                    setDocNo('');
                    setSourceFilename('');
                  }}
                  className="btn-soft text-xs ml-auto"
                >
                  Document nou
                </button>
              </div>
            </div>
          ) : (
            <>
              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-4 py-3 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" /> {error}
                </div>
              )}

              {/* Tip document și mod operare */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7">
                  <label className="block text-xs font-medium mb-1">Tip document oficial</label>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as DocType)}
                    className="input-field text-xs"
                  >
                    {DOC_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {DOC_OPTIONS.find((o) => o.value === docType)?.desc}
                  </div>
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium mb-1">Mod completare poziții</label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-night-surface">
                    <button
                      type="button"
                      onClick={() => setMode('file')}
                      className={`py-1.5 px-2 rounded-lg text-xs font-medium transition ${
                        mode === 'file'
                          ? 'bg-white dark:bg-night-card text-sky-700 dark:text-sky-300 shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      Import fișier (.xlsx/.csv)
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('manual')}
                      className={`py-1.5 px-2 rounded-lg text-xs font-medium transition ${
                        mode === 'manual'
                          ? 'bg-white dark:bg-night-card text-sky-700 dark:text-sky-300 shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      Selecție manuală
                    </button>
                  </div>
                </div>
              </div>

              {/* Gestiuni / Persoană / Nr document */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {needsFromWh && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Gestiune predătoare (sursă) *</label>
                    <select
                      value={fromWhId}
                      onChange={(e) => setFromWhId(e.target.value)}
                      className="input-field text-xs"
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={String(w.id)}>
                          {w.code} · {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {docType === 'PREDARE_PRIMIRE' && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Destinatar predare-primire</label>
                    <select
                      value={ppTargetType}
                      onChange={(e) => setPpTargetType(e.target.value as 'warehouse' | 'person')}
                      className="input-field text-xs"
                    >
                      <option value="warehouse">Altă gestiune</option>
                      <option value="person">Persoană nominală (fișă individuală)</option>
                    </select>
                  </div>
                )}

                {needsToWh && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Gestiune primitoare (destinație) *</label>
                    <select
                      value={toWhId}
                      onChange={(e) => setToWhId(e.target.value)}
                      className="input-field text-xs"
                    >
                      <option value="">Selectează gestiunea...</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={String(w.id)}>
                          {w.code} · {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {needsToPerson && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Persoană primitoare *</label>
                    <select
                      value={toPersonId}
                      onChange={(e) => setToPersonId(e.target.value)}
                      className="input-field text-xs"
                    >
                      <option value="">Selectează persoana...</option>
                      {persons.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.full_name} {p.department ? `(${p.department})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium mb-1">Nr. document (gol = auto-secvențial)</label>
                  <input
                    type="text"
                    value={docNo}
                    onChange={(e) => setDocNo(e.target.value)}
                    placeholder="Auto ex. BPTR-2026-CIS-0001"
                    className="input-field font-mono text-xs"
                  />
                </div>
              </div>

              {/* Zona import fișier sau adăugare manuală */}
              {mode === 'file' ? (
                <div className="p-4 rounded-xl bg-sky-50/50 dark:bg-sky-950/20 border border-sky-200/80 dark:border-sky-900/60 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
                      <Upload className="w-4 h-4" /> Încarcă fișier Bon de transfer / BPTR / Predare-primire (.xlsx sau .csv)
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDownloadTemplate(false)}
                        className="btn-soft py-1 px-2.5 text-[11px]"
                      >
                        <Download className="w-3 h-3" /> Șablon gol (.xlsx)
                      </button>
                      {needsFromWh && fromWhId && (
                        <button
                          type="button"
                          onClick={() => handleDownloadTemplate(true)}
                          className="btn-soft py-1 px-2.5 text-[11px]"
                        >
                          <FileText className="w-3 h-3" /> Șablon cu stocul gestiunii (.xlsx)
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="btn-primary text-xs cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {parsing ? 'Se analizează fișierul...' : 'Alege fișier .xlsx / .csv'}
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        onChange={handleFileSelected}
                        className="hidden"
                      />
                    </label>
                    {sourceFilename && (
                      <span className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                        Fișier încărcat: {sourceFilename}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/80 dark:border-night-border grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-medium mb-1">Produs din catalog</label>
                    <select
                      value={selectedProdId}
                      onChange={(e) => setSelectedProdId(e.target.value)}
                      className="input-field text-xs"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.barcode} · {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium mb-1">Cantitate</label>
                    <input
                      type="number"
                      min="0.01"
                      step="any"
                      value={addQty}
                      onChange={(e) => setAddQty(e.target.value)}
                      className="input-field font-mono text-xs"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium mb-1">Nr. inventar (opțional)</label>
                    <input
                      type="text"
                      value={addInvNo}
                      onChange={(e) => setAddInvNo(e.target.value)}
                      placeholder="ex. INV-2026-01"
                      className="input-field font-mono text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button type="button" onClick={handleAddManualLine} className="btn-pastel-mint w-full text-xs">
                      <Plus className="w-3.5 h-3.5" /> Adaugă
                    </button>
                  </div>
                </div>
              )}

              {/* Tabel poziții din document */}
              <div className="border border-slate-200/80 dark:border-night-border rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-night-surface text-slate-500 border-b border-slate-200/70 dark:border-night-border">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Cod bare</th>
                        <th className="py-2.5 px-3 font-medium">Produs</th>
                        <th className="py-2.5 px-3 font-medium text-right">Cantitate</th>
                        <th className="py-2.5 px-3 font-medium text-right">Disponibil</th>
                        <th className="py-2.5 px-3 font-medium">Validare</th>
                        <th className="py-2.5 px-3 text-right">Șterge</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                      {lines.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-slate-400">
                            Nicio poziție adăugată încă. Încarcă un fișier .xlsx/.csv sau adaugă produse manual.
                          </td>
                        </tr>
                      ) : (
                        lines.map((l, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 font-mono text-[11px]">{l.barcode}</td>
                            <td className="py-2 px-3 font-medium">{l.product_name}</td>
                            <td className="py-2 px-3 text-right">
                              <input
                                type="number"
                                min="0.01"
                                step="any"
                                value={l.quantity}
                                onChange={(e) => {
                                  const q = Number(e.target.value);
                                  setLines((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, quantity: q } : x))
                                  );
                                }}
                                className="input-field py-1 w-20 text-right font-mono text-xs inline-block"
                              />
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-slate-500">
                              {l.available_stock !== null && l.available_stock !== undefined ? l.available_stock : '/'}
                            </td>
                            <td className="py-2 px-3">
                              {l.errors && l.errors.length > 0 ? (
                                <span className="badge-rose text-[10px]">{l.errors[0]}</span>
                              ) : (
                                <span className="badge-mint text-[10px]">Valid</span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                                className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Observații document</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="ex. Transfer echipamente conform ordinului de zi..."
                    className="input-field text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Contrasemnătură predare-primire (doar dacă gestiunea este în predare M.25)</label>
                  <input
                    type="text"
                    value={countersignedBy}
                    onChange={(e) => setCountersignedBy(e.target.value)}
                    placeholder="Numele primitorului (opțional)"
                    className="input-field text-xs"
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {!executedDoc && (
          <div className="px-6 py-4 border-t border-slate-200/80 dark:border-night-border flex items-center justify-between gap-2">
            <div className="text-xs text-slate-500">
              {lines.length} {lines.length === 1 ? 'poziție pregătită' : 'poziții pregătite'}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} className="btn-soft text-xs">
                Închide
              </button>
              <button
                type="button"
                disabled={executing || lines.length === 0}
                onClick={handleExecute}
                className="btn-primary text-xs"
              >
                {executing ? 'Se execută...' : 'Execută documentul în stoc'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
