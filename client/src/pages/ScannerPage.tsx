import React, { useEffect, useRef, useState } from 'react';
import {
  ScanBarcode,
  Usb,
  Volume2,
  VolumeX,
  AlertOctagon,
  CheckCircle2,
  Plus,
  Printer,
  Edit3,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Clock,
  Sparkles,
  SlidersHorizontal,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { Product, ProductSerialUnit, ScanLog, Warehouse } from '../types';
import { BarcodeDisplay } from '../components/BarcodeDisplay';
import { useAuth } from '../context/AuthContext';

export interface ScanResultState {
  status: 'idle' | 'loading' | 'found' | 'error';
  code: string;
  source?: string;
  scannedAt?: string;
  product?: Product;
  serialUnit?: ProductSerialUnit | null;
  errorMessage?: string;
}

interface ScannerPageProps {
  scanState: ScanResultState;
  onTriggerScan: (code: string, source?: 'hid' | 'serial' | 'manual') => void;
  onClearScan: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  serialConnected: boolean;
  serialError: string | null;
  webSerialSupported: boolean;
  onConnectSerial: (baudRate: number) => void;
  onDisconnectSerial: () => void;
  warehouses: Warehouse[];
  onQuickCreateFromBarcode: (barcode: string) => void;
  onEditProduct: (product: Product) => void;
  onPrintLabel: (product: Product) => void;
  onStockOp: (product: Product, type: 'IN' | 'OUT' | 'TRANSFER') => void;
}

export const ScannerPage: React.FC<ScannerPageProps> = ({
  scanState,
  onTriggerScan,
  onClearScan,
  soundEnabled,
  onToggleSound,
  serialConnected,
  serialError,
  webSerialSupported,
  onConnectSerial,
  onDisconnectSerial,
  onQuickCreateFromBarcode,
  onEditProduct,
  onPrintLabel,
  onStockOp,
}) => {
  const { canManageStock } = useAuth();
  const [manualInput, setManualInput] = useState('');
  const [baudRate, setBaudRate] = useState(9600);
  const [logs, setLogs] = useState<ScanLog[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const loadLogs = () => {
    apiFetch<{ logs: ScanLog[] }>('/api/products/scan-logs?limit=20')
      .then((d) => setLogs(d.logs))
      .catch(() => {});
  };

  useEffect(() => {
    loadLogs();
    inputRef.current?.focus();
  }, [scanState.scannedAt]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    onTriggerScan(manualInput.trim(), 'manual');
    setManualInput('');
    inputRef.current?.focus();
  };

  return (
    <div className="space-y-6">
      {/* Header & Reader Connection Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Scanner cod de bare</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Conectează cititorul USB/Bluetooth sau Serial COM și scanează orice produs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="badge-mint py-1.5 px-3">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            USB HID activ
          </span>

          {serialConnected ? (
            <button onClick={onDisconnectSerial} className="btn-pastel-rose text-xs">
              <Usb className="w-3.5 h-3.5" /> Deconectează Serial COM
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <select
                value={baudRate}
                onChange={(e) => setBaudRate(Number(e.target.value))}
                className="input-field w-24 py-1.5 text-xs font-mono"
                title="Viteză baud cititor Serial"
              >
                <option value={9600}>9600</option>
                <option value={19200}>19200</option>
                <option value={38400}>38400</option>
                <option value={115200}>115200</option>
              </select>
              <button
                onClick={() => onConnectSerial(baudRate)}
                className="btn-soft text-xs py-1.5"
                title={
                  webSerialSupported
                    ? 'Conectare directă port Serial/COM'
                    : 'Necesită Chrome/Edge pe localhost'
                }
              >
                <Usb className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" /> Conectează cititor COM
              </button>
            </div>
          )}

          <button onClick={onToggleSound} className="btn-soft text-xs py-1.5">
            {soundEnabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Sunet ON
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5 text-slate-400" /> Sunet OFF
              </>
            )}
          </button>
        </div>
      </div>

      {serialError && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          {serialError}
        </div>
      )}

      {/* Main Scan Input Bar */}
      <div className="card p-5 space-y-3">
        <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <ScanBarcode className="w-5 h-5 text-sky-600 dark:text-sky-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              ref={inputRef}
              type="text"
              data-scanner-input="true"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Gata de scanare · apropie cititorul de codul de bare sau introdu manual și apasă Enter..."
              className="input-field pl-11 py-3 text-base font-mono"
            />
          </div>
          <button type="submit" className="btn-primary px-6 py-3">
            Caută produs
          </button>
        </form>

        {/* Built-in quick test codes */}
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
          <span>Test rapid fără cititor fizic:</span>
          <button
            type="button"
            onClick={() => onTriggerScan('2001000000018', 'hid')}
            className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-sky-100 dark:bg-night-surface dark:hover:bg-sky-950/60 text-slate-600 dark:text-slate-300 font-mono transition"
          >
            2001000000018
          </button>
          <button
            type="button"
            onClick={() => onTriggerScan('INST-IT-000101', 'hid')}
            className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-sky-100 dark:bg-night-surface dark:hover:bg-sky-950/60 text-slate-600 dark:text-slate-300 font-mono transition"
          >
            INST-IT-000101
          </button>
          <button
            type="button"
            onClick={() => onTriggerScan('INST-IT-000205', 'hid')}
            className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-sky-100 dark:bg-night-surface dark:hover:bg-sky-950/60 text-slate-600 dark:text-slate-300 font-mono transition"
          >
            INST-IT-000205
          </button>
          <button
            type="button"
            onClick={() => onTriggerScan('SER-UM01482-001', 'hid')}
            className="px-2.5 py-1 rounded-full bg-sky-100/80 hover:bg-sky-200/80 dark:bg-sky-950/50 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 font-mono transition"
          >
            SER-UM01482-001 (Serie)
          </button>
          <button
            type="button"
            onClick={() => onTriggerScan('COD-NEINREGISTRAT-999', 'hid')}
            className="px-2.5 py-1 rounded-full bg-rose-100/80 hover:bg-rose-200/80 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 font-mono transition"
          >
            Simulează cod inexistent (Eroare)
          </button>
        </div>
      </div>

      {/* Scan Result Area */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8">
          {scanState.status === 'idle' && (
            <div className="card p-12 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-sky-100/80 dark:bg-sky-900/30 text-sky-600 dark:text-sky-400 flex items-center justify-center mx-auto">
                <ScanBarcode className="w-7 h-7" strokeWidth={1.5} />
              </div>
              <h3 className="text-base font-medium">Aștept scanarea unui cod de bare</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Cititorul USB HID funcționează automat oriunde în această pagină. Dacă produsul nu
                există în baza de date, aplicația va afișa imediat mesaj de eroare și semnal sonor.
              </p>
            </div>
          )}

          {scanState.status === 'loading' && (
            <div className="card p-10 text-center text-sm text-slate-500">
              Se caută codul <span className="font-mono font-semibold">{scanState.code}</span>...
            </div>
          )}

          {/* ERROR STATE: PRODUCT NOT REGISTERED */}
          {scanState.status === 'error' && (
            <div className="card p-6 border-2 border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/30 space-y-4">
              <div className="flex items-start gap-4">
                <div className="p-3 rounded-2xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300 shrink-0">
                  <AlertOctagon className="w-7 h-7" strokeWidth={1.75} />
                </div>
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="badge-rose font-semibold">EROARE SCANARE</span>
                    <span className="text-xs text-rose-600/80 dark:text-rose-400/80 font-mono">
                      Cod: {scanState.code}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-rose-900 dark:text-rose-200">
                    {scanState.errorMessage ||
                      `Produsul cu codul de bare "${scanState.code}" nu este introdus în aplicație!`}
                  </h3>
                  <p className="text-xs text-rose-700/90 dark:text-rose-300/80">
                    Verificați codul de bare sau înregistrați acest produs în catalog pentru a-l putea
                    gestiona pe gestiuni.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                {canManageStock && (
                  <button
                    onClick={() => onQuickCreateFromBarcode(scanState.code)}
                    className="btn-primary"
                  >
                    <Plus className="w-4 h-4" /> Adaugă produs cu codul „{scanState.code}”
                  </button>
                )}
                <button onClick={onClearScan} className="btn-soft">
                  Închide alerta
                </button>
              </div>
            </div>
          )}

          {/* FOUND STATE: FULL PRODUCT DISPLAY */}
          {scanState.status === 'found' && scanState.product && (
            <div className="card p-6 space-y-5 border-emerald-200/90 dark:border-emerald-800/70">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="badge-mint">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Produs identificat
                    </span>
                    {scanState.product.sku && (
                      <span className="badge-slate font-mono">SKU: {scanState.product.sku}</span>
                    )}
                    {scanState.product.has_low_stock && (
                      <span className="badge-peach">Stoc sub prag</span>
                    )}
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                    {scanState.product.name}
                  </h3>
                  {scanState.product.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {scanState.product.description}
                    </p>
                  )}
                </div>

                <BarcodeDisplay
                  value={scanState.product.barcode}
                  format={scanState.product.barcode_format}
                  compact
                />
              </div>

              {scanState.serialUnit && (
                <div className="p-4 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/70 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="badge-sky font-semibold">Exemplar individual pe serie (Fi.-12 art. 59)</span>
                    <span className="font-mono text-xs text-sky-800 dark:text-sky-200">
                      S/N: {scanState.serialUnit.serial_number}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Nr. inventar</span>
                      <span className="font-mono font-medium">{scanState.serialUnit.inventory_number || 'N/A'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Stare tehnică</span>
                      <span className="font-medium">
                        {({
                          nou: 'Nou / Neatins',
                          in_folosinta: 'În folosință',
                          necesita_reparatii: 'Necesită reparații',
                          propus_declasare: 'Propus declasare',
                          declasat: 'Declasat',
                          casat: 'Casat',
                        } as Record<string, string>)[scanState.serialUnit.quality_status] || scanState.serialUnit.quality_status}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Deținător / Gestiune</span>
                      <span className="font-medium">
                        {scanState.serialUnit.person_name || scanState.serialUnit.warehouse_name || 'N/A'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Scadență metrologie</span>
                      <span className="font-mono font-medium">{scanState.serialUnit.metrology_due_date || 'N/A'}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Quick metrics & actions */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface">
                  <div className="text-[11px] text-slate-400">Stoc total</div>
                  <div className="text-lg font-semibold font-mono mt-0.5">
                    {scanState.product.total_quantity} {scanState.product.unit}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface">
                  <div className="text-[11px] text-slate-400">Preț unitar</div>
                  <div className="text-lg font-semibold font-mono mt-0.5">
                    {scanState.product.unit_price.toFixed(2)} {scanState.product.currency}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface col-span-2 sm:col-span-1">
                  <div className="text-[11px] text-slate-400">Valoare stoc</div>
                  <div className="text-lg font-semibold font-mono mt-0.5">
                    {scanState.product.total_value.toFixed(2)} {scanState.product.currency}
                  </div>
                </div>
              </div>

              {/* Quick Action Bar */}
              <div className="flex flex-wrap items-center gap-2">
                {canManageStock && (
                  <>
                    <button
                      onClick={() => onStockOp(scanState.product!, 'IN')}
                      className="btn-pastel-mint text-xs"
                    >
                      <ArrowDownLeft className="w-3.5 h-3.5" /> Intrare stoc
                    </button>
                    <button
                      onClick={() => onStockOp(scanState.product!, 'OUT')}
                      className="btn-pastel-rose text-xs"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" /> Ieșire stoc
                    </button>
                    <button
                      onClick={() => onStockOp(scanState.product!, 'TRANSFER')}
                      className="btn-pastel-lavender text-xs"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" /> Transfer gestiuni
                    </button>
                    <button
                      onClick={() => onEditProduct(scanState.product!)}
                      className="btn-soft text-xs py-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Editează
                    </button>
                  </>
                )}
                <button
                  onClick={() => onPrintLabel(scanState.product!)}
                  className="btn-soft text-xs py-1.5"
                >
                  <Printer className="w-3.5 h-3.5" /> Etichetă
                </button>
              </div>

              {/* Stock breakdown per gestiune */}
              <div className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-night-border">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Stoc pe gestiuni
                </h4>
                {scanState.product.stocks.length === 0 ? (
                  <p className="text-xs text-slate-400">Produsul nu are stoc alocat în nicio gestiune.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {scanState.product.stocks.map((s) => {
                      const low = s.min_quantity > 0 && s.quantity <= s.min_quantity;
                      return (
                        <div
                          key={s.id}
                          className="p-3 rounded-xl border border-slate-200/70 dark:border-night-border bg-slate-50/50 dark:bg-night-surface flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">
                              <span className="font-mono text-slate-400 mr-1.5">{s.warehouse_code}</span>
                              {s.warehouse_name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {s.shelf_location || s.warehouse_location || 'Fără locație raft'}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span
                              className={`font-mono text-sm font-semibold ${
                                low ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {s.quantity} {scanState.product!.unit}
                            </span>
                            {s.min_quantity > 0 && (
                              <div className="text-[10px] text-slate-400">min: {s.min_quantity}</div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Global & Custom Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200/70 dark:border-night-border">
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-sky-500" /> Opțiuni generale
                  </div>
                  <div className="space-y-1 text-xs">
                    {scanState.product.global_options
                      .filter((g) => g.value !== '')
                      .map((g) => (
                        <div key={g.option_id} className="flex justify-between gap-2 py-1 border-b border-slate-100 dark:border-night-border/60">
                          <span className="text-slate-400">{g.name}</span>
                          <span className="font-medium text-right">
                            {g.field_type === 'boolean' ? (g.value === 'true' ? 'Da' : 'Nu') : g.value}
                            {g.unit ? ` ${g.unit}` : ''}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <Sparkles className="w-3.5 h-3.5 text-violet-500" /> Opțiuni custom produs
                  </div>
                  {scanState.product.custom_options.length === 0 ? (
                    <p className="text-xs text-slate-400 italic">Fără opțiuni custom.</p>
                  ) : (
                    <div className="space-y-1 text-xs">
                      {scanState.product.custom_options.map((c, idx) => (
                        <div key={idx} className="flex justify-between gap-2 py-1 border-b border-slate-100 dark:border-night-border/60">
                          <span className="text-slate-400">{c.option_key}</span>
                          <span className="font-medium text-right">
                            {c.option_value}
                            {c.option_unit ? ` ${c.option_unit}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Recent Scans Log */}
        <div className="lg:col-span-4 card p-5 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-slate-400" /> Scanări recente
            </h3>
            <span className="text-[11px] text-slate-400">{logs.length} intrări</span>
          </div>

          {logs.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">Nu există scanări încă.</p>
          ) : (
            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {logs.map((log) => (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => onTriggerScan(log.scanned_code, 'manual')}
                  className="w-full text-left p-2.5 rounded-xl bg-slate-50/70 hover:bg-slate-100 dark:bg-night-surface dark:hover:bg-slate-800/70 border border-slate-200/60 dark:border-night-border transition space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-medium truncate">{log.scanned_code}</span>
                    {log.found ? (
                      <span className="badge-mint text-[10px]">Găsit</span>
                    ) : (
                      <span className="badge-rose text-[10px]">Eroare</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {log.found ? log.product_name : 'Produs neînregistrat în sistem'}
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>{log.source.toUpperCase()}</span>
                    <span>{log.created_at.slice(11, 19)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
