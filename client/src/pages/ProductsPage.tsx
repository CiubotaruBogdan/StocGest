import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Download,
  Edit3,
  Trash2,
  Printer,
  ArrowLeftRight,
  Eye,
  X,
  SlidersHorizontal,
  Sparkles,
  Columns3,
  ChevronUp,
  ChevronDown,
  Save,
  RotateCcw,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import {
  GlobalOption,
  Product,
  SavedTableView,
  TableColumnConfig,
  Warehouse,
} from '../types';
import { BarcodeDisplay } from '../components/BarcodeDisplay';
import { useAuth } from '../context/AuthContext';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface ProductsPageProps {
  products: Product[];
  warehouses: Warehouse[];
  globalOptions: GlobalOption[];
  onRefresh: () => void;
  onNewProduct: () => void;
  onEditProduct: (product: Product) => void;
  onPrintLabel: (product: Product) => void;
  onStockOp: (product: Product) => void;
}

const NATO_LABELS: Record<string, string> = {
  CLASA_I: 'Clasa I',
  CLASA_II: 'Clasa a II-a',
  CLASA_III: 'Clasa a III-a',
  CLASA_III_A: 'Clasa a III-a A',
  CLASA_IV: 'Clasa a IV-a',
  CLASA_V: 'Clasa a V-a',
};

const CAT_LABELS: Record<string, string> = {
  mijloc_fix: 'Mijloc fix',
  obiect_inventar: 'Obiect inventar',
  consumabil: 'Consumabil',
  stoc_rezerva: 'Stoc rezervă',
};

const QUALITY_LABELS: Record<string, string> = {
  nou: 'Nou',
  in_folosinta: 'În folosință',
  necesita_reparatii: 'Necesită reparații',
  propus_declasare: 'Propus declasare',
  casat: 'Casat',
  custodie: 'Custodie',
};

function buildDefaultColumns(globalOptions: GlobalOption[]): TableColumnConfig[] {
  const base: TableColumnConfig[] = [
    { key: 'product', label: 'Produs & cod bare', defaultLabel: 'Produs & cod bare', visible: true },
    { key: 'sku', label: 'SKU / Cod intern', defaultLabel: 'SKU / Cod intern', visible: false },
    { key: 'nato_class', label: 'Clasă NATO', defaultLabel: 'Clasă NATO', visible: false },
    { key: 'accounting_category', label: 'Categorie contabilă', defaultLabel: 'Categorie contabilă', visible: false },
    { key: 'classification_code', label: 'Cod HG 2139 / DNF', defaultLabel: 'Cod HG 2139 / DNF', visible: true },
    { key: 'commissioning_date', label: 'Dată PIF', defaultLabel: 'Dată PIF', visible: false },
    { key: 'quality_status', label: 'Stare tehnică', defaultLabel: 'Stare tehnică', visible: false },
    ...globalOptions.map((opt) => ({
      key: `gopt_${opt.id}`,
      label: opt.name,
      defaultLabel: opt.name,
      visible: Boolean(opt.show_in_table),
    })),
    { key: 'warehouses', label: 'Gestiuni', defaultLabel: 'Gestiuni', visible: true },
    { key: 'total_quantity', label: 'Stoc total', defaultLabel: 'Stoc total', visible: true },
    { key: 'unit_price', label: 'Preț (RON)', defaultLabel: 'Preț (RON)', visible: true },
    { key: 'total_value', label: 'Valoare totală (RON)', defaultLabel: 'Valoare totală (RON)', visible: false },
    { key: 'expiry_metrology', label: 'Valabilitate / Metrologie', defaultLabel: 'Valabilitate / Metrologie', visible: false },
  ];
  return base;
}

function mergeColumnsWithSchema(
  savedCols: TableColumnConfig[] | null,
  defaults: TableColumnConfig[]
): TableColumnConfig[] {
  if (!savedCols || savedCols.length === 0) return defaults;
  const defMap = new Map(defaults.map((d) => [d.key, d]));
  const result: TableColumnConfig[] = [];
  const seen = new Set<string>();
  for (const sc of savedCols) {
    const def = defMap.get(sc.key);
    if (!def) continue;
    seen.add(sc.key);
    result.push({
      key: sc.key,
      label: (sc.label || '').trim() || def.label,
      defaultLabel: def.defaultLabel,
      visible: Boolean(sc.visible),
    });
  }
  for (const def of defaults) {
    if (!seen.has(def.key)) {
      result.push(def);
    }
  }
  return result;
}

export const ProductsPage: React.FC<ProductsPageProps> = ({
  products,
  warehouses,
  globalOptions,
  onRefresh,
  onNewProduct,
  onEditProduct,
  onPrintLabel,
  onStockOp,
}) => {
  const { canManageStock } = useAuth();
  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState<string>('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);

  // Custom View state
  const defaultCols = useMemo(() => buildDefaultColumns(globalOptions), [globalOptions]);
  const [columns, setColumns] = useState<TableColumnConfig[]>(defaultCols);
  const [savedViews, setSavedViews] = useState<SavedTableView[]>([]);
  const [activeViewId, setActiveViewId] = useState<number | 'default'>('default');
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [draftColumns, setDraftColumns] = useState<TableColumnConfig[]>(defaultCols);
  const [viewNameInput, setViewNameInput] = useState('');
  const [viewDefaultCheck, setViewDefaultCheck] = useState(true);
  const [savingView, setSavingView] = useState(false);
  const [viewMsg, setViewMsg] = useState<string | null>(null);

  useEscapeKey(() => {
    if (customModalOpen) setCustomModalOpen(false);
    else if (detailProduct) setDetailProduct(null);
  }, Boolean(detailProduct || customModalOpen));

  // Load saved custom views for this user
  useEffect(() => {
    let active = true;
    apiFetch<{ views: SavedTableView[] }>('/api/settings/table-views?table_key=products')
      .then((res) => {
        if (!active) return;
        const list = res.views || [];
        setSavedViews(list);
        const defView = list.find((v) => v.is_default);
        if (defView) {
          setActiveViewId(defView.id);
          setColumns(mergeColumnsWithSchema(defView.columns, defaultCols));
        } else {
          setColumns((prev) => mergeColumnsWithSchema(prev, defaultCols));
        }
      })
      .catch(() => {
        if (active) setColumns(defaultCols);
      });
    return () => {
      active = false;
    };
  }, [defaultCols]);

  const visibleColumns = useMemo(() => {
    const vis = columns.filter((c) => c.visible);
    return vis.length > 0 ? vis : [defaultCols[0]];
  }, [columns, defaultCols]);

  const filtered = products.filter((p) => {
    if (warehouseFilter && !p.stocks.some((s) => String(s.warehouse_id) === warehouseFilter)) {
      return false;
    }
    if (lowStockOnly && !p.has_low_stock) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const base =
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.classification_code || '').toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      if (base) return true;
      if (p.global_options.some((g) => g.value.toLowerCase().includes(q))) return true;
      if (
        p.custom_options.some(
          (c) => c.option_key.toLowerCase().includes(q) || c.option_value.toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      return false;
    }
    return true;
  });

  const handleDelete = async (p: Product) => {
    if (!window.confirm(`Ștergi definitiv produsul "${p.name}"?`)) return;
    try {
      await apiFetch(`/api/products/${p.id}`, { method: 'DELETE' });
      onRefresh();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la ștergere.');
    }
  };

  const getCellPlainText = (p: Product, colKey: string): string => {
    if (colKey === 'product') return `${p.name} (${p.barcode})`;
    if (colKey === 'sku') return p.sku || '';
    if (colKey === 'nato_class') return NATO_LABELS[p.nato_class || ''] || p.nato_class || '';
    if (colKey === 'accounting_category')
      return CAT_LABELS[p.accounting_category || ''] || p.accounting_category || '';
    if (colKey === 'classification_code') {
      if (!p.classification_code && !p.depreciation_years) return '';
      return `${p.classification_code || ''}${p.depreciation_years ? ` (${p.depreciation_years} ani)` : ''}`.trim();
    }
    if (colKey === 'commissioning_date') return p.commissioning_date || '';
    if (colKey === 'quality_status') return QUALITY_LABELS[p.quality_status || ''] || p.quality_status || '';
    if (colKey === 'warehouses')
      return p.stocks.map((s) => `${s.warehouse_code}:${s.quantity}`).join('; ');
    if (colKey === 'total_quantity') return `${p.total_quantity} ${p.unit}`;
    if (colKey === 'unit_price') return p.unit_price.toFixed(2);
    if (colKey === 'total_value') return p.total_value.toFixed(2);
    if (colKey === 'expiry_metrology') {
      return [
        p.expiry_date ? `Exp: ${p.expiry_date}` : '',
        p.metrology_due_date ? `Metr: ${p.metrology_due_date}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
    }
    if (colKey.startsWith('gopt_')) {
      const optId = colKey.replace('gopt_', '');
      const val = p.global_option_values[optId] || '';
      const opt = globalOptions.find((g) => String(g.id) === optId);
      if (!val) return '';
      if (opt?.field_type === 'boolean') return val === 'true' ? 'Da' : 'Nu';
      return val;
    }
    return '';
  };

  const handleExportCustomCsv = () => {
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headerRow = visibleColumns.map((c) => esc(c.label)).join(',');
    const bodyRows = filtered.map((p) =>
      visibleColumns.map((c) => esc(getCellPlainText(p, c.key))).join(',')
    );
    const csv = '\uFEFF' + [headerRow, ...bodyRows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stocgest-catalog-custom-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openCustomViewModal = () => {
    setDraftColumns(columns.map((c) => ({ ...c })));
    const curView = savedViews.find((v) => v.id === activeViewId);
    setViewNameInput(curView ? curView.view_name : '');
    setViewDefaultCheck(curView ? curView.is_default : true);
    setViewMsg(null);
    setCustomModalOpen(true);
  };

  const moveDraftCol = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draftColumns.length) return;
    const next = [...draftColumns];
    [next[idx], next[target]] = [next[target], next[idx]];
    setDraftColumns(next);
  };

  const applyDraftTemporarily = () => {
    setColumns(draftColumns);
    setCustomModalOpen(false);
  };

  const saveDraftView = async (asNew = false) => {
    const name = viewNameInput.trim();
    if (name.length < 2) {
      setViewMsg('Introduceți o denumire de cel puțin 2 caractere pentru vederea custom.');
      return;
    }
    setSavingView(true);
    setViewMsg(null);
    try {
      const editId = !asNew && typeof activeViewId === 'number' ? activeViewId : undefined;
      const res = await apiFetch<{ id: number }>('/api/settings/table-views', {
        method: 'POST',
        body: JSON.stringify({
          id: editId,
          table_key: 'products',
          view_name: name,
          is_default: viewDefaultCheck,
          columns: draftColumns.map((c) => ({
            key: c.key,
            label: c.label.trim() || c.defaultLabel || c.key,
            visible: c.visible,
          })),
        }),
      });
      const listRes = await apiFetch<{ views: SavedTableView[] }>('/api/settings/table-views?table_key=products');
      setSavedViews(listRes.views || []);
      setActiveViewId(res.id);
      setColumns(draftColumns);
      setCustomModalOpen(false);
    } catch (err: unknown) {
      setViewMsg(err instanceof Error ? err.message : 'Eroare la salvarea vederii custom.');
    } finally {
      setSavingView(false);
    }
  };

  const deleteSavedView = async (id: number) => {
    if (!window.confirm('Ștergi această vedere custom salvată?')) return;
    await apiFetch(`/api/settings/table-views/${id}`, { method: 'DELETE' }).catch(() => {});
    const listRes = await apiFetch<{ views: SavedTableView[] }>('/api/settings/table-views?table_key=products');
    setSavedViews(listRes.views || []);
    if (activeViewId === id) {
      setActiveViewId('default');
      setColumns(defaultCols);
    }
  };

  const handleSelectView = (val: string) => {
    if (val === 'default') {
      setActiveViewId('default');
      setColumns(defaultCols);
      return;
    }
    const id = Number(val);
    const found = savedViews.find((v) => v.id === id);
    if (found) {
      setActiveViewId(found.id);
      setColumns(mergeColumnsWithSchema(found.columns, defaultCols));
    }
  };

  const renderCell = (p: Product, col: TableColumnConfig) => {
    switch (col.key) {
      case 'product':
        return (
          <td key={col.key} className="py-3 px-4">
            <button type="button" onClick={() => setDetailProduct(p)} className="text-left group">
              <div className="font-medium text-slate-800 dark:text-slate-100 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition">
                {p.name}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                <span className="font-mono text-[11px] text-slate-400">{p.barcode}</span>
                {p.sku && <span className="text-[10px] text-slate-400">· {p.sku}</span>}
                {p.custom_options.length > 0 && (
                  <span className="badge-lavender text-[10px] py-0">+{p.custom_options.length} custom</span>
                )}
              </div>
            </button>
          </td>
        );
      case 'sku':
        return (
          <td key={col.key} className="py-3 px-4 font-mono text-slate-500">
            {p.sku || '/'}
          </td>
        );
      case 'nato_class':
        return (
          <td key={col.key} className="py-3 px-4">
            <span className="badge-sky text-[10px]">{NATO_LABELS[p.nato_class || ''] || p.nato_class || '/'}</span>
          </td>
        );
      case 'accounting_category':
        return (
          <td key={col.key} className="py-3 px-4 text-slate-600 dark:text-slate-300">
            {CAT_LABELS[p.accounting_category || ''] || '/'}
          </td>
        );
      case 'classification_code':
        return (
          <td key={col.key} className="py-3 px-4">
            {p.classification_code ? (
              <span className="badge-peach font-mono text-[10px]">
                {p.classification_code}
                {p.depreciation_years ? ` · ${p.depreciation_years}a` : ''}
              </span>
            ) : (
              <span className="text-slate-400">/</span>
            )}
          </td>
        );
      case 'commissioning_date':
        return (
          <td key={col.key} className="py-3 px-4 font-mono text-slate-500">
            {p.commissioning_date || '/'}
          </td>
        );
      case 'quality_status':
        return (
          <td key={col.key} className="py-3 px-4">
            <span className="badge-slate text-[10px]">
              {QUALITY_LABELS[p.quality_status || ''] || p.quality_status || '/'}
            </span>
          </td>
        );
      case 'warehouses':
        return (
          <td key={col.key} className="py-3 px-4">
            <div className="flex flex-wrap gap-1">
              {p.stocks.length === 0 ? (
                <span className="text-slate-400">Nealocat</span>
              ) : (
                p.stocks.map((s) => (
                  <span
                    key={s.id}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono ${
                      s.min_quantity > 0 && s.quantity <= s.min_quantity
                        ? 'bg-rose-100/80 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-night-surface dark:text-slate-300'
                    }`}
                    title={`${s.warehouse_name}: ${s.quantity} ${p.unit}`}
                  >
                    {s.warehouse_code}: {s.quantity}
                  </span>
                ))
              )}
            </div>
          </td>
        );
      case 'total_quantity':
        return (
          <td key={col.key} className="py-3 px-4 text-right font-mono font-semibold">
            <span className={p.has_low_stock ? 'badge-rose' : 'badge-mint'}>
              {p.total_quantity} {p.unit}
            </span>
          </td>
        );
      case 'unit_price':
        return (
          <td key={col.key} className="py-3 px-4 text-right font-mono text-slate-600 dark:text-slate-300">
            {p.unit_price.toFixed(2)}
          </td>
        );
      case 'total_value':
        return (
          <td key={col.key} className="py-3 px-4 text-right font-mono font-medium text-slate-700 dark:text-slate-200">
            {p.total_value.toFixed(2)}
          </td>
        );
      case 'expiry_metrology':
        return (
          <td key={col.key} className="py-3 px-4 font-mono text-[11px] text-slate-500">
            {p.expiry_date || p.metrology_due_date ? (
              <div className="space-y-0.5">
                {p.expiry_date && <div>Exp: {p.expiry_date}</div>}
                {p.metrology_due_date && <div>Metr: {p.metrology_due_date}</div>}
              </div>
            ) : (
              '/'
            )}
          </td>
        );
      default: {
        if (col.key.startsWith('gopt_')) {
          const optId = col.key.replace('gopt_', '');
          const opt = globalOptions.find((g) => String(g.id) === optId);
          const val = p.global_option_values[optId] || '';
          return (
            <td key={col.key} className="py-3 px-4 text-slate-600 dark:text-slate-300">
              {val ? (
                opt?.field_type === 'boolean' ? (
                  val === 'true' ? 'Da' : 'Nu'
                ) : (
                  <span className="badge-slate">{val}</span>
                )
              ) : (
                <span className="text-slate-400">/</span>
              )}
            </td>
          );
        }
        return <td key={col.key} className="py-3 px-4">/</td>;
      }
    }
  };

  const rightAlignKeys = new Set(['total_quantity', 'unit_price', 'total_value']);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Catalog produse</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {filtered.length} produse afișate · {visibleColumns.length} coloane active în vederea curentă.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={String(activeViewId)}
            onChange={(e) => handleSelectView(e.target.value)}
            className="input-field py-1.5 text-xs w-44"
            title="Alege vederea salvată"
          >
            <option value="default">Vedere implicită</option>
            {savedViews.map((v) => (
              <option key={v.id} value={String(v.id)}>
                {v.view_name} {v.is_default ? '(implicit)' : ''}
              </option>
            ))}
          </select>

          <button type="button" onClick={openCustomViewModal} className="btn-pastel-lavender text-xs">
            <Columns3 className="w-3.5 h-3.5" /> Custom View
          </button>

          <button type="button" onClick={handleExportCustomCsv} className="btn-soft text-xs">
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>

          {canManageStock && (
            <button onClick={onNewProduct} className="btn-primary">
              <Plus className="w-4 h-4" /> Produs nou
            </button>
          )}
        </div>
      </div>

      {/* Filters bar */}
      <div className="card p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Caută după denumire, cod de bare, SKU, cod HG 2139, opțiuni..."
            className="input-field pl-9 py-1.5 text-xs"
          />
        </div>

        <select
          value={warehouseFilter}
          onChange={(e) => setWarehouseFilter(e.target.value)}
          className="input-field w-52 py-1.5 text-xs"
        >
          <option value="">Toate gestiunile</option>
          {warehouses.map((w) => (
            <option key={w.id} value={String(w.id)}>
              {w.code} · {w.name}
            </option>
          ))}
        </select>

        <label className="flex items-center gap-1.5 text-xs cursor-pointer px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => setLowStockOnly(e.target.checked)}
            className="rounded"
          />
          <span>Doar stoc minim</span>
        </label>
      </div>

      {/* Table with fully customizable headers */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 dark:text-slate-400 border-b border-slate-200/70 dark:border-night-border">
              <tr>
                {visibleColumns.map((col) => (
                  <th
                    key={col.key}
                    className={`py-3 px-4 font-medium ${rightAlignKeys.has(col.key) ? 'text-right' : ''}`}
                  >
                    {col.label}
                  </th>
                ))}
                <th className="py-3 px-4 font-medium text-right">Acțiuni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-night-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={visibleColumns.length + 1} className="py-10 text-center text-slate-400">
                    Nu au fost găsite produse pentru criteriile selectate.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-night-surface/50 transition">
                    {visibleColumns.map((col) => renderCell(p, col))}
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setDetailProduct(p)}
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                          title="Detalii produs"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onPrintLabel(p)}
                          className="p-1.5 rounded-lg hover:bg-sky-50 dark:hover:bg-sky-950/50 text-sky-600 dark:text-sky-400"
                          title="Tipărește etichetă cod bare"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {canManageStock && (
                          <>
                            <button
                              onClick={() => onStockOp(p)}
                              className="p-1.5 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400"
                              title="Operațiune stoc"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onEditProduct(p)}
                              className="p-1.5 rounded-lg hover:bg-violet-50 dark:hover:bg-violet-950/50 text-violet-600 dark:text-violet-400"
                              title="Editează produs"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(p)}
                              className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-500"
                              title="Șterge produs"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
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

      {/* Modal Custom View: personalizare capete de coloană, ordine, vizibilitate & salvare */}
      {customModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-night-border">
              <div>
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <Columns3 className="w-4 h-4 text-violet-600" /> Custom View · Capete de coloană personalizabile
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Redenumește orice cap de coloană, bifează coloanele dorite, schimbă ordinea și salvează vederea pe contul tău.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {viewMsg && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                  {viewMsg}
                </div>
              )}

              {/* Saved views pills */}
              {savedViews.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-slate-500">Vederi salvate:</span>
                  {savedViews.map((v) => (
                    <span
                      key={v.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-night-surface text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveViewId(v.id);
                          setDraftColumns(mergeColumnsWithSchema(v.columns, defaultCols));
                          setViewNameInput(v.view_name);
                          setViewDefaultCheck(v.is_default);
                        }}
                        className="font-medium hover:text-sky-600"
                      >
                        {v.view_name}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSavedView(v.id)}
                        className="text-rose-500 hover:text-rose-700"
                        title="Șterge vederea"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <div className="grid grid-cols-12 text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-2">
                  <div className="col-span-1">Activ</div>
                  <div className="col-span-4">Câmp sursă</div>
                  <div className="col-span-5">Text cap de coloană (editabil)</div>
                  <div className="col-span-2 text-right">Ordine</div>
                </div>

                {draftColumns.map((col, idx) => (
                  <div
                    key={col.key}
                    className="grid grid-cols-12 items-center gap-2 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-night-border bg-slate-50/60 dark:bg-night-surface"
                  >
                    <div className="col-span-1">
                      <input
                        type="checkbox"
                        checked={col.visible}
                        onChange={(e) =>
                          setDraftColumns((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, visible: e.target.checked } : x))
                          )
                        }
                        className="w-4 h-4 rounded accent-violet-600 cursor-pointer"
                      />
                    </div>
                    <div className="col-span-4 text-xs text-slate-500 truncate" title={col.defaultLabel}>
                      {col.defaultLabel || col.key}
                    </div>
                    <div className="col-span-5">
                      <input
                        type="text"
                        value={col.label}
                        onChange={(e) =>
                          setDraftColumns((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                          )
                        }
                        className="input-field py-1 text-xs"
                        placeholder={col.defaultLabel}
                      />
                    </div>
                    <div className="col-span-2 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveDraftCol(idx, -1)}
                        className="p-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30"
                        title="Mută mai sus"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draftColumns.length - 1}
                        onClick={() => moveDraftCol(idx, 1)}
                        className="p-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30"
                        title="Mută mai jos"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-xl bg-violet-50/60 dark:bg-violet-950/25 border border-violet-200/70 dark:border-violet-900/50 space-y-3">
                <div className="text-xs font-semibold text-violet-800 dark:text-violet-300">
                  Salvează această configurație ca vedere custom
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <input
                    type="text"
                    value={viewNameInput}
                    onChange={(e) => setViewNameInput(e.target.value)}
                    placeholder="ex. Vedere Contabilitate / Amortizare"
                    className="input-field text-xs sm:col-span-6"
                  />
                  <label className="flex items-center gap-2 text-xs sm:col-span-6 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={viewDefaultCheck}
                      onChange={(e) => setViewDefaultCheck(e.target.checked)}
                      className="rounded"
                    />
                    <span>Setează ca vedere implicită pentru contul meu</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200/80 dark:border-night-border flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraftColumns(defaultCols.map((c) => ({ ...c })));
                  setViewNameInput('');
                }}
                className="btn-soft text-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset implicit
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={applyDraftTemporarily} className="btn-soft text-xs">
                  Aplică acum
                </button>
                <button
                  type="button"
                  disabled={savingView}
                  onClick={() => saveDraftView(true)}
                  className="btn-primary text-xs"
                >
                  <Save className="w-3.5 h-3.5" /> {savingView ? 'Se salvează...' : 'Salvează vederea'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Product Detail Drawer / Modal */}
      {detailProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-night-border">
              <div className="min-w-0">
                <h3 className="text-base font-semibold truncate">{detailProduct.name}</h3>
                <p className="text-xs text-slate-400 font-mono">
                  {detailProduct.barcode} {detailProduct.sku ? `· SKU: ${detailProduct.sku}` : ''}
                </p>
              </div>
              <button
                onClick={() => setDetailProduct(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div className="flex flex-col sm:flex-row items-center gap-5">
                <BarcodeDisplay
                  value={detailProduct.barcode}
                  format={detailProduct.barcode_format}
                  showDownloads
                />
                <div className="flex-1 space-y-2 text-xs w-full">
                  {detailProduct.description && (
                    <p className="text-slate-600 dark:text-slate-300">{detailProduct.description}</p>
                  )}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-night-surface">
                      <div className="text-[10px] text-slate-400">Stoc total</div>
                      <div className="font-mono font-semibold text-sm">
                        {detailProduct.total_quantity} {detailProduct.unit}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-night-surface">
                      <div className="text-[10px] text-slate-400">Preț unitar</div>
                      <div className="font-mono font-semibold text-sm">
                        {detailProduct.unit_price.toFixed(2)} {detailProduct.currency}
                      </div>
                    </div>
                    {detailProduct.classification_code && (
                      <div className="col-span-2 p-2.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/25">
                        <div className="text-[10px] text-amber-700 dark:text-amber-300">
                          Amortizare HG nr. 2139/2004
                        </div>
                        <div className="font-mono text-xs font-semibold">
                          Cod {detailProduct.classification_code} · DNF {detailProduct.depreciation_years || 0} ani
                          {detailProduct.commissioning_date ? ` · PIF ${detailProduct.commissioning_date}` : ''}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Distribuție pe gestiuni
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {detailProduct.stocks.map((s) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/60 dark:border-night-border flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-medium">
                          {s.warehouse_code} · {s.warehouse_name}
                        </div>
                        <div className="text-[11px] text-slate-400">{s.shelf_location || 'Fără raft'}</div>
                      </div>
                      <div className="font-mono font-semibold">
                        {s.quantity} {detailProduct.unit}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200/70 dark:border-night-border">
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold flex items-center gap-1.5 text-slate-500">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-sky-500" /> Opțiuni generale
                  </div>
                  {detailProduct.global_options
                    .filter((g) => g.value !== '')
                    .map((g) => (
                      <div
                        key={g.option_id}
                        className="flex justify-between text-xs py-1 border-b border-slate-100 dark:border-night-border/60"
                      >
                        <span className="text-slate-400">{g.name}</span>
                        <span className="font-medium">
                          {g.field_type === 'boolean' ? (g.value === 'true' ? 'Da' : 'Nu') : g.value}
                          {g.unit ? ` ${g.unit}` : ''}
                        </span>
                      </div>
                    ))}
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold flex items-center gap-1.5 text-slate-500">
                    <Sparkles className="w-3.5 h-3.5 text-violet-500" /> Opțiuni custom produs
                  </div>
                  {detailProduct.custom_options.length === 0 ? (
                    <p className="text-xs text-slate-400 italic">Fără opțiuni custom.</p>
                  ) : (
                    detailProduct.custom_options.map((c, idx) => (
                      <div
                        key={idx}
                        className="flex justify-between text-xs py-1 border-b border-slate-100 dark:border-night-border/60"
                      >
                        <span className="text-slate-400">{c.option_key}</span>
                        <span className="font-medium">
                          {c.option_value} {c.option_unit}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
