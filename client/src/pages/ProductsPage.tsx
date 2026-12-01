import React, { useState } from 'react';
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
} from 'lucide-react';
import { apiFetch, downloadFile } from '../api/client';
import { GlobalOption, Product, Warehouse } from '../types';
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
  useEscapeKey(() => setDetailProduct(null), Boolean(detailProduct));

  const tableGlobalOpts = globalOptions.filter((g) => g.show_in_table).slice(0, 3);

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

  const handleExportCsv = () => {
    const qs = warehouseFilter ? `?warehouse_id=${warehouseFilter}` : '';
    downloadFile(
      `/api/products/export/csv${qs}`,
      `stocgest-produse-${new Date().toISOString().slice(0, 10)}.csv`
    ).catch((err) => alert(err.message));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Catalog produse</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {filtered.length} produse afișate · configurabile cu opțiuni globale și opțiuni custom.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={handleExportCsv} className="btn-soft text-xs">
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
            placeholder="Caută după denumire, cod de bare, SKU, opțiuni..."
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

      {/* Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 dark:text-slate-400 border-b border-slate-200/70 dark:border-night-border">
              <tr>
                <th className="py-3 px-4 font-medium">Produs & cod bare</th>
                {tableGlobalOpts.map((opt) => (
                  <th key={opt.id} className="py-3 px-4 font-medium">
                    {opt.name}
                  </th>
                ))}
                <th className="py-3 px-4 font-medium">Gestiuni</th>
                <th className="py-3 px-4 font-medium text-right">Stoc total</th>
                <th className="py-3 px-4 font-medium text-right">Preț (RON)</th>
                <th className="py-3 px-4 font-medium text-right">Acțiuni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-night-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6 + tableGlobalOpts.length} className="py-10 text-center text-slate-400">
                    Nu au fost găsite produse pentru criteriile selectate.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr
                    key={p.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-night-surface/50 transition"
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => setDetailProduct(p)}
                        className="text-left group"
                      >
                        <div className="font-medium text-slate-800 dark:text-slate-100 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition">
                          {p.name}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="font-mono text-[11px] text-slate-400">{p.barcode}</span>
                          {p.sku && <span className="text-[10px] text-slate-400">· {p.sku}</span>}
                          {p.custom_options.length > 0 && (
                            <span className="badge-lavender text-[10px] py-0">
                              +{p.custom_options.length} custom
                            </span>
                          )}
                        </div>
                      </button>
                    </td>

                    {tableGlobalOpts.map((opt) => {
                      const val = p.global_option_values[String(opt.id)] || '';
                      return (
                        <td key={opt.id} className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {val ? (
                            opt.field_type === 'boolean' ? (
                              val === 'true' ? 'Da' : 'Nu'
                            ) : (
                              <span className="badge-slate">{val}</span>
                            )
                          ) : (
                            <span className="text-slate-400">/</span>
                          )}
                        </td>
                      );
                    })}

                    <td className="py-3 px-4">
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

                    <td className="py-3 px-4 text-right font-mono font-semibold">
                      <span className={p.has_low_stock ? 'badge-rose' : 'badge-mint'}>
                        {p.total_quantity} {p.unit}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-right font-mono text-slate-600 dark:text-slate-300">
                      {p.unit_price.toFixed(2)}
                    </td>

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
                  </div>
                </div>
              </div>

              {/* Stocks per gestiune */}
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

              {/* Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200/70 dark:border-night-border">
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold flex items-center gap-1.5 text-slate-500">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-sky-500" /> Opțiuni generale
                  </div>
                  {detailProduct.global_options
                    .filter((g) => g.value !== '')
                    .map((g) => (
                      <div key={g.option_id} className="flex justify-between text-xs py-1 border-b border-slate-100 dark:border-night-border/60">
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
                      <div key={idx} className="flex justify-between text-xs py-1 border-b border-slate-100 dark:border-night-border/60">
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
