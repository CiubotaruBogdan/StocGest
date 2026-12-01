import React, { useEffect, useState } from 'react';
import { Wand2, Printer, Save, Plus, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../api/client';
import { BarcodeFormat, Product } from '../types';
import { BarcodeDisplay } from '../components/BarcodeDisplay';
import { useAuth } from '../context/AuthContext';

interface BarcodeGeneratorPageProps {
  products: Product[];
  onRefresh: () => void;
  onPrintLabel: (product: Product) => void;
  onCreateProductWithCode: (code: string) => void;
}

export const BarcodeGeneratorPage: React.FC<BarcodeGeneratorPageProps> = ({
  products,
  onRefresh,
  onPrintLabel,
  onCreateProductWithCode,
}) => {
  const { canManageStock } = useAuth();

  // Part 1: Standalone generator
  const [format, setFormat] = useState<BarcodeFormat>('CODE128');
  const [prefix, setPrefix] = useState('INST');
  const [generatedCode, setGeneratedCode] = useState('INST-000001');
  const [currentSequence, setCurrentSequence] = useState<number>(1);
  const [customLabel, setCustomLabel] = useState('Etichetă produs instituție');
  const [loadingGen, setLoadingGen] = useState(false);

  useEffect(() => {
    const qs = new URLSearchParams({ format, prefix });
    apiFetch<{ barcode: string; sequence: number }>(`/api/products/next-barcode?${qs.toString()}`)
      .then((res) => {
        setGeneratedCode(res.barcode);
        setCurrentSequence(res.sequence);
      })
      .catch(() => {});
  }, [format, prefix]);

  // Part 2: Assign/Regenerate for existing product
  const [selectedProdId, setSelectedProdId] = useState<number>(products[0]?.id || 0);
  const [savingProd, setSavingProd] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const selectedProduct = products.find((p) => p.id === selectedProdId);

  const handleGenerate = async () => {
    setLoadingGen(true);
    setSavedNotice(null);
    try {
      const res = await apiFetch<{ barcode: string; sequence: number }>('/api/products/generate-barcode', {
        method: 'POST',
        body: JSON.stringify({ format, prefix }),
      });
      setGeneratedCode(res.barcode);
      setCurrentSequence(res.sequence);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la generare.');
    } finally {
      setLoadingGen(false);
    }
  };

  const handleAssignToProduct = async () => {
    if (!selectedProduct || !generatedCode.trim()) return;
    setSavingProd(true);
    setSavedNotice(null);
    try {
      await apiFetch(`/api/products/${selectedProduct.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          barcode: generatedCode.trim(),
          barcode_format: format,
        }),
      });
      setSavedNotice(`Codul "${generatedCode}" a fost salvat pentru "${selectedProduct.name}".`);
      onRefresh();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la actualizarea codului.');
    } finally {
      setSavingProd(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Generator coduri de bare</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Generează coduri unice incrementale (ex. INST-000001, INST-000002 sau EAN-13 secvențial), descarcă PNG/SVG sau tipărește etichete.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Generator Controls */}
        <div className="lg:col-span-6 card p-5 space-y-4">
          <h3 className="text-sm font-semibold">Generare cod nou</h3>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Format cod de bare</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as BarcodeFormat)}
                className="input-field"
              >
                <option value="CODE128">CODE 128 (Recomandat)</option>
                <option value="EAN13">EAN-13 (13 cifre)</option>
                <option value="CODE39">CODE 39</option>
                <option value="QR">QR Code</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {format === 'EAN13' ? 'Prefix EAN (200-299)' : 'Prefix instituție'}
              </label>
              <input
                type="text"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                disabled={format === 'EAN13'}
                placeholder="INST"
                className="input-field font-mono"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium">Valoare cod de bare (incremental)</label>
              <span className="badge-sky text-[10px] font-mono">Secvență #{currentSequence}</span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={generatedCode}
                onChange={(e) => setGeneratedCode(e.target.value)}
                className="input-field font-mono flex-1"
              />
              <button onClick={handleGenerate} disabled={loadingGen} className="btn-pastel-lavender">
                <Wand2 className="w-4 h-4" />
                {loadingGen ? '...' : 'Următorul cod'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Text etichetă previzualizare</label>
            <input
              type="text"
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              className="input-field"
            />
          </div>

          <div className="p-6 rounded-2xl bg-slate-50 dark:bg-night-surface border border-slate-200/70 dark:border-night-border flex flex-col items-center justify-center">
            <BarcodeDisplay
              value={generatedCode}
              format={format}
              label={customLabel}
              showDownloads
            />
          </div>

          {canManageStock && (
            <div className="pt-2 border-t border-slate-200/70 dark:border-night-border space-y-3">
              <button
                onClick={() => onCreateProductWithCode(generatedCode)}
                className="btn-primary w-full"
              >
                <Plus className="w-4 h-4" /> Creează un produs nou cu acest cod
              </button>

              {products.length > 0 && (
                <div className="space-y-2 pt-2">
                  <label className="block text-xs text-slate-500">
                    Sau alocă acest cod unui produs existent:
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={selectedProdId}
                      onChange={(e) => setSelectedProdId(Number(e.target.value))}
                      className="input-field flex-1 text-xs"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.barcode})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={handleAssignToProduct}
                      disabled={savingProd}
                      className="btn-pastel-mint text-xs"
                    >
                      <Save className="w-3.5 h-3.5" /> Alocă
                    </button>
                  </div>
                </div>
              )}

              {savedNotice && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{savedNotice}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Product Label Quick Printer List */}
        <div className="lg:col-span-6 card p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold">Etichete rapide produse existente</h3>
            <p className="text-xs text-slate-400">
              Selectează orice produs pentru a tipări instant o coală de etichete sau etichete termice.
            </p>
          </div>

          <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
            {products.map((p) => (
              <div
                key={p.id}
                className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-night-surface border border-slate-200/70 dark:border-night-border flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">{p.name}</div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="font-mono text-[11px] text-slate-500">{p.barcode}</span>
                    <span className="badge-sky text-[10px] py-0">{p.barcode_format}</span>
                  </div>
                </div>
                <button
                  onClick={() => onPrintLabel(p)}
                  className="btn-soft text-xs py-1.5 shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" /> Tipărește
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
