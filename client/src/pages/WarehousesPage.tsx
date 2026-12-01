import React, { useEffect, useState, useCallback } from 'react';
import {
  Warehouse as WarehouseIcon,
  Plus,
  Edit3,
  Trash2,
  Search,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  ClipboardCheck,
  MapPin,
  User,
  X,
  PackagePlus,
  Building2,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { Building, PastelColor, Product, Warehouse, WarehouseType } from '../types';
import { useAuth } from '../context/AuthContext';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface WarehouseProductRow {
  id: number;
  barcode: string;
  barcode_format: string;
  sku: string | null;
  name: string;
  unit: string;
  unit_price: number;
  currency: string;
  quantity: number;
  min_quantity: number;
  shelf_location: string;
  stock_value: number;
  is_low_stock: boolean;
}

interface WarehousesPageProps {
  warehouses: Warehouse[];
  allProducts: Product[];
  onRefreshAll: () => void;
  onOpenStockOp: (product: Product, type: 'IN' | 'OUT' | 'TRANSFER' | 'ADJUST', warehouseId: number) => void;
}

export const WarehousesPage: React.FC<WarehousesPageProps> = ({
  warehouses,
  allProducts,
  onRefreshAll,
  onOpenStockOp,
}) => {
  const { isAdmin, canManageStock } = useAuth();
  const [selectedId, setSelectedId] = useState<number>(warehouses[0]?.id || 0);
  const [whProducts, setWhProducts] = useState<WarehouseProductRow[]>([]);
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [warehouseTypes, setWarehouseTypes] = useState<WarehouseType[]>([]);
  const [filterBuildingId, setFilterBuildingId] = useState<string>('');
  const [filterTypeId, setFilterTypeId] = useState<string>('');

  // Create / Edit warehouse modal
  const [showWhModal, setShowWhModal] = useState(false);
  const [editingWh, setEditingWh] = useState<Warehouse | null>(null);
  const [whCode, setWhCode] = useState('');

  useEscapeKey(() => setShowWhModal(false), showWhModal);
  const [whName, setWhName] = useState('');
  const [whLocation, setWhLocation] = useState('');
  const [whBuildingId, setWhBuildingId] = useState<string>('');
  const [whTypeId, setWhTypeId] = useState<string>('');
  const [whRoom, setWhRoom] = useState('');
  const [whManager, setWhManager] = useState('');
  const [whDesc, setWhDesc] = useState('');
  const [whError, setWhError] = useState<string | null>(null);

  // Assign existing product to current warehouse modal
  const [showAssignModal, setShowAssignModal] = useState(false);
  useEscapeKey(() => setShowAssignModal(false), showAssignModal);
  const [assignProductId, setAssignProductId] = useState<number>(0);
  const [assignQty, setAssignQty] = useState('1');
  const [assignMin, setAssignMin] = useState('0');
  const [assignShelf, setAssignShelf] = useState('');
  const [assignDoc, setAssignDoc] = useState('');

  useEffect(() => {
    if (!selectedId && warehouses.length > 0) {
      setSelectedId(warehouses[0].id);
    }
  }, [warehouses, selectedId]);

  useEffect(() => {
    apiFetch<{ buildings: Building[]; warehouse_types: WarehouseType[] }>('/api/setup/structure')
      .then((res) => {
        setBuildings(res.buildings || []);
        setWarehouseTypes(res.warehouse_types || []);
      })
      .catch(() => {});
  }, [warehouses]);

  const colorBadgeClass = (color?: PastelColor | null) => {
    if (color === 'mint') return 'badge-mint';
    if (color === 'lavender') return 'badge-lavender';
    if (color === 'peach') return 'badge-peach';
    if (color === 'rose') return 'badge-rose';
    if (color === 'slate') return 'badge-slate';
    return 'badge-sky';
  };

  const visibleWarehouses = warehouses.filter((w) => {
    if (filterBuildingId && String(w.building_id || '') !== filterBuildingId) return false;
    if (filterTypeId && String(w.warehouse_type_id || '') !== filterTypeId) return false;
    return true;
  });

  const loadWarehouseProducts = useCallback(async () => {
    if (!selectedId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (lowOnly) qs.set('low_stock', 'true');
      const data = await apiFetch<{ products: WarehouseProductRow[] }>(
        `/api/warehouses/${selectedId}/products?${qs.toString()}`
      );
      setWhProducts(data.products);
    } catch {
      setWhProducts([]);
    } finally {
      setLoading(false);
    }
  }, [selectedId, search, lowOnly]);

  useEffect(() => {
    loadWarehouseProducts();
  }, [loadWarehouseProducts, allProducts]);

  const selectedWarehouse = warehouses.find((w) => w.id === selectedId);

  const openCreateWh = () => {
    setEditingWh(null);
    setWhCode('');
    setWhName('');
    setWhLocation('');
    setWhBuildingId('');
    setWhTypeId('');
    setWhRoom('');
    setWhManager('');
    setWhDesc('');
    setWhError(null);
    setShowWhModal(true);
  };

  const openEditWh = (w: Warehouse) => {
    setEditingWh(w);
    setWhCode(w.code);
    setWhName(w.name);
    setWhLocation(w.location);
    setWhBuildingId(w.building_id ? String(w.building_id) : '');
    setWhTypeId(w.warehouse_type_id ? String(w.warehouse_type_id) : '');
    setWhRoom(w.room_location || '');
    setWhManager(w.manager_name);
    setWhDesc(w.description);
    setWhError(null);
    setShowWhModal(true);
  };

  const handleSaveWh = async (e: React.FormEvent) => {
    e.preventDefault();
    setWhError(null);
    try {
      const payload = {
        code: whCode,
        name: whName,
        location: whLocation,
        building_id: whBuildingId ? Number(whBuildingId) : null,
        warehouse_type_id: whTypeId ? Number(whTypeId) : null,
        room_location: whRoom,
        manager_name: whManager,
        description: whDesc,
      };
      if (editingWh) {
        await apiFetch(`/api/warehouses/${editingWh.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        const res = await apiFetch<{ warehouse: Warehouse }>('/api/warehouses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSelectedId(res.warehouse.id);
      }
      setShowWhModal(false);
      onRefreshAll();
    } catch (err: unknown) {
      setWhError(err instanceof Error ? err.message : 'Eroare la salvare.');
    }
  };

  const handleDeleteWh = async (w: Warehouse) => {
    if (!window.confirm(`Sigur dorești să ștergi gestiunea "${w.name}"?`)) return;
    try {
      await apiFetch(`/api/warehouses/${w.id}`, { method: 'DELETE' });
      if (selectedId === w.id) setSelectedId(0);
      onRefreshAll();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Nu s-a putut șterge gestiunea.');
    }
  };

  const handleAssignProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignProductId || !selectedId) return;
    const qty = Number(assignQty) || 0;
    try {
      if (qty > 0) {
        await apiFetch('/api/stock/in', {
          method: 'POST',
          body: JSON.stringify({
            product_id: assignProductId,
            warehouse_id: selectedId,
            quantity: qty,
            min_quantity: Number(assignMin) || 0,
            shelf_location: assignShelf,
            document_no: assignDoc || 'ALOCARE-GEST',
            notes: 'Alocare produs în gestiune',
          }),
        });
      } else {
        await apiFetch('/api/stock/level', {
          method: 'PUT',
          body: JSON.stringify({
            product_id: assignProductId,
            warehouse_id: selectedId,
            min_quantity: Number(assignMin) || 0,
            shelf_location: assignShelf,
          }),
        });
      }
      setShowAssignModal(false);
      onRefreshAll();
      loadWarehouseProducts();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la alocare.');
    }
  };

  const findFullProduct = (id: number): Product | undefined => allProducts.find((p) => p.id === id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Management produse pe gestiuni</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Selectează o gestiune pentru a gestiona stocurile, rafturile, intrările, ieșirile și transferurile.
          </p>
        </div>
        {canManageStock && (
          <button onClick={openCreateWh} className="btn-primary">
            <Plus className="w-4 h-4" /> Gestiune nouă
          </button>
        )}
      </div>

      {/* Filters by Pavilion & Warehouse Type */}
      {(buildings.length > 0 || warehouseTypes.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {buildings.length > 0 && (
            <select
              value={filterBuildingId}
              onChange={(e) => setFilterBuildingId(e.target.value)}
              className="input-field py-1.5 text-xs w-auto min-w-[190px]"
            >
              <option value="">Toate pavilioanele ({buildings.length})</option>
              {buildings.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
          )}
          {warehouseTypes.length > 0 && (
            <select
              value={filterTypeId}
              onChange={(e) => setFilterTypeId(e.target.value)}
              className="input-field py-1.5 text-xs w-auto min-w-[190px]"
            >
              <option value="">Toate tipurile de gestiuni</option>
              {warehouseTypes.map((wt) => (
                <option key={wt.id} value={String(wt.id)}>
                  {wt.name}
                </option>
              ))}
            </select>
          )}
          {(filterBuildingId || filterTypeId) && (
            <button
              onClick={() => {
                setFilterBuildingId('');
                setFilterTypeId('');
              }}
              className="btn-soft text-xs py-1.5"
            >
              Resetează filtrele
            </button>
          )}
        </div>
      )}

      {/* Gestiuni Cards Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {visibleWarehouses.map((w) => {
          const active = w.id === selectedId;
          return (
            <div
              key={w.id}
              onClick={() => setSelectedId(w.id)}
              className={`card p-4 cursor-pointer transition space-y-2.5 ${
                active
                  ? 'ring-2 ring-sky-400/70 dark:ring-sky-500/70 bg-sky-50/40 dark:bg-sky-950/25'
                  : 'hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="p-2 rounded-xl bg-amber-100/80 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 shrink-0">
                    <WarehouseIcon className="w-4 h-4" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <span className="font-mono text-[11px] text-slate-400">{w.code}</span>
                    <h3 className="text-sm font-semibold truncate">{w.name}</h3>
                  </div>
                </div>
                {canManageStock && (
                  <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => openEditWh(w)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      title="Editează gestiune"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {isAdmin && (
                      <button
                        onClick={() => handleDeleteWh(w)}
                        className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-400 hover:text-rose-600"
                        title="Șterge gestiune"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                {(w.warehouse_type_name || w.building_name) && (
                  <div className="flex flex-wrap items-center gap-1 pb-1">
                    {w.warehouse_type_name && (
                      <span className={`${colorBadgeClass(w.warehouse_type_color)} text-[10px]`}>
                        {w.warehouse_type_name}
                      </span>
                    )}
                    {w.building_code && (
                      <span className="badge-slate text-[10px] inline-flex items-center gap-1">
                        <Building2 className="w-2.5 h-2.5" /> {w.building_code}
                      </span>
                    )}
                  </div>
                )}
                {w.manager_name && (
                  <div className="flex items-center gap-1.5 truncate">
                    <User className="w-3 h-3 shrink-0" /> {w.manager_name}
                  </div>
                )}
                {w.location && (
                  <div className="flex items-center gap-1.5 truncate">
                    <MapPin className="w-3 h-3 shrink-0" /> {w.location}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-night-border flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">
                  {w.product_count ?? 0} produse
                </span>
                <span className="font-mono font-semibold">
                  {Number(w.total_value || 0).toLocaleString('ro-RO', {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 0,
                  })}{' '}
                  RON
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Warehouse Products Table */}
      {selectedWarehouse && (
        <div className="card overflow-hidden">
          <div className="p-4 border-b border-slate-200/70 dark:border-night-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">
                Produse în {selectedWarehouse.code} · {selectedWarehouse.name}
              </h3>
              <p className="text-xs text-slate-400">{selectedWarehouse.description || selectedWarehouse.location}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Caută produs, cod bare, raft..."
                  className="input-field pl-8 py-1.5 text-xs w-56"
                />
              </div>

              <label className="flex items-center gap-1.5 text-xs cursor-pointer px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border">
                <input
                  type="checkbox"
                  checked={lowOnly}
                  onChange={(e) => setLowOnly(e.target.checked)}
                  className="rounded"
                />
                <span>Doar stoc minim</span>
              </label>

              {canManageStock && allProducts.length > 0 && (
                <button
                  onClick={() => {
                    setAssignProductId(allProducts[0].id);
                    setAssignQty('1');
                    setAssignMin('0');
                    setAssignShelf('');
                    setAssignDoc('');
                    setShowAssignModal(true);
                  }}
                  className="btn-pastel-mint text-xs"
                >
                  <PackagePlus className="w-3.5 h-3.5" /> Alocă produs în gestiune
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 dark:text-slate-400 border-b border-slate-200/70 dark:border-night-border">
                <tr>
                  <th className="py-3 px-4 font-medium">Produs & cod bare</th>
                  <th className="py-3 px-4 font-medium">Locație raft</th>
                  <th className="py-3 px-4 font-medium text-right">Stoc curent</th>
                  <th className="py-3 px-4 font-medium text-right">Prag minim</th>
                  <th className="py-3 px-4 font-medium text-right">Valoare (RON)</th>
                  {canManageStock && <th className="py-3 px-4 font-medium text-right">Operațiuni gestiune</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      Se încarcă produsele...
                    </td>
                  </tr>
                ) : whProducts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      Nu există produse alocate în această gestiune pentru filtrele selectate.
                    </td>
                  </tr>
                ) : (
                  whProducts.map((row) => {
                    const fullProd = findFullProduct(row.id);
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-night-surface/50 transition">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-800 dark:text-slate-100">{row.name}</div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {row.barcode} {row.sku ? `· ${row.sku}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {row.shelf_location || <span className="text-slate-400">/</span>}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold">
                          <span className={row.is_low_stock ? 'badge-rose' : 'badge-mint'}>
                            {row.quantity} {row.unit}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-500">
                          {row.min_quantity} {row.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono">
                          {row.stock_value.toLocaleString('ro-RO', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        {canManageStock && (
                          <td className="py-3 px-4">
                            {fullProd && (
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  onClick={() => onOpenStockOp(fullProd, 'IN', selectedWarehouse.id)}
                                  className="p-1.5 rounded-lg bg-emerald-100/80 hover:bg-emerald-200 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                  title="Intrare stoc (NIR)"
                                >
                                  <ArrowDownLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => onOpenStockOp(fullProd, 'OUT', selectedWarehouse.id)}
                                  className="p-1.5 rounded-lg bg-rose-100/80 hover:bg-rose-200 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                                  title="Ieșire stoc (Bon consum)"
                                >
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => onOpenStockOp(fullProd, 'TRANSFER', selectedWarehouse.id)}
                                  className="p-1.5 rounded-lg bg-violet-100/80 hover:bg-violet-200 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300"
                                  title="Transfer către altă gestiune"
                                >
                                  <ArrowLeftRight className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => onOpenStockOp(fullProd, 'ADJUST', selectedWarehouse.id)}
                                  className="p-1.5 rounded-lg bg-amber-100/80 hover:bg-amber-200 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                                  title="Inventar / Locație raft"
                                >
                                  <ClipboardCheck className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create/Edit Warehouse Modal */}
      {showWhModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-base font-semibold">
                {editingWh ? 'Editare gestiune' : 'Gestiune nouă'}
              </h3>
              <button onClick={() => setShowWhModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveWh} className="p-5 space-y-3.5">
              {whError && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  {whError}
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Cod *</label>
                  <input
                    type="text"
                    value={whCode}
                    onChange={(e) => setWhCode(e.target.value)}
                    placeholder="G-05"
                    className="input-field font-mono"
                    required
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium mb-1">Denumire gestiune *</label>
                  <input
                    type="text"
                    value={whName}
                    onChange={(e) => setWhName(e.target.value)}
                    placeholder="ex. Magazie Arhivă"
                    className="input-field"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Gestionar responsabil</label>
                <input
                  type="text"
                  value={whManager}
                  onChange={(e) => setWhManager(e.target.value)}
                  placeholder="Nume și prenume"
                  className="input-field"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Pavilion</label>
                  <select
                    value={whBuildingId}
                    onChange={(e) => setWhBuildingId(e.target.value)}
                    className="input-field text-xs"
                  >
                    <option value="">Fără pavilion</option>
                    {buildings.map((b) => (
                      <option key={b.id} value={String(b.id)}>
                        {b.code} · {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Tip gestiune</label>
                  <select
                    value={whTypeId}
                    onChange={(e) => setWhTypeId(e.target.value)}
                    className="input-field text-xs"
                  >
                    <option value="">General</option>
                    {warehouseTypes.map((wt) => (
                      <option key={wt.id} value={String(wt.id)}>
                        {wt.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Locație fizică</label>
                <input
                  type="text"
                  value={whLocation}
                  onChange={(e) => setWhLocation(e.target.value)}
                  placeholder="ex. Corp B · Etaj 2, Camera 204"
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Descriere</label>
                <textarea
                  rows={2}
                  value={whDesc}
                  onChange={(e) => setWhDesc(e.target.value)}
                  className="input-field"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowWhModal(false)} className="btn-soft">
                  Anulează
                </button>
                <button type="submit" className="btn-primary">
                  Salvează
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign existing product to current warehouse modal */}
      {showAssignModal && selectedWarehouse && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-base font-semibold">
                Alocă produs în {selectedWarehouse.name}
              </h3>
              <button onClick={() => setShowAssignModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAssignProduct} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">Selectează produs</label>
                <select
                  value={assignProductId}
                  onChange={(e) => setAssignProductId(Number(e.target.value))}
                  className="input-field"
                >
                  {allProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.barcode})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Cantitate intrare</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={assignQty}
                    onChange={(e) => setAssignQty(e.target.value)}
                    className="input-field font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Prag stoc minim</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={assignMin}
                    onChange={(e) => setAssignMin(e.target.value)}
                    className="input-field font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Locație raft / dulap</label>
                <input
                  type="text"
                  value={assignShelf}
                  onChange={(e) => setAssignShelf(e.target.value)}
                  placeholder="ex. Raft A1"
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Nr. document recepție (opțional)</label>
                <input
                  type="text"
                  value={assignDoc}
                  onChange={(e) => setAssignDoc(e.target.value)}
                  placeholder="ex. NIR-2026-089"
                  className="input-field font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAssignModal(false)} className="btn-soft">
                  Anulează
                </button>
                <button type="submit" className="btn-primary">
                  Confirmă alocarea
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
