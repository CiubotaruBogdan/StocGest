import React, { useEffect, useState } from 'react';
import { X, Wand2, Plus, Trash2, Sparkles, SlidersHorizontal, Warehouse as WarehouseIcon, Scale } from 'lucide-react';
import { apiFetch } from '../api/client';
import {
  BarcodeFormat,
  DepreciationNomenclatureItem,
  GlobalOption,
  Product,
  ProductCustomOption,
  Warehouse,
} from '../types';
import { BarcodeDisplay } from './BarcodeDisplay';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface ProductFormModalProps {
  product?: Product | null;
  prefillBarcode?: string;
  globalOptions: GlobalOption[];
  warehouses: Warehouse[];
  defaultBarcodeFormat?: BarcodeFormat;
  onClose: () => void;
  onSaved: (product: Product) => void;
}

interface InitialStockRow {
  warehouse_id: number;
  quantity: string;
  min_quantity: string;
  shelf_location: string;
}

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  product,
  prefillBarcode,
  globalOptions,
  warehouses,
  defaultBarcodeFormat = 'CODE128',
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(product);
  useEscapeKey(onClose);

  const [name, setName] = useState(product?.name || '');
  const [barcode, setBarcode] = useState(product?.barcode || prefillBarcode || '');
  const [barcodeFormat, setBarcodeFormat] = useState<BarcodeFormat>(
    product?.barcode_format || defaultBarcodeFormat
  );
  const [sku, setSku] = useState(product?.sku || '');
  const [unit, setUnit] = useState(product?.unit || 'buc');
  const [unitPrice, setUnitPrice] = useState(String(product?.unit_price ?? 0));
  const [description, setDescription] = useState(product?.description || '');

  // Clasificare MApN (v1.5.0)
  const [natoClass, setNatoClass] = useState<string>(product?.nato_class || 'CLASA_II');
  const [accountingCategory, setAccountingCategory] = useState<string>(product?.accounting_category || 'obiect_inventar');
  const [regime, setRegime] = useState<string>(product?.regime || 'serviciu');
  const [qualityStatus, setQualityStatus] = useState<string>(product?.quality_status || 'nou');
  const [isSerialized, setIsSerialized] = useState<boolean>(Boolean(product?.is_serialized));
  const [normLifespanMonths, setNormLifespanMonths] = useState<string>(String(product?.norm_lifespan_months ?? 0));
  const [requiredQty, setRequiredQty] = useState<string>(String(product?.required_qty ?? 0));
  const [expiryDate, setExpiryDate] = useState<string>(product?.expiry_date || '');
  const [metrologyDueDate, setMetrologyDueDate] = useState<string>(product?.metrology_due_date || '');
  const [classificationCode, setClassificationCode] = useState<string>(product?.classification_code || '');
  const [depreciationYears, setDepreciationYears] = useState<string>(String(product?.depreciation_years ?? 0));
  const [commissioningDate, setCommissioningDate] = useState<string>(product?.commissioning_date || '');
  const [nomSearch, setNomSearch] = useState<string>('');
  const [nomenclature, setNomenclature] = useState<DepreciationNomenclatureItem[]>([]);

  useEffect(() => {
    apiFetch<{ items: DepreciationNomenclatureItem[] }>('/api/compliance/nomenclature?limit=600')
      .then((res) => setNomenclature(res.items || []))
      .catch(() => {});
  }, []);

  const selectedNom = nomenclature.find(
    (n) => n.code.toLowerCase() === classificationCode.trim().toLowerCase()
  );
  const filteredNom = nomSearch.trim()
    ? nomenclature
        .filter((n) => {
          const q = nomSearch.trim().toLowerCase();
          return n.code.toLowerCase().includes(q) || n.name.toLowerCase().includes(q);
        })
        .slice(0, 60)
    : nomenclature.slice(0, 60);

  // Global option values initialized from product or option defaults
  const [globalValues, setGlobalValues] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const opt of globalOptions) {
      map[String(opt.id)] = product?.global_option_values?.[String(opt.id)] ?? opt.default_value ?? '';
    }
    return map;
  });

  // Per-product custom options
  const [customOptions, setCustomOptions] = useState<ProductCustomOption[]>(
    product?.custom_options?.length ? product.custom_options : []
  );

  // Initial stock allocation (for new product creation)
  const [initialStocks, setInitialStocks] = useState<InitialStockRow[]>(() =>
    !isEdit && warehouses.length > 0
      ? [{ warehouse_id: warehouses[0].id, quantity: '0', min_quantity: '0', shelf_location: '' }]
      : []
  );

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGenerateBarcode = async () => {
    setGenerating(true);
    setError(null);
    try {
      const res = await apiFetch<{ barcode: string; format: BarcodeFormat }>(
        '/api/products/generate-barcode',
        {
          method: 'POST',
          body: JSON.stringify({ format: barcodeFormat }),
        }
      );
      setBarcode(res.barcode);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Eroare la generarea codului.');
    } finally {
      setGenerating(false);
    }
  };

  const addCustomOption = () => {
    setCustomOptions((prev) => [...prev, { option_key: '', option_value: '', option_unit: '' }]);
  };

  const updateCustomOption = (index: number, field: keyof ProductCustomOption, val: string) => {
    setCustomOptions((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: val } : item)));
  };

  const removeCustomOption = (index: number) => {
    setCustomOptions((prev) => prev.filter((_, i) => i !== index));
  };

  const addInitialStockRow = () => {
    const usedIds = new Set(initialStocks.map((r) => r.warehouse_id));
    const available = warehouses.find((w) => !usedIds.has(w.id));
    if (!available) return;
    setInitialStocks((prev) => [
      ...prev,
      { warehouse_id: available.id, quantity: '0', min_quantity: '0', shelf_location: '' },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Introduceți denumirea produsului.');
      return;
    }
    if (!barcode.trim()) {
      setError('Introduceți sau generați un cod de bare.');
      return;
    }

    const cleanedCustom = customOptions
      .filter((c) => c.option_key.trim() !== '')
      .map((c) => ({
        option_key: c.option_key.trim(),
        option_value: c.option_value.trim(),
        option_unit: c.option_unit.trim(),
      }));

    const payload: Record<string, unknown> = {
      name: name.trim(),
      barcode: barcode.trim(),
      barcode_format: barcodeFormat,
      sku: sku.trim() || null,
      unit: unit.trim() || 'buc',
      unit_price: Math.max(0, Number(unitPrice) || 0),
      description: description.trim(),
      nato_class: natoClass,
      accounting_category: accountingCategory,
      regime,
      quality_status: qualityStatus,
      is_serialized: isSerialized,
      norm_lifespan_months: Math.max(0, Math.round(Number(normLifespanMonths) || 0)),
      required_qty: Math.max(0, Number(requiredQty) || 0),
      expiry_date: expiryDate,
      metrology_due_date: metrologyDueDate,
      classification_code: classificationCode.trim(),
      depreciation_years: Math.max(0, Math.round(Number(depreciationYears) || 0)),
      commissioning_date: commissioningDate,
      global_option_values: globalValues,
      custom_options: cleanedCustom,
    };

    if (!isEdit) {
      payload.initial_stocks = initialStocks.map((s) => ({
        warehouse_id: Number(s.warehouse_id),
        quantity: Math.max(0, Number(s.quantity) || 0),
        min_quantity: Math.max(0, Number(s.min_quantity) || 0),
        shelf_location: s.shelf_location.trim(),
      }));
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ product: Product }>(
        isEdit ? `/api/products/${product!.id}` : '/api/products',
        {
          method: isEdit ? 'PUT' : 'POST',
          body: JSON.stringify(payload),
        }
      );
      onSaved(res.product);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Eroare la salvarea produsului.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="card w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-night-border">
          <div>
            <h3 className="text-base font-semibold">
              {isEdit ? 'Editare produs' : 'Adăugare produs nou'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Configurează codul de bare, opțiunile generale și caracteristicile custom.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* 1. Date de bază & Cod de bare */}
          <div className="space-y-4">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Informații produs & Cod de bare
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium mb-1.5">Denumire produs *</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="ex. Hârtie Copier A4 80g/mp"
                  className="input-field"
                  required
                />
              </div>

              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium mb-1.5">Format cod</label>
                  <select
                    value={barcodeFormat}
                    onChange={(e) => setBarcodeFormat(e.target.value as BarcodeFormat)}
                    className="input-field"
                  >
                    <option value="CODE128">CODE 128</option>
                    <option value="EAN13">EAN-13</option>
                    <option value="CODE39">CODE 39</option>
                    <option value="QR">QR Code</option>
                  </select>
                </div>
                <div className="sm:col-span-6">
                  <label className="block text-xs font-medium mb-1.5">Cod de bare *</label>
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="Scanați sau generați cod..."
                    className="input-field font-mono"
                    required
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="button"
                    onClick={handleGenerateBarcode}
                    disabled={generating}
                    className="btn-pastel-lavender w-full py-2"
                  >
                    <Wand2 className="w-4 h-4" />
                    {generating ? 'Generez...' : 'Generează'}
                  </button>
                </div>
              </div>

              {barcode.trim() && (
                <div className="md:col-span-2 flex justify-center py-2 bg-slate-50/70 dark:bg-night-surface rounded-xl border border-slate-200/70 dark:border-night-border">
                  <BarcodeDisplay value={barcode} format={barcodeFormat} compact />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1.5">SKU / Cod intern (opțional)</label>
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="ex. PAP-A4-80"
                  className="input-field font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1.5">Unitate măsură</label>
                  <input
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="buc, top, set..."
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5">Preț unitar (RON)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    className="input-field font-mono"
                  />
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium mb-1.5">Descriere</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Detalii suplimentare despre produs..."
                  className="input-field"
                />
              </div>
            </div>
          </div>

          {/* 1b. Clasificare MApN / NATO și parametri normativi */}
          <div className="space-y-3 pt-4 border-t border-slate-200/70 dark:border-night-border">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-sky-100/80 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300">
                <Scale className="w-3.5 h-3.5" />
              </span>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Clasificare MApN și parametri normativi (Fi.-12 / M.87/2009)
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1.5">Clasă materiale NATO / MApN</label>
                <select value={natoClass} onChange={(e) => setNatoClass(e.target.value)} className="input-field text-xs">
                  <option value="CLASA_I">Clasa I (Apă, rații hrană)</option>
                  <option value="CLASA_II">Clasa a II-a (Echipament, CIS, tehnică)</option>
                  <option value="CLASA_III">Clasa a III-a (Carburanți, lubrifianți)</option>
                  <option value="CLASA_III_A">Clasa a III-a A (Aviație)</option>
                  <option value="CLASA_IV">Clasa a IV-a (Construcții, cazarmare)</option>
                  <option value="CLASA_V">Clasa a V-a (Muniții, explozivi)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Categorie evidență contabilă</label>
                <select value={accountingCategory} onChange={(e) => setAccountingCategory(e.target.value)} className="input-field text-xs">
                  <option value="mijloc_fix">Mijloc fix</option>
                  <option value="obiect_inventar">Obiect de inventar</option>
                  <option value="consumabil">Material consumabil</option>
                  <option value="stoc_rezerva">Stoc rezervă operativă</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Regim gestiune (31.12)</label>
                <select value={regime} onChange={(e) => setRegime(e.target.value)} className="input-field text-xs">
                  <option value="serviciu">La serviciu / uz curent</option>
                  <option value="stoc">La stoc (rezervă / intangibil)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Stare tehnică implicită</label>
                <select value={qualityStatus} onChange={(e) => setQualityStatus(e.target.value)} className="input-field text-xs">
                  <option value="nou">Nou</option>
                  <option value="in_folosinta">În folosință</option>
                  <option value="necesita_reparatii">Cu nevoi de reparații</option>
                  <option value="propus_declasare">Propus declasare / casare</option>
                  <option value="custodie">În custodie</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Durată normată M.87/2009 (luni)</label>
                <input
                  type="number"
                  min="0"
                  value={normLifespanMonths}
                  onChange={(e) => setNormLifespanMonths(e.target.value)}
                  placeholder="ex. 36"
                  className="input-field text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Necesar tabel înzestrare (31.12)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={requiredQty}
                  onChange={(e) => setRequiredQty(e.target.value)}
                  placeholder="0"
                  className="input-field text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Dată expirare / termen valabilitate</label>
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="input-field text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Scadență verificare metrologică</label>
                <input
                  type="date"
                  value={metrologyDueDate}
                  onChange={(e) => setMetrologyDueDate(e.target.value)}
                  className="input-field text-xs"
                />
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 py-2 px-3 rounded-xl border border-slate-200 dark:border-night-border bg-slate-50/50 dark:bg-night-surface cursor-pointer w-full">
                  <input
                    type="checkbox"
                    checked={isSerialized}
                    onChange={(e) => setIsSerialized(e.target.checked)}
                    className="rounded"
                  />
                  <span className="text-xs font-medium">Evidență pe serii individuale</span>
                </label>
              </div>
            </div>

            {/* Amortizare reglementată HG nr. 2139/2004 */}
            <div className="p-3.5 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50 space-y-3">
              <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                Amortizare reglementată (HG nr. 2139/2004 & OG nr. 81/2003)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-medium mb-1">Căutare cod nomenclator HG 2139</label>
                  <input
                    type="text"
                    value={nomSearch}
                    onChange={(e) => setNomSearch(e.target.value)}
                    placeholder="Caută după cod (ex. 2.2.9) sau denumire..."
                    className="input-field text-xs mb-1.5"
                  />
                  <select
                    value={classificationCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      setClassificationCode(code);
                      const found = nomenclature.find((n) => n.code === code);
                      if (found) {
                        setDepreciationYears(String(found.default_years));
                        if (!Number(normLifespanMonths)) {
                          setNormLifespanMonths(String(found.default_years * 12));
                        }
                      }
                    }}
                    className="input-field text-xs"
                  >
                    <option value="">Fără încadrare HG 2139/2004</option>
                    {selectedNom && !filteredNom.some((n) => n.code === selectedNom.code) && (
                      <option value={selectedNom.code}>
                        {selectedNom.code} | {selectedNom.name} ({selectedNom.min_years}..{selectedNom.max_years} ani)
                      </option>
                    )}
                    {filteredNom.map((n) => (
                      <option key={n.id} value={n.code}>
                        {n.code} | {n.name.slice(0, 65)} ({n.min_years}..{n.max_years} ani)
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium mb-1">
                    Durată amortizare (ani)
                    {selectedNom ? ` [${selectedNom.min_years}-${selectedNom.max_years}]` : ''}
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={depreciationYears}
                    onChange={(e) => setDepreciationYears(e.target.value)}
                    placeholder="ex. 4"
                    className="input-field text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium mb-1">Dată punere în funcțiune (PIF)</label>
                  <input
                    type="date"
                    value={commissioningDate}
                    onChange={(e) => setCommissioningDate(e.target.value)}
                    className="input-field text-xs"
                  />
                </div>
              </div>
              {selectedNom && (
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  Încadrare: <strong>{selectedNom.code}</strong> ({selectedNom.source_norm}): {selectedNom.name} (interval reglementat {selectedNom.min_years} la {selectedNom.max_years} ani).
                </div>
              )}
            </div>
          </div>

          {/* 2. Opțiuni Generale Customizabile */}
          {globalOptions.length > 0 && (
            <div className="space-y-3 pt-4 border-t border-slate-200/70 dark:border-night-border">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-sky-100/80 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </span>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Opțiuni generale configurabile
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {globalOptions.map((opt) => {
                  const val = globalValues[String(opt.id)] ?? '';
                  return (
                    <div key={opt.id}>
                      <label className="block text-xs font-medium mb-1.5">
                        {opt.name}
                        {opt.unit && <span className="text-slate-400 ml-1">({opt.unit})</span>}
                        {opt.is_required && <span className="text-rose-500 ml-1">*</span>}
                      </label>
                      {opt.field_type === 'select' ? (
                        <select
                          value={val}
                          required={opt.is_required}
                          onChange={(e) =>
                            setGlobalValues((prev) => ({ ...prev, [String(opt.id)]: e.target.value }))
                          }
                          className="input-field"
                        >
                          <option value="">Selectează...</option>
                          {opt.options.map((choice) => (
                            <option key={choice} value={choice}>
                              {choice}
                            </option>
                          ))}
                        </select>
                      ) : opt.field_type === 'boolean' ? (
                        <label className="flex items-center gap-2.5 py-2 px-3 rounded-xl border border-slate-200 dark:border-night-border bg-slate-50/50 dark:bg-night-surface cursor-pointer">
                          <input
                            type="checkbox"
                            checked={val === 'true'}
                            onChange={(e) =>
                              setGlobalValues((prev) => ({
                                ...prev,
                                [String(opt.id)]: e.target.checked ? 'true' : 'false',
                              }))
                            }
                            className="rounded"
                          />
                          <span className="text-sm">{val === 'true' ? 'Da' : 'Nu'}</span>
                        </label>
                      ) : (
                        <input
                          type={opt.field_type === 'number' ? 'number' : opt.field_type === 'date' ? 'date' : 'text'}
                          value={val}
                          required={opt.is_required}
                          onChange={(e) =>
                            setGlobalValues((prev) => ({ ...prev, [String(opt.id)]: e.target.value }))
                          }
                          className="input-field"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. Opțiuni Custom / Produs */}
          <div className="space-y-3 pt-4 border-t border-slate-200/70 dark:border-night-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-violet-100/80 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300">
                  <Sparkles className="w-3.5 h-3.5" />
                </span>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Opțiuni custom specifice produsului
                </h4>
              </div>
              <button type="button" onClick={addCustomOption} className="btn-pastel-lavender text-xs py-1 px-2.5">
                <Plus className="w-3.5 h-3.5" /> Adaugă opțiune custom
              </button>
            </div>

            {customOptions.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 italic">
                Nicio opțiune custom adăugată (ex: Memorie RAM, Serie, Gramaj, Culoare).
              </p>
            ) : (
              <div className="space-y-2">
                {customOptions.map((c, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      placeholder="Proprietate (ex. Gramaj)"
                      value={c.option_key}
                      onChange={(e) => updateCustomOption(idx, 'option_key', e.target.value)}
                      className="input-field col-span-4 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Valoare (ex. 80)"
                      value={c.option_value}
                      onChange={(e) => updateCustomOption(idx, 'option_value', e.target.value)}
                      className="input-field col-span-5 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Unit. (opț.)"
                      value={c.option_unit}
                      onChange={(e) => updateCustomOption(idx, 'option_unit', e.target.value)}
                      className="input-field col-span-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => removeCustomOption(idx)}
                      className="col-span-1 p-2 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. Stoc inițial pe gestiuni (doar la creare produs) */}
          {!isEdit && warehouses.length > 0 && (
            <div className="space-y-3 pt-4 border-t border-slate-200/70 dark:border-night-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                    <WarehouseIcon className="w-3.5 h-3.5" />
                  </span>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Alocare inițială pe gestiuni
                  </h4>
                </div>
                {initialStocks.length < warehouses.length && (
                  <button type="button" onClick={addInitialStockRow} className="btn-pastel-mint text-xs py-1 px-2.5">
                    <Plus className="w-3.5 h-3.5" /> Încă o gestiune
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {initialStocks.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={row.warehouse_id}
                      onChange={(e) =>
                        setInitialStocks((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, warehouse_id: Number(e.target.value) } : r))
                        )
                      }
                      className="input-field col-span-4 text-xs"
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} · {w.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Cantitate"
                      value={row.quantity}
                      onChange={(e) =>
                        setInitialStocks((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                        )
                      }
                      className="input-field col-span-2 text-xs font-mono"
                    />
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Stoc minim"
                      value={row.min_quantity}
                      onChange={(e) =>
                        setInitialStocks((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, min_quantity: e.target.value } : r))
                        )
                      }
                      className="input-field col-span-2 text-xs font-mono"
                    />
                    <input
                      type="text"
                      placeholder="Raft / Locație"
                      value={row.shelf_location}
                      onChange={(e) =>
                        setInitialStocks((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, shelf_location: e.target.value } : r))
                        )
                      }
                      className="input-field col-span-3 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setInitialStocks((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 p-2 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200/70 dark:border-night-border">
            <button type="button" onClick={onClose} className="btn-soft">
              Anulează
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Se salvează...' : isEdit ? 'Salvează modificările' : 'Salvează produs'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
