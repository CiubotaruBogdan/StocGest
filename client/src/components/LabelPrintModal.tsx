import React, { useState } from 'react';
import { X, Printer } from 'lucide-react';
import { Product } from '../types';
import { BarcodeDisplay } from './BarcodeDisplay';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface LabelPrintModalProps {
  product: Product;
  onClose: () => void;
}

export const LabelPrintModal: React.FC<LabelPrintModalProps> = ({ product, onClose }) => {
  const [copies, setCopies] = useState(6);
  const [columns, setColumns] = useState(3);
  const [showPrice, setShowPrice] = useState(false);
  const [showSku, setShowSku] = useState(true);
  useEscapeKey(onClose);

  const items = Array.from({ length: Math.max(1, Math.min(48, copies)) });

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="card w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
          <div>
            <h3 className="text-base font-semibold">Tipărire etichete cod de bare</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {product.name} · <span className="font-mono">{product.barcode}</span>
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 bg-slate-50/70 dark:bg-night-surface border-b border-slate-200/80 dark:border-night-border flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Nr. etichete:</span>
            <input
              type="number"
              min={1}
              max={48}
              value={copies}
              onChange={(e) => setCopies(Number(e.target.value) || 1)}
              className="input-field w-20 py-1 text-center"
            />
          </label>
          <label className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">Coloană/pagină:</span>
            <select
              value={columns}
              onChange={(e) => setColumns(Number(e.target.value))}
              className="input-field w-28 py-1"
            >
              <option value={1}>1 (Termică)</option>
              <option value={2}>2 coloane</option>
              <option value={3}>3 coloane</option>
              <option value={4}>4 coloane</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={showSku}
              onChange={(e) => setShowSku(e.target.checked)}
              className="rounded"
            />
            <span>Afișează SKU</span>
          </label>
          <label className="flex items-center gap-1.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={showPrice}
              onChange={(e) => setShowPrice(e.target.checked)}
              className="rounded"
            />
            <span>Afișează preț</span>
          </label>

          <button onClick={() => window.print()} className="btn-primary ml-auto">
            <Printer className="w-4 h-4" /> Tipărește etichete
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 bg-slate-100/70 dark:bg-night-bg">
          <div
            id="print-labels-area"
            className="grid gap-3 bg-white p-4 rounded-xl border border-slate-200"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {items.map((_, idx) => (
              <div
                key={idx}
                className="border border-solid border-slate-300 rounded-lg p-2.5 flex flex-col items-center justify-center text-center bg-white text-slate-900 break-inside-avoid"
              >
                <div className="text-xs font-semibold leading-tight line-clamp-2 mb-1">
                  {product.name}
                </div>
                <BarcodeDisplay
                  value={product.barcode}
                  format={product.barcode_format}
                  compact
                />
                <div className="flex items-center justify-center gap-2 text-[10px] text-slate-600 mt-1">
                  {showSku && product.sku && <span className="font-mono">SKU: {product.sku}</span>}
                  {showPrice && (
                    <span className="font-semibold">
                      {product.unit_price.toFixed(2)} {product.currency}/{product.unit}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
