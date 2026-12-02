import React, { useEffect, useState } from 'react';
import { X, ArrowDownLeft, ArrowUpRight, ArrowLeftRight, ClipboardCheck } from 'lucide-react';
import { apiFetch, ApiError } from '../api/client';
import { Product, Warehouse } from '../types';
import { useEscapeKey } from '../hooks/useEscapeKey';

export type StockOpType = 'IN' | 'OUT' | 'TRANSFER' | 'ADJUST';

interface StockOperationModalProps {
  product: Product;
  warehouses: Warehouse[];
  initialType?: StockOpType;
  initialWarehouseId?: number;
  onClose: () => void;
  onDone: () => void;
}

export const StockOperationModal: React.FC<StockOperationModalProps> = ({
  product,
  warehouses,
  initialType = 'IN',
  initialWarehouseId,
  onClose,
  onDone,
}) => {
  useEscapeKey(onClose);
  const [opType, setOpType] = useState<StockOpType>(initialType);
  const firstWh = initialWarehouseId || product.stocks[0]?.warehouse_id || warehouses[0]?.id || 0;
  const secondWh = warehouses.find((w) => w.id !== firstWh)?.id || firstWh;

  const [warehouseId, setWarehouseId] = useState<number>(firstWh);
  const [toWarehouseId, setToWarehouseId] = useState<number>(secondWh);
  const [quantity, setQuantity] = useState('1');
  const [documentNo, setDocumentNo] = useState('');
  const [notes, setNotes] = useState('');
  const [shelfLocation, setShelfLocation] = useState(
    product.stocks.find((s) => s.warehouse_id === firstWh)?.shelf_location || ''
  );
  const [minQuantity, setMinQuantity] = useState(
    String(product.stocks.find((s) => s.warehouse_id === firstWh)?.min_quantity ?? 0)
  );
  const [duringInventory, setDuringInventory] = useState(false);
  const [countersignedBy, setCountersignedBy] = useState('');
  const [requiresCountersign, setRequiresCountersign] = useState(false);
  const [nextDocPreview, setNextDocPreview] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!warehouseId) return;
    apiFetch<{ next_document_no: string }>(
      `/api/stock/next-doc-number?type=${opType}&warehouse_id=${warehouseId}`
    )
      .then((d) => setNextDocPreview(d.next_document_no || ''))
      .catch(() => setNextDocPreview(''));
  }, [opType, warehouseId]);

  const currentLevel = product.stocks.find((s) => s.warehouse_id === warehouseId);
  const currentQty = currentLevel?.quantity ?? 0;
  const selectedWh = warehouses.find((w) => w.id === warehouseId);
  const targetWh = opType === 'TRANSFER' ? warehouses.find((w) => w.id === toWarehouseId) : undefined;
  const isAnyFrozen = Boolean(selectedWh?.inventory_frozen || targetWh?.inventory_frozen);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const qtyNum = Number(quantity);
      if (opType === 'IN') {
        await apiFetch('/api/stock/in', {
          method: 'POST',
          body: JSON.stringify({
            product_id: product.id,
            warehouse_id: warehouseId,
            quantity: qtyNum,
            min_quantity: Number(minQuantity) || 0,
            shelf_location: shelfLocation,
            document_no: documentNo,
            during_inventory: duringInventory,
            countersigned_by: countersignedBy.trim(),
            notes,
          }),
        });
      } else if (opType === 'OUT') {
        await apiFetch('/api/stock/out', {
          method: 'POST',
          body: JSON.stringify({
            product_id: product.id,
            warehouse_id: warehouseId,
            quantity: qtyNum,
            document_no: documentNo,
            during_inventory: duringInventory,
            countersigned_by: countersignedBy.trim(),
            notes,
          }),
        });
      } else if (opType === 'TRANSFER') {
        await apiFetch('/api/stock/transfer', {
          method: 'POST',
          body: JSON.stringify({
            product_id: product.id,
            from_warehouse_id: warehouseId,
            to_warehouse_id: toWarehouseId,
            quantity: qtyNum,
            document_no: documentNo,
            during_inventory: duringInventory,
            countersigned_by: countersignedBy.trim(),
            notes,
          }),
        });
      } else {
        await apiFetch('/api/stock/adjust', {
          method: 'POST',
          body: JSON.stringify({
            product_id: product.id,
            warehouse_id: warehouseId,
            new_quantity: qtyNum,
            min_quantity: Number(minQuantity) || 0,
            shelf_location: shelfLocation,
            document_no: documentNo,
            during_inventory: duringInventory,
            countersigned_by: countersignedBy.trim(),
            notes,
          }),
        });
      }
      onDone();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.data?.code === 'handover_active') {
        setRequiresCountersign(true);
      }
      setError(err instanceof Error ? err.message : 'Eroare la înregistrarea operațiunii.');
    } finally {
      setSubmitting(false);
    }
  };

  const tabs: { id: StockOpType; label: string; icon: React.ReactNode; activeClass: string }[] = [
    {
      id: 'IN',
      label: 'Intrare (NIR)',
      icon: <ArrowDownLeft className="w-3.5 h-3.5" />,
      activeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    },
    {
      id: 'OUT',
      label: 'Ieșire (Bon)',
      icon: <ArrowUpRight className="w-3.5 h-3.5" />,
      activeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800',
    },
    {
      id: 'TRANSFER',
      label: 'Transfer',
      icon: <ArrowLeftRight className="w-3.5 h-3.5" />,
      activeClass: 'bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300 border-violet-200 dark:border-violet-800',
    },
    {
      id: 'ADJUST',
      label: 'Inventar',
      icon: <ClipboardCheck className="w-3.5 h-3.5" />,
      activeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="card w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
          <div>
            <h3 className="text-base font-semibold">Operațiune de stoc</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {product.name} · <span className="font-mono">{product.barcode}</span>
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setOpType(t.id)}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-medium border transition ${
                  opType === t.id
                    ? t.activeClass
                    : 'bg-slate-50 dark:bg-night-surface border-slate-200/70 dark:border-night-border text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {isAnyFrozen && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 space-y-2 text-xs text-amber-800 dark:text-amber-200">
              <p className="font-medium">
                Gestiunea selectată este blocată în curs de inventariere oficială (Fi.-12 art. 23).
              </p>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={duringInventory}
                  onChange={(e) => setDuringInventory(e.target.checked)}
                  className="rounded"
                />
                <span>Operațiune aprobată în timpul inventarierii (se marchează pe document)</span>
              </label>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1.5">
              {opType === 'TRANSFER' ? 'Din gestiunea (Sursă)' : 'Gestiune'}
            </label>
            <select
              value={warehouseId}
              onChange={(e) => {
                const wid = Number(e.target.value);
                setWarehouseId(wid);
                const lvl = product.stocks.find((s) => s.warehouse_id === wid);
                setShelfLocation(lvl?.shelf_location || '');
                setMinQuantity(String(lvl?.min_quantity ?? 0));
              }}
              className="input-field"
            >
              {warehouses.map((w) => {
                const qty = product.stocks.find((s) => s.warehouse_id === w.id)?.quantity ?? 0;
                return (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name} (stoc curent: {qty} {product.unit})
                  </option>
                );
              })}
            </select>
            <p className="text-[11px] text-slate-400 mt-1">
              Stoc actual în această gestiune:{' '}
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                {currentQty} {product.unit}
              </span>
            </p>
          </div>

          {opType === 'TRANSFER' && (
            <div>
              <label className="block text-xs font-medium mb-1.5">Către gestiunea (Destinație)</label>
              <select
                value={toWarehouseId}
                onChange={(e) => setToWarehouseId(Number(e.target.value))}
                className="input-field"
              >
                {warehouses
                  .filter((w) => w.id !== warehouseId)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {w.name}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1.5">
                {opType === 'ADJUST' ? `Cantitate nouă faptică (${product.unit})` : `Cantitate (${product.unit})`}
              </label>
              <input
                type="number"
                step="any"
                min={opType === 'ADJUST' ? '0' : '0.01'}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="input-field font-mono"
                required
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium">Nr. document</label>
                {nextDocPreview && !documentNo && (
                  <button
                    type="button"
                    onClick={() => setDocumentNo(nextDocPreview)}
                    className="text-[10px] font-mono text-sky-600 dark:text-sky-300 hover:underline"
                  >
                    Alocă {nextDocPreview}
                  </button>
                )}
              </div>
              <input
                type="text"
                value={documentNo}
                onChange={(e) => setDocumentNo(e.target.value)}
                placeholder={
                  nextDocPreview ||
                  (opType === 'IN'
                    ? 'Auto: NIR-2026-0001'
                    : opType === 'OUT'
                      ? 'Auto: BC-2026-0001'
                      : opType === 'TRANSFER'
                        ? 'Auto: BPTR-2026-0001'
                        : 'Auto: ADJ-2026-0001')
                }
                className="input-field font-mono"
              />
            </div>
          </div>

          {(opType === 'IN' || opType === 'ADJUST') && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1.5">Locație raft / dulap</label>
                <input
                  type="text"
                  value={shelfLocation}
                  onChange={(e) => setShelfLocation(e.target.value)}
                  placeholder="ex. Raft B2 / Polița 1"
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Prag alertă stoc minim</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={minQuantity}
                  onChange={(e) => setMinQuantity(e.target.value)}
                  className="input-field font-mono"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1.5">Observații / Beneficiar</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ex. Eliberat către Serviciul Juridic / Recepție furnizor"
              className="input-field"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">
              Contrasemnătură primitor / delegat {requiresCountersign ? '(obligatoriu pe predare-primire activă) *' : '(opțional, M.25/2012)'}
            </label>
            <input
              type="text"
              value={countersignedBy}
              onChange={(e) => setCountersignedBy(e.target.value)}
              placeholder="ex. Plt. Andrei Bălan (gestionar primitor)"
              className={`input-field ${requiresCountersign && !countersignedBy.trim() ? 'input-field-error' : ''}`}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-soft">
              Anulează
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Se procesează...' : 'Confirmă operațiunea'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
