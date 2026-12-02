import React, { useEffect, useState, useCallback } from 'react';
import { Download, Search, ArrowDownLeft, ArrowUpRight, ArrowLeftRight, ClipboardCheck, Printer } from 'lucide-react';
import { apiFetch, downloadFile } from '../api/client';
import { StockMovement, Warehouse } from '../types';
import { useAuth } from '../context/AuthContext';

interface MovementsPageProps {
  warehouses: Warehouse[];
}

export const MovementsPage: React.FC<MovementsPageProps> = ({ warehouses }) => {
  const { settings } = useAuth();
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [moveType, setMoveType] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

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

  const badge = (t: StockMovement['movement_type']) => {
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
    const unitName = settings.institution_name || 'Unitatea Militară';
    const totalVal = (Number(m.quantity || 0) * Number(m.unit_price || 0)).toFixed(2);
    const win = window.open('', '_blank', 'width=860,height=700');
    if (!win) return;
    win.document.write(`<!doctype html><html lang="ro"><head><meta charset="utf-8"/><title>${meta.title} ${m.document_no}</title>
<style>
body{font-family:"Times New Roman",serif;padding:28px;color:#111;font-size:13px;}
h1{font-size:16px;text-align:center;margin:10px 0 4px;}
.sub{text-align:center;font-size:11px;color:#444;margin-bottom:18px;}
.meta{display:flex;justify-content:space-between;margin-bottom:14px;font-size:12px;}
.banner{background:#fff8db;border:1px solid #d4a72c;padding:6px 10px;font-weight:bold;text-align:center;margin-bottom:12px;}
table{width:100%;border-collapse:collapse;margin-top:10px;}
th,td{border:1px solid #222;padding:7px 8px;text-align:left;}
th{background:#f0f3f8;text-align:center;}
.num{text-align:right;}
.signs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:40px;text-align:center;}
@media print{button{display:none!important;}}
</style></head><body>
<div class="meta"><div><strong>${unitName}</strong><br/>CUI: ${settings.institution_cui || 'N/A'}</div><div style="text-align:right;">${meta.code}<br/>Data: ${m.created_at.slice(0, 10)}</div></div>
<h1>${meta.title}</h1>
<div class="sub">Document nr. <strong>${m.document_no || m.id}</strong></div>
${m.during_inventory ? `<div class="banner">${m.movement_type === 'IN' ? 'PRIMIT ÎN TIMPUL INVENTARIERII' : 'ELIBERAT ÎN TIMPUL INVENTARIERII'} (Fi.-12 art. 23 alin. 2)</div>` : ''}
<table>
<thead><tr><th>Nr. crt.</th><th>Cod bare</th><th>Denumirea bunului material</th><th>U.M.</th><th>Cantitate</th><th>Preț unitar (RON)</th><th>Valoare (RON)</th></tr></thead>
<tbody><tr><td style="text-align:center;">1</td><td>${m.product_barcode || ''}</td><td>${m.product_name || ''}</td><td style="text-align:center;">${m.product_unit || 'buc'}</td><td class="num">${m.quantity}</td><td class="num">${Number(m.unit_price || 0).toFixed(2)}</td><td class="num">${totalVal}</td></tr></tbody>
</table>
<p style="margin-top:12px;"><strong>Gestiune sursă:</strong> ${m.from_warehouse_name ? `${m.from_warehouse_code} ${m.from_warehouse_name}` : 'N/A'} &nbsp; | &nbsp; <strong>Gestiune destinație:</strong> ${m.to_warehouse_name ? `${m.to_warehouse_code} ${m.to_warehouse_name}` : 'N/A'}</p>
<p><strong>Observații:</strong> ${m.notes || 'Fără observații suplimentare.'}</p>
<div class="signs"><div><strong>Întocmit / Operator</strong><br/><br/>${m.user_name || 'Sistem'}</div><div><strong>Gestionar</strong><br/><br/>Semnătura: ...................</div><div><strong>Primitor / Comisie</strong><br/><br/>Semnătura: ...................</div></div>
<div style="margin-top:24px;text-align:center;"><button onclick="window.print()" style="padding:8px 18px;font-size:13px;cursor:pointer;">Tipărește document</button></div>
</body></html>`);
    win.document.close();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Istoric mișcări stoc</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Jurnal complet de audit pentru recepții (NIR), bonuri de consum, transferuri și inventar.
          </p>
        </div>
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
                <th className="py-3 px-4 font-medium text-right">Document</th>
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
                    <td className="py-2.5 px-4 whitespace-nowrap">{badge(m.movement_type)}</td>
                    <td className="py-2.5 px-4 font-mono">
                      <div>{m.document_no || '/'}</div>
                      {Boolean(m.during_inventory) && (
                        <span className="badge-peach text-[10px] mt-0.5">În timpul inventarierii</span>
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
                      <button
                        type="button"
                        onClick={() => printPrimaryDocument(m)}
                        className="btn-soft py-1 px-2 text-[11px]"
                        title="Tipărește document primar tipizat (NIR / BC / BPTR)"
                      >
                        <Printer className="w-3.5 h-3.5" /> Tipărește
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
