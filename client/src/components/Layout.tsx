import React, { useState } from 'react';
import {
  LayoutDashboard,
  ScanBarcode,
  Package,
  Warehouse,
  Users,
  ClipboardCheck,
  Barcode,
  SlidersHorizontal,
  History,
  ShieldCheck,
  Scale,
  FileSearch,
  LogOut,
  Menu,
  X,
  Search,
} from 'lucide-react';
import { AppPage } from '../types';
import { useAuth } from '../context/AuthContext';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { ThemeToggleButton } from './ThemeToggleButton';
import { NotificationBell } from './NotificationBell';

interface LayoutProps {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onQuickScan: (code: string) => void;
  scannerActive: boolean;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activePage,
  onNavigate,
  onQuickScan,
  scannerActive,
  children,
}) => {
  const { user, logout, pendingUsersCount, isAdmin, canManageStock, settings } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickCode, setQuickCode] = useState('');

  useEscapeKey(() => setMobileOpen(false), mobileOpen);

  const navItems: {
    id: AppPage;
    label: string;
    icon: React.ReactNode;
    accent: string;
    badge?: number;
    visible: boolean;
  }[] = [
    {
      id: 'dashboard',
      label: 'Panou principal',
      icon: <LayoutDashboard className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-sky-100/90 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
      visible: true,
    },
    {
      id: 'scanner',
      label: 'Scanner cod bare',
      icon: <ScanBarcode className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-emerald-100/90 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
      visible: true,
    },
    {
      id: 'warehouses',
      label: 'Gestiuni & stocuri',
      icon: <Warehouse className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-amber-100/90 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
      visible: true,
    },
    {
      id: 'persons',
      label: 'Gestiune pe persoană',
      icon: <Users className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-teal-100/90 text-teal-700 dark:bg-teal-900/40 dark:text-indigo-300',
      visible: true,
    },
    {
      id: 'verifications',
      label: 'Verificări & inventar',
      icon: <ClipboardCheck className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-emerald-100/90 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
      visible: canManageStock,
    },
    {
      id: 'compliance',
      label: 'Conformitate MApN',
      icon: <Scale className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-sky-100/90 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
      visible: true,
    },
    {
      id: 'products',
      label: 'Catalog produse',
      icon: <Package className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-violet-100/90 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300',
      visible: true,
    },
    {
      id: 'barcodes',
      label: 'Generator coduri',
      icon: <Barcode className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-sky-100/90 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
      visible: true,
    },
    {
      id: 'options',
      label: 'Opțiuni produse',
      icon: <SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-violet-100/90 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300',
      visible: canManageStock,
    },
    {
      id: 'movements',
      label: 'Istoric mișcări',
      icon: <History className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
      visible: true,
    },
    {
      id: 'audit',
      label: 'Audit pe niveluri',
      icon: <FileSearch className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-indigo-100/90 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
      visible:
        user?.role === 'administrator' ||
        user?.role === 'comandant' ||
        user?.role === 'contabil' ||
        user?.role === 'gestionar',
    },
    {
      id: 'admin',
      label: 'Administrare',
      icon: <ShieldCheck className="w-4 h-4" strokeWidth={1.75} />,
      accent: 'bg-rose-100/90 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
      badge: isAdmin && pendingUsersCount > 0 ? pendingUsersCount : undefined,
      visible: isAdmin,
    },
  ];

  const roleBadge =
    user?.role === 'administrator'
      ? { label: 'Administrator', cls: 'badge-lavender' }
      : user?.role === 'comandant'
        ? { label: 'Comandant unitate', cls: 'badge-rose' }
        : user?.role === 'contabil'
          ? { label: 'Contabil financiar', cls: 'badge-mint' }
          : user?.role === 'gestionar'
            ? { label: 'Gestionar', cls: 'badge-sky' }
            : user?.role === 'verificator'
              ? { label: 'Verificator', cls: 'badge-peach' }
              : { label: 'Administrator clădire', cls: 'badge-mint' };

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCode.trim()) return;
    onQuickScan(quickCode.trim());
    setQuickCode('');
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 flex items-center gap-3 border-b border-slate-200/70 dark:border-night-border">
        <div className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
          <ScanBarcode className="w-5 h-5" strokeWidth={1.8} />
        </div>
        <div className="min-w-0">
          <div className="font-semibold text-sm tracking-tight text-slate-900 dark:text-white truncate">
            StocGest
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
            Gestiune stocuri v2.2.0
          </div>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems
          .filter((item) => item.visible)
          .map((item) => {
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onNavigate(item.id);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition ${
                  active
                    ? 'bg-slate-100 dark:bg-night-card text-slate-900 dark:text-white font-medium'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-night-card/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span
                  className={`p-1.5 rounded-lg transition ${
                    active ? item.accent : 'bg-transparent text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {item.icon}
                </span>
                <span className="truncate flex-1 text-left">{item.label}</span>
                {item.badge !== undefined && (
                  <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
      </nav>

      <div className="p-3 border-t border-slate-200/70 dark:border-night-border space-y-2.5">
        <div className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/60 dark:border-night-border">
          <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
            {user?.full_name}
          </div>
          <div className="text-[11px] text-slate-400 truncate mb-1.5">
            {user?.department || user?.username}
          </div>
          <span className={roleBadge.cls}>{roleBadge.label}</span>
        </div>

        <div className="flex items-center gap-2">
          <ThemeToggleButton />
          <button
            onClick={logout}
            className="btn-soft flex-1 py-2 text-xs text-rose-600 dark:text-rose-300"
            title="Deconectare"
          >
            <LogOut className="w-3.5 h-3.5" /> Ieșire
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-night-bg text-slate-800 dark:text-slate-100">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-white dark:bg-night-surface border-r border-slate-200/80 dark:border-night-border sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white dark:bg-night-surface border-r border-slate-200 dark:border-night-border h-full relative">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute top-4 right-3 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
            {sidebarContent}
          </div>
          <div className="flex-1 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white/85 dark:bg-night-surface/85 backdrop-blur-md border-b border-slate-200/70 dark:border-night-border px-4 lg:px-7 py-3 flex items-center gap-3">
          <button
            onClick={() => setMobileOpen(true)}
            className="lg:hidden p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="hidden md:block text-xs text-slate-500 dark:text-slate-400 truncate max-w-xs">
            {settings.institution_name || 'Sistem Gestiune Stocuri'}
          </div>

          {/* Quick barcode scan bar available on every page */}
          <form onSubmit={handleQuickSubmit} className="flex-1 max-w-md ml-auto relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              data-scanner-input="true"
              value={quickCode}
              onChange={(e) => setQuickCode(e.target.value)}
              placeholder="Scanează sau caută cod de bare..."
              className="input-field pl-9 pr-24 py-1.5 text-xs font-mono"
            />
            <span
              className={`absolute right-2 top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                scannerActive
                  ? 'bg-emerald-100/90 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
              }`}
            >
              {scannerActive ? 'Cititor activ' : 'Manual'}
            </span>
          </form>
          <NotificationBell onNavigate={onNavigate} />
          <ThemeToggleButton />
        </header>

        <main className="flex-1 p-4 lg:p-7 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
