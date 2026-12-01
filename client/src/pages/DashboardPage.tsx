import React, { useEffect, useState } from 'react';
import {
  Package,
  Warehouse,
  Coins,
  AlertTriangle,
  ScanBarcode,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  ClipboardCheck,
  UserCheck,
  Users,
  Plus,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { AppPage } from '../types';
import { useAuth } from '../context/AuthContext';

interface DashboardData {
  kpis: {
    totalProducts: number;
    totalWarehouses: number;
    totalUnits: number;
    totalValue: number;
    lowStockCount: number;
    todayMovements: number;
    pendingUsersCount: number;
    totalPersons?: number;
    assignedUnits?: number;
  };
  lowStockItems: Array<{
    id: number;
    product_id: number;
    product_name: string;
    barcode: string;
    unit: string;
    warehouse_code: string;
    warehouse_name: string;
    quantity: number;
    min_quantity: number;
  }>;
  warehouseBreakdown: Array<{
    id: number;
    code: string;
    name: string;
    location: string;
    manager_name: string;
    active_products: number;
    total_units: number;
    total_value: number;
    low_stock_count: number;
  }>;
  recentMovements: Array<{
    id: number;
    movement_type: 'IN' | 'OUT' | 'TRANSFER' | 'ADJUST';
    quantity: number;
    document_no: string;
    product_name: string;
    unit: string;
    from_warehouse_code?: string;
    to_warehouse_code?: string;
    user_name?: string;
    created_at: string;
  }>;
}

interface DashboardPageProps {
  onNavigate: (page: AppPage) => void;
  onOpenNewProduct: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onNavigate, onOpenNewProduct }) => {
  const { isAdmin, canManageStock } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<DashboardData>('/api/dashboard')
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 w-48 bg-slate-200 dark:bg-night-card rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 card" />
          ))}
        </div>
      </div>
    );
  }

  const maxWhVal = Math.max(1, ...data.warehouseBreakdown.map((w) => Number(w.total_value || 0)));

  const moveIcon = (t: string) => {
    if (t === 'IN')
      return (
        <span className="p-1.5 rounded-lg bg-emerald-100/90 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
          <ArrowDownLeft className="w-3.5 h-3.5" />
        </span>
      );
    if (t === 'OUT')
      return (
        <span className="p-1.5 rounded-lg bg-rose-100/90 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
          <ArrowUpRight className="w-3.5 h-3.5" />
        </span>
      );
    if (t === 'TRANSFER')
      return (
        <span className="p-1.5 rounded-lg bg-violet-100/90 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300">
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </span>
      );
    return (
      <span className="p-1.5 rounded-lg bg-amber-100/90 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
        <ClipboardCheck className="w-3.5 h-3.5" />
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Panou principal</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Situația stocurilor pe gestiuni și activitatea recentă.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => onNavigate('scanner')} className="btn-pastel-mint">
            <ScanBarcode className="w-4 h-4" /> Deschide scanner
          </button>
          <button onClick={() => onNavigate('persons')} className="btn-pastel-lavender">
            <Users className="w-4 h-4" /> Inventar pe persoană
          </button>
          {canManageStock && (
            <button onClick={onOpenNewProduct} className="btn-primary">
              <Plus className="w-4 h-4" /> Produs nou
            </button>
          )}
        </div>
      </div>

      {/* Pending user approval banner for Admin */}
      {isAdmin && data.kpis.pendingUsersCount > 0 && (
        <div className="card px-4 py-3 bg-amber-50/70 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="p-2 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300">
              <UserCheck className="w-4 h-4" />
            </span>
            <div>
              <div className="text-sm font-medium text-amber-900 dark:text-amber-200">
                {data.kpis.pendingUsersCount}{' '}
                {data.kpis.pendingUsersCount === 1
                  ? 'cont nou așteaptă aprobare'
                  : 'conturi noi așteaptă aprobare'}
              </div>
              <div className="text-xs text-amber-700/80 dark:text-amber-300/80">
                Revizuiește cererile de înregistrare și alocă rolul corespunzător.
              </div>
            </div>
          </div>
          <button onClick={() => onNavigate('admin')} className="btn-pastel-peach text-xs">
            Vezi cererile
          </button>
        </div>
      )}

      {/* Minimalist KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Produse în catalog</p>
            <p className="text-2xl font-semibold mt-1 tabular-nums">{data.kpis.totalProducts}</p>
            <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
              {data.kpis.totalUnits} unități totale
            </p>
          </div>
          <span className="p-3 rounded-2xl bg-sky-100/80 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300">
            <Package className="w-5 h-5" strokeWidth={1.75} />
          </span>
        </div>

        <div className="card p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Gestiuni active</p>
            <p className="text-2xl font-semibold mt-1 tabular-nums">{data.kpis.totalWarehouses}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {data.kpis.todayMovements} mișcări azi
            </p>
          </div>
          <span className="p-3 rounded-2xl bg-violet-100/80 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300">
            <Warehouse className="w-5 h-5" strokeWidth={1.75} />
          </span>
        </div>

        <div className="card p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Valoare totală stoc</p>
            <p className="text-2xl font-semibold mt-1 tabular-nums">
              {data.kpis.totalValue.toLocaleString('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">RON (toate gestiunile)</p>
          </div>
          <span className="p-3 rounded-2xl bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
            <Coins className="w-5 h-5" strokeWidth={1.75} />
          </span>
        </div>

        <div className="card p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Alerte stoc minim</p>
            <p className="text-2xl font-semibold mt-1 tabular-nums">{data.kpis.lowStockCount}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {data.kpis.lowStockCount > 0 ? 'Necesită reaprovizionare' : 'Toate stocurile OK'}
            </p>
          </div>
          <span
            className={`p-3 rounded-2xl ${
              data.kpis.lowStockCount > 0
                ? 'bg-rose-100/80 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300'
                : 'bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            <AlertTriangle className="w-5 h-5" strokeWidth={1.75} />
          </span>
        </div>
      </div>

      {/* Content 2 columns */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Gestiuni distribution */}
        <div className="lg:col-span-7 card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Situație pe gestiuni</h3>
            <button
              onClick={() => onNavigate('warehouses')}
              className="text-xs text-sky-600 dark:text-sky-400 hover:underline"
            >
              Deschide gestiuni →
            </button>
          </div>

          <div className="space-y-3.5">
            {data.warehouseBreakdown.map((w) => {
              const pct = Math.max(4, Math.round((Number(w.total_value || 0) / maxWhVal) * 100));
              return (
                <div key={w.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-night-surface text-slate-600 dark:text-slate-300">
                        {w.code}
                      </span>
                      <span className="font-medium truncate">{w.name}</span>
                      {Number(w.low_stock_count) > 0 && (
                        <span className="badge-rose">{w.low_stock_count} sub prag</span>
                      )}
                    </div>
                    <span className="font-mono text-slate-600 dark:text-slate-300 shrink-0 ml-2">
                      {Number(w.total_value || 0).toLocaleString('ro-RO', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      RON
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-night-surface overflow-hidden">
                    <div
                      className="h-full rounded-full bg-sky-300 dark:bg-sky-600/80 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {w.active_products} produse · {w.total_units} unități
                    </span>
                    <span>{w.manager_name || w.location}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Low stock alerts */}
        <div className="lg:col-span-5 card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Stoc sub pragul minim</h3>
            <span className="badge-peach">{data.lowStockItems.length} alerte</span>
          </div>

          {data.lowStockItems.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              Nicio alertă de stoc minim în acest moment.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {data.lowStockItems.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-xl bg-rose-50/60 dark:bg-rose-950/25 border border-rose-200/70 dark:border-rose-900/50 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{item.product_name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {item.warehouse_code} · {item.warehouse_name}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs font-semibold text-rose-700 dark:text-rose-300">
                      {item.quantity} / {item.min_quantity} {item.unit}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent movements */}
      <div className="card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Ultimele mișcări de stoc</h3>
          <button
            onClick={() => onNavigate('movements')}
            className="text-xs text-sky-600 dark:text-sky-400 hover:underline"
          >
            Vezi tot istoricul →
          </button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-night-border">
          {data.recentMovements.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">Nu există mișcări înregistrate.</p>
          ) : (
            data.recentMovements.map((m) => (
              <div key={m.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 min-w-0">
                  {moveIcon(m.movement_type)}
                  <div className="min-w-0">
                    <div className="font-medium truncate">{m.product_name}</div>
                    <div className="text-[11px] text-slate-400">
                      {m.document_no} · {m.from_warehouse_code ? `${m.from_warehouse_code} → ` : ''}
                      {m.to_warehouse_code || ''} · {m.user_name || 'Sistem'}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono font-semibold">
                    {m.movement_type === 'OUT' ? '-' : m.movement_type === 'IN' ? '+' : ''}
                    {m.quantity} {m.unit}
                  </div>
                  <div className="text-[10px] text-slate-400">{m.created_at.slice(0, 16)}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
