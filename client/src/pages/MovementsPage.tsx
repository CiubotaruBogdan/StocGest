import React, { useEffect, useState, useCallback } from 'react';
import {
  Download,
  Search,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  ClipboardCheck,
  Printer,
  RotateCcw,
  BookOpen,
  BookmarkCheck,
  X,
  AlertCircle,
  FileSpreadsheet,
} from 'lucide-react';
import { apiFetch, downloadFile } from '../api/client';
import { Product, StockMovement, Warehouse, WarehouseCardBar } from '../types';
import { useAuth } from '../context/AuthContext';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { DocumentTransferModal } from '../components/DocumentTransferModal';

interface MovementsPageProps {
  warehouses: Warehouse[];
}

interface FisaMagazieData {
  product: { id: number; barcode: string; name: string; unit: string; unit_price: number; nato_class?: string };
  warehouse: { id: number; code: string; name: string; manager_name: string };
  current_stock: { quantity: number; shelf_location: string; min_quantity: number };
  entries: Array<StockMovement & { qty_in: number; qty_out: number; running_balance: number }>;
  bars: WarehouseCardBar[];
}

export const MovementsPage: React.FC<MovementsPageProps> = ({ warehouses }) => {
  const { settings, canManageStock } = useAuth();
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [moveType, setMoveType] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [docTransferOpen, setDocTransferOpen] = useState(false);

  // Storno modal state
  const [stornoTarget, setStornoTarget] = useState<StockMovement | null>(null);
  const [stornoReason, setStornoReason] = useState('');
  const [stornoDocNo, setStornoDocNo] = useState('');
  const [stornoSubmitted, setStornoSubmitted] = useState(false);
  const [stornoSaving, setStornoSaving] = useState(false);
  const [stornoError, setStornoError] = useState<string | null>(null);

  // Fișa de magazie (cod 14-3-8) modal state
  const [cardOpen, setCardOpen] = useState(false);
  const [productsList, setProductsList] = useState<Product[]>([]);
  const [cardWhId, setCardWhId] = useState<number>(warehouses[0]?.id || 0);
  const [cardProdId, setCardProdId] = useState<number>(0);
  const [cardData, setCardData] = useState<FisaMagazieData | null>(null);
  const [cardLoading, setCardLoading] = useState(false);
  const [barOzu, setBarOzu] = useState('');
  const [barMember, setBarMember] = useState('');
  const [barNotes, setBarNotes] = useState('');
  const [barSaving, setBarSaving] = useState(false);
  const [barError, setBarError] = useState<string | null>(null);

  useEscapeKey(() => {
    if (stornoTarget) setStornoTarget(null);
    else if (cardOpen) setCardOpen(false);
  }, Boolean(stornoTarget || cardOpen));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (warehouseId) qs.set('warehouse_id', warehouseId);
      if (moveType) qs.set('movement_type', moveType);
      if (search.trim()) qs.set('search', search.trim());
      qs.set('limit', '200');
      const data = await apiFetch<{ movements: StockMovement[] }>(`/api/stock/movements?${qs.toString()}`);
      setMovements(data.movements);
    } catch {
      setMovements([]);
    } finally {
      setLoading(false);
    }
  }, [warehouseId, moveType, search]);

  useEffect(() => {
    load();
  }, [load]);

  const loadFisaMagazie = useCallback(async (pid: number, wid: number) => {
    if (!pid || !wid) {
      setCardData(null);
      return;
    }
    setCardLoading(true);
    setBarError(null);
    try {
      const res = await apiFetch<FisaMagazieData>(
        `/api/stock/fisa-magazie?product_id=${pid}&warehouse_id=${wid}`
      );
      setCardData(res);
    } catch (e) {
      setCardData(null);
      setBarError(e instanceof Error ? e.message : 'Eroare la încărcarea Fișei de magazie.');
    } finally {
      setCardLoading(false);
    }
  }, []);

  const openFisaMagazie = async (presetProductId?: number, presetWarehouseId?: number) => {
    setCardOpen(true);
    setBarError(null);
    let prods = productsList;
    if (prods.length === 0) {
      try {
        const res = await apiFetch<{ products: Product[] }>('/api/products');
        prods = res.products;
        setProductsList(prods);
      } catch {
        prods = [];
      }
    }
    const targetWh = presetWarehouseId || cardWhId || warehouses[0]?.id || 0;
    const targetProd = presetProductId || cardProdId || prods[0]?.id || 0;
    setCardWhId(targetWh);
    setCardProdId(targetProd);
    if (targetProd && targetWh) {
      loadFisaMagazie(targetProd, targetWh);
    }
  };

  const handleStornoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stornoTarget) return;
    setStornoSubmitted(true);
    setStornoError(null);
    if (!stornoReason.trim() || stornoReason.trim().length < 3) {
      setStornoError('Specificați motivul oficial al stornării (minim 3 caractere).');
      return;
    }
    setStornoSaving(true);
    try {
      const res = await apiFetch<{ message: string; document_no: string }>(
        `/api/stock/movements/${stornoTarget.id}/storno`,
        {
          method: 'POST',
          body: JSON.stringify({
            reason: stornoReason.trim(),
            document_no: stornoDocNo.trim() || undefined,
          }),
        }
      );
      setNotice(res.message);
      setStornoTarget(null);
      setStornoReason('');
      setStornoDocNo('');
      setStornoSubmitted(false);
      await load();
    } catch (err) {
      setStornoError(err instanceof Error ? err.message : 'Eroare la stornarea mișcării.');
    } finally {
      setStornoSaving(false);
    }
  };

  const handleBarCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardData) return;
    setBarError(null);
    setBarSaving(true);
    try {
      await apiFetch('/api/stock/fisa-magazie/barare', {
        method: 'POST',
        body: JSON.stringify({
          product_id: cardData.product.id,
          warehouse_id: cardData.warehouse.id,
          ozu_number: barOzu.trim(),
          commission_member: barMember.trim(),
          notes: barNotes.trim(),
        }),
      });
      setBarOzu('');
      setBarMember('');
      setBarNotes('');
      await loadFisaMagazie(cardData.product.id, cardData.warehouse.id);
    } catch (err) {
      setBarError(err instanceof Error ? err.message : 'Eroare la bararea Fișei de magazie.');
    } finally {
      setBarSaving(false);
    }
  };

  const badge = (m: StockMovement) => {
    if (m.storno_of_movement_id) {
      return (
        <span className="badge-rose">
          <RotateCcw className="w-3 h-3" /> Stornare #{m.storno_of_movement_id}
        </span>
      );
    }
    const t = m.movement_type;
    if (t === 'IN')
      return (
        <span className="badge-mint">
          <ArrowDownLeft className="w-3 h-3" /> Intrare
        </span>
      );
    if (t === 'OUT')
      return (
        <span className="badge-rose">
          <ArrowUpRight className="w-3 h-3" /> Ieșire
        </span>
      );
    if (t === 'TRANSFER')
      return (
        <span className="badge-lavender">
          <ArrowLeftRight className="w-3 h-3" /> Transfer
        </span>
      );
    return (
      <span className="badge-peach">
        <ClipboardCheck className="w-3 h-3" /> Inventar
      </span>
    );
  };

  const printPrimaryDocument = (m: StockMovement) => {
    const docTitles: Record<StockMovement['movement_type'], { title: string; code: string }> = {
      IN: { title: 'NOTĂ DE RECEPȚIE ȘI CONSTATARE DE DIFERENȚE (NIR)', code: 'Cod 14-3-1A / OMFP 2634/2015' },
      OUT: { title: 'BON DE CONSUM', code: 'Cod 14-3-4A / OMFP 2634/2015' },
      TRANSFER: { title: 'BON DE PREDARE, TRANSFER, RESTITUIRE (BPTR)', code: 'Cod 14-3-3A / OMFP 2634/2015' },
      ADJUST: { title: 'PROCES-VERBAL DE AJUSTARE INVENTAR', code: 'Norme Fi.-12 / M.256/2024' },
    };
    const meta = docTitles[m.movement_type];
    const echelon = settings.doc_header_echelon || 'MINISTERUL APĂRĂRII NAȚIONALE';
    const unitName = settings.institution_name || 'Unitatea Militară';
    const footerNote =
      settings.doc_footer_note || 'Document emis electronic prin platforma StocGest în conformitate cu normele MApN.';
    const totalVal = (Number(m.quantity || 0) * Number(m.unit_price || 0)).toFixed(2);
    const win = window.open('', '_blank', 'width=880,height=720');
    if (!win) return;
    win.document.write(`<!doctype html><html lang="ro"><head><meta charset="utf-8"/><title>${meta.title} ${m.document_no}</title>
<style>
body{font-family:"Times New Roman",serif;padding:28px;color:#111;font-size:13px;}
.echelon{font-size:11px;font-weight:bold;letter-spacing:0.4px;text-transform:uppercase;color:#333;}
h1{font-size:16px;text-align:center;margin:12px 0 4px;}
.sub{text-align:center;font-size:11px;color:#444;margin-bottom:16px;}
.meta{display:flex;justify-content:space-between;margin-bottom:14px;font-size:12px;}
.banner{background:#fff8db;border:1px solid #d4a72c;padding:6px 10px;font-weight:bold;text-align:center;margin-bottom:12px;}
.storno{background:#fde8e8;border:1px solid #c53030;color:#9b2c2c;padding:6px 10px;font-weight:bold;text-align:center;margin-bottom:12px;}
table{width:100%;border-collapse:collapse;margin-top:10px;}
th,td{border:1px solid #222;padding:7px 8px;text-align:left;}
th{background:#f0f3f8;text-align:center;}
.num{text-align:right;}
.signs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:38px;text-align:center;}
.foot{margin-top:30px;font-size:10px;color:#555;border-top:1px solid #ccc;padding-top:6px;text-align:center;}
@media print{button{display:none!important;}}
</style></head><body>
<div class="meta"><div><div class="echelon">${echelon}</div><strong>${unitName}</strong><br/>CUI: ${settings.institution_cui || 'N/A'}</div><div style="text-align:right;">${meta.code}<br/>Data: ${m.created_at.slice(0, 10)}</div></div>
<h1>${meta.title}</h1>
<div class="sub">Document nr. <strong>${m.document_no || m.id}</strong></div>
${m.storno_of_movement_id ? `<div class="storno">DOCUMENT DE STORNARE PENTRU MIȘCAREA #${m.storno_of_movement_id} (Jurnal imutabil)</div>` : ''}
${m.during_inventory ? `<div class="banner">${m.movement_type === 'IN' ? 'PRIMIT ÎN TIMPUL INVENTARIERII' : 'ELIBERAT ÎN TIMPUL INVENTARIERII'} (Fi.-12 art. 23 alin. 2)</div>` : ''}
<table>
<thead><tr><th>Nr. crt.</th><th>Cod bare</th><th>Denumirea bunului material</th><th>U.M.</th><th>Cantitate</th><th>Preț unitar (RON)</th><th>Valoare (RON)</th></tr></thead>
<tbody><tr><td style="text-align:center;">1</td><td>${m.product_barcode || ''}</td><td>${m.product_name || ''}</td><td style="text-align:center;">${m.product_unit || 'buc'}</td><td class="num">${m.quantity}</td><td class="num">${Number(m.unit_price || 0).toFixed(2)}</td><td class="num">${totalVal}</td></tr></tbody>
</table>
<p style="margin-top:12px;"><strong>Gestiune sursă:</strong> ${m.from_warehouse_name ? `${m.from_warehouse_code} ${m.from_warehouse_name}` : 'N/A'} &nbsp; | &nbsp; <strong>Gestiune destinație:</strong> ${m.to_warehouse_name ? `${m.to_warehouse_code} ${m.to_warehouse_name}` : 'N/A'}</p>
${m.countersigned_by ? `<p><strong>Contrasemnat în cadrul predării-primirii de:</strong> ${m.countersigned_by} (M.25/2012)</p>` : ''}
<p><strong>Observații:</strong> ${m.notes || 'Fără observații suplimentare.'}</p>
<div class="signs"><div><strong>Întocmit / Operator</strong><br/><br/>${m.user_name || 'Sistem'}</div><div><strong>Gestionar</strong><br/><br/>Semnătura: ...................</div><div><strong>${settings.doc_chief_accountant ? 'Contabil șef' : 'Primitor / Comisie'}</strong><br/><br/>${settings.doc_chief_accountant || 'Semnătura: ...................'}</div></div>
<div class="foot">${footerNote}</div>
<div style="margin-top:20px;text-align:center;"><button onclick="window.print()" style="padding:8px 18px;font-size:13px;cursor:pointer;">Tipărește document</button></div>
</body></html>`);
    win.document.close();
  };

  const printFisaMagazie = () => {
    if (!cardData) return;
    const echelon = settings.doc_header_echelon || 'MINISTERUL APĂRĂRII NAȚIONALE';
    const unitName = settings.institution_name || 'Unitatea Militară';
    const win = window.open('', '_blank', 'width=940,height=760');
    if (!win) return;
    const rowsHtml = cardData.entries
      .map(
        (e, idx) => `<tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td>${e.created_at.slice(0, 10)}</td>
          <td>${e.document_no || e.id}${e.storno_of_movement_id ? ' (STORNO)' : ''}</td>
          <td>${e.notes || e.movement_type}${e.countersigned_by ? ` [Contrasemnat: ${e.countersigned_by}]` : ''}</td>
          <td class="num">${e.qty_in ? e.qty_in : ''}</td>
          <td class="num">${e.qty_out ? e.qty_out : ''}</td>
          <td class="num"><strong>${e.running_balance}</strong></td>
        </tr>`
      )
      .join('');
    const barsHtml = cardData.bars
      .map(
        (b) => `<div class="bar-row"><strong>BARAT LA INVENTARIERE (${(b.created_at || '').slice(0, 10)})</strong> · ${b.ozu_number || 'OZU'} · Sold scriptic certificat: <strong>${b.barred_qty} ${cardData.product.unit}</strong> · Comisie: ${b.barred_by_name || 'Comisie inventariere'}${b.notes ? ` · ${b.notes}` : ''}</div>`
      )
      .join('');
    win.document.write(`<!doctype html><html lang="ro"><head><meta charset="utf-8"/><title>Fișă de magazie ${cardData.product.barcode}</title>
<style>
body{font-family:"Times New Roman",serif;padding:24px;color:#111;font-size:12px;}
h1{font-size:16px;text-align:center;margin:10px 0 4px;}
.meta{display:flex;justify-content:space-between;margin-bottom:10px;}
.info{border:1px solid #222;padding:8px 10px;margin-bottom:12px;display:grid;grid-template-columns:1fr 1fr;gap:6px;}
table{width:100%;border-collapse:collapse;}
th,td{border:1px solid #222;padding:6px 7px;text-align:left;}
th{background:#f0f3f8;text-align:center;}
.num{text-align:right;}
.bar-row{border:2px solid #b91c1c;background:#fef2f2;color:#7f1d1d;padding:6px 10px;margin:10px 0;font-size:11px;}
@media print{button{display:none!important;}}
</style></head><body>
<div class="meta"><div><strong>${echelon}</strong><br/>${unitName}</div><div style="text-align:right;">Cod 14-3-8 / Fi.-12 art. 20<br/>Data tipăririi: ${new Date().toISOString().slice(0, 10)}</div></div>
<h1>FIȘĂ DE MAGAZIE</h1>
<div class="info">
  <div><strong>Materialul:</strong> ${cardData.product.name} (${cardData.product.barcode})</div>
  <div><strong>Gestiunea:</strong> ${cardData.warehouse.code} · ${cardData.warehouse.name}</div>
  <div><strong>Unitate de măsură:</strong> ${cardData.product.unit} · <strong>Preț unitar:</strong> ${Number(cardData.product.unit_price || 0).toFixed(2)} RON</div>
  <div><strong>Gestionar:</strong> ${cardData.warehouse.manager_name || 'N/A'} · <strong>Locație raft:</strong> ${cardData.current_stock.shelf_location || 'N/A'}</div>
</div>
${barsHtml}
<table>
  <thead><tr><th>Nr. crt.</th><th>Data</th><th>Document nr.</th><th>Explicații / Operațiune</th><th>Intrări</th><th>Ieșiri</th><th>Stoc scriptic</th></tr></thead>
  <tbody>${rowsHtml || '<tr><td colspan="7" style="text-align:center;">Fără mișcări înregistrate pe această gestiune.</td></tr>'}</tbody>
</table>
<p style="margin-top:12px;"><strong>Stoc scriptic curent:</strong> ${cardData.current_stock.quantity} ${cardData.product.unit}</p>
<div style="margin-top:18px;text-align:center;"><button onclick="window.print()" style="padding:8px 18px;font-size:13px;cursor:pointer;">Tipărește Fișa de magazie</button></div>
</body></html>`);
    win.document.close();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Istoric mișcări stoc</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Jurnal imutabil de audit (NIR, bonuri de consum, BPTR, stornări) și Fișă de magazie cod 14-3-8.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageStock && (
            <button
              type="button"
              onClick={() => setDocTransferOpen(true)}
              className="btn-primary text-xs"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Transfer / Document & fișier
            </button>
          )}
          <button
            type="button"
            onClick={() => openFisaMagazie()}
            className="btn-soft text-xs"
          >
            <BookOpen className="w-3.5 h-3.5" /> Fișă de magazie (14-3-8)
          </button>
          <button
            onClick={() =>
              downloadFile(
                '/api/stock/movements/export/csv',
                `stocgest-miscari-${new Date().toISOString().slice(0, 10)}.csv`
              ).catch((e) => alert(e.message))
            }
            className="btn-soft text-xs"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl px-4 py-3 text-xs bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-[11px] underline">
            Închide
          </button>
        </div>
      )}

      <div className="card p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Caută după produs, cod bare, nr. document, observații..."
            className="input-field pl-9 py-1.5 text-xs"
          />
        </div>
        <select
          value={warehouseId}
          onChange={(e) => setWarehouseId(e.target.value)}
          className="input-field w-48 py-1.5 text-xs"
        >
          <option value="">Toate gestiunile</option>
          {warehouses.map((w) => (
            <option key={w.id} value={String(w.id)}>
              {w.code} · {w.name}
            </option>
          ))}
        </select>
        <select
          value={moveType}
          onChange={(e) => setMoveType(e.target.value)}
          className="input-field w-40 py-1.5 text-xs"
        >
          <option value="">Toate tipurile</option>
          <option value="IN">Intrări (NIR)</option>
          <option value="OUT">Ieșiri (Bon consum)</option>
          <option value="TRANSFER">Transferuri</option>
          <option value="ADJUST">Inventar / Ajustări</option>
        </select>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 dark:text-slate-400 border-b border-slate-200/70 dark:border-night-border">
              <tr>
                <th className="py-3 px-4 font-medium">Data & ora</th>
                <th className="py-3 px-4 font-medium">Tip</th>
                <th className="py-3 px-4 font-medium">Document</th>
                <th className="py-3 px-4 font-medium">Produs</th>
                <th className="py-3 px-4 font-medium">Gestiune</th>
                <th className="py-3 px-4 font-medium text-right">Cantitate</th>
                <th className="py-3 px-4 font-medium">Operator</th>
                <th className="py-3 px-4 font-medium">Observații</th>
                <th className="py-3 px-4 font-medium text-right">Acțiuni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-night-border">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    Se încarcă istoricul...
                  </td>
                </tr>
              ) : movements.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    Nu există mișcări pentru filtrele selectate.
                  </td>
                </tr>
              ) : (
                movements.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/60 dark:hover:bg-night-surface/50">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {m.created_at.slice(0, 16)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">{badge(m)}</td>
                    <td className="py-2.5 px-4 font-mono">
                      <div>{m.document_no || '/'}</div>
                      {Boolean(m.during_inventory) && (
                        <span className="badge-peach text-[10px] mt-0.5">În timpul inventarierii</span>
                      )}
                      {m.countersigned_by && (
                        <div className="text-[10px] text-sky-600 dark:text-sky-300 font-sans mt-0.5">
                          Contrasemnat: {m.countersigned_by}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium">{m.product_name}</div>
                      <div className="font-mono text-[10px] text-slate-400">{m.product_barcode}</div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {m.movement_type === 'TRANSFER'
                        ? `${m.from_warehouse_code} → ${m.to_warehouse_code}`
                        : m.to_warehouse_code || m.from_warehouse_code || '/'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold whitespace-nowrap">
                      {m.movement_type === 'OUT' ? '-' : m.movement_type === 'IN' ? '+' : ''}
                      {m.quantity} {m.product_unit}
                    </td>
                    <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                      {m.user_name || 'Sistem'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-500 max-w-[200px] truncate" title={m.notes}>
                      {m.notes || '/'}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            openFisaMagazie(
                              m.product_id,
                              m.to_warehouse_id || m.from_warehouse_id || warehouses[0]?.id
                            )
                          }
                          className="btn-soft py-1 px-2 text-[11px]"
                          title="Deschide Fișa de magazie pentru acest produs"
                        >
                          <BookOpen className="w-3.5 h-3.5" /> Fișă
                        </button>
                        <button
                          type="button"
                          onClick={() => printPrimaryDocument(m)}
                          className="btn-soft py-1 px-2 text-[11px]"
                          title="Tipărește document primar tipizat (NIR / BC / BPTR)"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {m.document_no && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadFile(
                                `/api/stock/documents/export-xlsx?document_no=${encodeURIComponent(m.document_no)}`,
                                `document_${m.document_no}.xlsx`
                              ).catch((e) => alert(e.message))
                            }
                            className="btn-soft py-1 px-2 text-[11px] text-emerald-700 dark:text-emerald-300"
                            title="Descarcă acest document în format Excel (.xlsx)"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canManageStock && !m.storno_of_movement_id && m.movement_type !== 'ADJUST' && (
                          <button
                            type="button"
                            onClick={() => {
                              setStornoTarget(m);
                              setStornoReason('');
                              setStornoDocNo('');
                              setStornoError(null);
                              setStornoSubmitted(false);
                            }}
                            className="btn-soft py-1 px-2 text-[11px] text-rose-600 dark:text-rose-300"
                            title="Stornează operațiunea prin mișcare inversă oficială"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Storno
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Stornare oficială */}
      {docTransferOpen && (
        <DocumentTransferModal
          warehouses={warehouses}
          onClose={() => setDocTransferOpen(false)}
          onExecuted={() => {
            setNotice('Documentul de transfer/operațiune a fost executat cu succes.');
            load();
          }}
        />
      )}

      {stornoTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <div>
                <h3 className="text-sm font-semibold">Stornare oficială mișcare #{stornoTarget.id}</h3>
                <p className="text-[11px] text-slate-500">
                  Jurnalul este imutabil: se creează o mișcare inversă cu document de stornare.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStornoTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleStornoSubmit} className="p-5 space-y-4" noValidate>
              <div className="rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border p-3 text-xs space-y-1">
                <div className="font-medium">{stornoTarget.product_name}</div>
                <div className="text-slate-500 font-mono">
                  Doc. original: {stornoTarget.document_no || `#${stornoTarget.id}`} · Cantitate: {stornoTarget.quantity}{' '}
                  {stornoTarget.product_unit}
                </div>
              </div>

              {stornoError && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" /> {stornoError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1">Nr. document stornare (opțional, se generează automat)</label>
                <input
                  type="text"
                  value={stornoDocNo}
                  onChange={(e) => setStornoDocNo(e.target.value)}
                  placeholder="Auto: ST-2026-0001"
                  className="input-field font-mono text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Motiv oficial stornare *</label>
                <textarea
                  rows={3}
                  value={stornoReason}
                  onChange={(e) => setStornoReason(e.target.value)}
                  placeholder="ex. Eroare cantitate introdusă pe NIR-UM-012; refacturare conform PV corecție."
                  className={`input-field text-xs ${stornoSubmitted && stornoReason.trim().length < 3 ? 'input-field-error' : ''}`}
                />
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setStornoTarget(null)} className="btn-soft text-xs">
                  Anulează
                </button>
                <button
                  type="submit"
                  disabled={stornoSaving}
                  className="btn-primary text-xs bg-rose-600 hover:bg-rose-700"
                >
                  {stornoSaving ? 'Se stornează...' : 'Confirmă stornarea'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Fișa de magazie (cod 14-3-8) + barare Fi.-12 art. 20 */}
      {cardOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <div>
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-sky-600" /> Fișă de magazie (cod 14-3-8)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Evidență analitică pe gestiune cu sold scriptic cumulativ și barare oficială la inventariere (Fi.-12 art. 20).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCardOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium mb-1">Gestiune</label>
                  <select
                    value={cardWhId}
                    onChange={(e) => {
                      const wid = Number(e.target.value);
                      setCardWhId(wid);
                      if (cardProdId && wid) loadFisaMagazie(cardProdId, wid);
                    }}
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
                  <label className="block text-xs font-medium mb-1">Produs / Bun material</label>
                  <select
                    value={cardProdId}
                    onChange={(e) => {
                      const pid = Number(e.target.value);
                      setCardProdId(pid);
                      if (pid && cardWhId) loadFisaMagazie(pid, cardWhId);
                    }}
                    className="input-field text-xs"
                  >
                    {productsList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.barcode} · {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!cardData}
                    onClick={printFisaMagazie}
                    className="btn-soft text-xs w-full sm:w-auto"
                  >
                    <Printer className="w-3.5 h-3.5" /> Tipărește Fișa 14-3-8
                  </button>
                </div>
              </div>

              {barError && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
                  {barError}
                </div>
              )}

              {cardLoading ? (
                <div className="py-10 text-center text-xs text-slate-400">Se încarcă Fișa de magazie...</div>
              ) : cardData ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
                      <div className="text-[10px] text-slate-400">Stoc scriptic curent</div>
                      <div className="text-base font-bold font-mono text-sky-700 dark:text-sky-300">
                        {cardData.current_stock.quantity} {cardData.product.unit}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
                      <div className="text-[10px] text-slate-400">Gestionar</div>
                      <div className="font-medium truncate">{cardData.warehouse.manager_name || 'N/A'}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
                      <div className="text-[10px] text-slate-400">Locație raft</div>
                      <div className="font-medium truncate">{cardData.current_stock.shelf_location || 'N/A'}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
                      <div className="text-[10px] text-slate-400">Barări inventariere</div>
                      <div className="font-semibold font-mono">{cardData.bars.length} vize Fi.-12</div>
                    </div>
                  </div>

                  {/* Barări existente */}
                  {cardData.bars.length > 0 && (
                    <div className="space-y-2">
                      {cardData.bars.map((b) => (
                        <div
                          key={b.id}
                          className="rounded-xl px-3.5 py-2.5 text-xs bg-rose-50/90 dark:bg-rose-950/35 border-2 border-rose-400/80 dark:border-rose-700 text-rose-900 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <span className="font-semibold">
                              BARAT LA INVENTARIERE ({(b.created_at || '').slice(0, 10)})
                            </span>{' '}
                            · {b.ozu_number || 'OZU'} · Sold certificat:{' '}
                            <strong className="font-mono">
                              {b.barred_qty} {cardData.product.unit}
                            </strong>
                          </div>
                          <div className="text-[11px] opacity-85">
                            Comisie: {b.barred_by_name || 'Comisie inventariere'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Formular barare Fi.-12 art. 20 */}
                  <form
                    onSubmit={handleBarCard}
                    className="rounded-xl p-3.5 bg-slate-50 dark:bg-night-surface border border-slate-200/80 dark:border-night-border space-y-2.5"
                  >
                    <div className="text-xs font-semibold flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
                      <BookmarkCheck className="w-4 h-4" /> Barare Fișă de magazie la inventariere (Fi.-12 art. 20)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={barOzu}
                        onChange={(e) => setBarOzu(e.target.value)}
                        placeholder="Nr. OZU (ex. OZU nr. 198)"
                        className="input-field text-xs"
                      />
                      <input
                        type="text"
                        value={barMember}
                        onChange={(e) => setBarMember(e.target.value)}
                        placeholder="Membru comisie care barează"
                        className="input-field text-xs"
                      />
                      <button
                        type="submit"
                        disabled={barSaving}
                        className="btn-primary text-xs bg-rose-600 hover:bg-rose-700"
                      >
                        {barSaving ? 'Se barează...' : 'Barează soldul curent'}
                      </button>
                    </div>
                    <input
                      type="text"
                      value={barNotes}
                      onChange={(e) => setBarNotes(e.target.value)}
                      placeholder="Observații barare (ex. Viza comisiei înainte de începerea numărării faptice)"
                      className="input-field text-xs"
                    />
                  </form>

                  {/* Tabel intrări / ieșiri / sold cumulativ */}
                  <div className="border border-slate-200/80 dark:border-night-border rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-night-surface text-slate-500 border-b border-slate-200/70 dark:border-night-border">
                          <tr>
                            <th className="py-2.5 px-3 font-medium">Data</th>
                            <th className="py-2.5 px-3 font-medium">Document</th>
                            <th className="py-2.5 px-3 font-medium">Explicații</th>
                            <th className="py-2.5 px-3 font-medium text-right">Intrări</th>
                            <th className="py-2.5 px-3 font-medium text-right">Ieșiri</th>
                            <th className="py-2.5 px-3 font-medium text-right">Stoc scriptic</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                          {cardData.entries.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-slate-400">
                                Nu există mișcări înregistrate pe această fișă de magazie.
                              </td>
                            </tr>
                          ) : (
                            cardData.entries.map((entry) => (
                              <tr key={entry.id}>
                                <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                                  {entry.created_at.slice(0, 10)}
                                </td>
                                <td className="py-2 px-3 font-mono">
                                  {entry.document_no || `#${entry.id}`}
                                  {entry.storno_of_movement_id ? (
                                    <span className="ml-1 badge-rose text-[10px]">STORNO</span>
                                  ) : null}
                                </td>
                                <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                                  {entry.notes || entry.movement_type}
                                  {entry.countersigned_by && (
                                    <span className="ml-1.5 text-[10px] text-sky-600 dark:text-sky-300">
                                      (Contrasemnat: {entry.countersigned_by})
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-emerald-700 dark:text-emerald-300">
                                  {entry.qty_in ? `+${entry.qty_in}` : ''}
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-rose-700 dark:text-rose-300">
                                  {entry.qty_out ? `-${entry.qty_out}` : ''}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-semibold">
                                  {entry.running_balance} {cardData.product.unit}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
