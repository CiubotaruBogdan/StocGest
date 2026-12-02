import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Bell, CheckCheck, RefreshCw, SlidersHorizontal, X, Trash2, Mail, Monitor } from 'lucide-react';
import { apiFetch } from '../api/client';
import { AppNotification, AppPage, NotificationCategoryMeta, NotificationPrefsMap } from '../types';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface NotificationBellProps {
  onNavigate: (page: AppPage) => void;
}

const LINK_TO_PAGE: Record<string, AppPage> = {
  '/': 'dashboard',
  '/users': 'admin',
  '/settings': 'admin',
  '/warehouses': 'warehouses',
  '/products': 'products',
  '/persons': 'persons',
  '/compliance': 'compliance',
  '/movements': 'movements',
  '/verifications': 'verifications',
  '/audit': 'audit',
};

export const NotificationBell: React.FC<NotificationBellProps> = ({ onNavigate }) => {
  const [open, setOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [categories, setCategories] = useState<NotificationCategoryMeta[]>([]);
  const [prefs, setPrefs] = useState<NotificationPrefsMap>({});
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsSavedMsg, setPrefsSavedMsg] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await apiFetch<{ notifications: AppNotification[]; unread_count: number }>('/api/notifications');
      setNotifications(res.notifications || []);
      setUnreadCount(res.unread_count || 0);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    apiFetch('/api/notifications/sync-alerts', { method: 'POST' })
      .then(() => loadNotifications())
      .catch(() => loadNotifications());
    const timer = window.setInterval(loadNotifications, 45000);
    return () => window.clearInterval(timer);
  }, [loadNotifications]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (open && dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEscapeKey(() => {
    if (prefsOpen) setPrefsOpen(false);
    else if (open) setOpen(false);
  }, open || prefsOpen);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await apiFetch('/api/notifications/sync-alerts', { method: 'POST' });
      await loadNotifications();
    } finally {
      setSyncing(false);
    }
  };

  const handleMarkRead = async (n: AppNotification) => {
    if (!n.is_read) {
      await apiFetch(`/api/notifications/${n.id}/read`, { method: 'PATCH' }).catch(() => {});
      setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: 1 } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    if (n.link && LINK_TO_PAGE[n.link]) {
      onNavigate(LINK_TO_PAGE[n.link]);
      setOpen(false);
    }
  };

  const handleMarkAllRead = async () => {
    await apiFetch('/api/notifications/mark-all-read', { method: 'POST' }).catch(() => {});
    setNotifications((prev) => prev.map((x) => ({ ...x, is_read: 1 })));
    setUnreadCount(0);
  };

  const handleDelete = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    await apiFetch(`/api/notifications/${id}`, { method: 'DELETE' }).catch(() => {});
    setNotifications((prev) => prev.filter((x) => x.id !== id));
    loadNotifications();
  };

  const openPreferences = async () => {
    setOpen(false);
    setPrefsOpen(true);
    setPrefsSavedMsg(null);
    try {
      const res = await apiFetch<{
        categories: NotificationCategoryMeta[];
        preferences: NotificationPrefsMap;
      }>('/api/notifications/preferences');
      setCategories(res.categories || []);
      setPrefs(res.preferences || {});
    } catch {
      // ignore
    }
  };

  const togglePref = (catKey: string, channel: 'in_app' | 'email') => {
    setPrefs((prev) => {
      const cur = prev[catKey] || { in_app: true, email: false };
      return { ...prev, [catKey]: { ...cur, [channel]: !cur[channel] } };
    });
  };

  const savePreferences = async () => {
    setSavingPrefs(true);
    setPrefsSavedMsg(null);
    try {
      await apiFetch('/api/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify({ preferences: prefs }),
      });
      setPrefsSavedMsg('Preferințele de notificare ale contului au fost salvate.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const sevDot = (sev: string) => {
    if (sev === 'danger') return 'bg-rose-500';
    if (sev === 'warning') return 'bg-amber-500';
    if (sev === 'success') return 'bg-emerald-500';
    return 'bg-sky-500';
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) loadNotifications();
        }}
        className="relative p-2 rounded-xl border border-slate-200/80 dark:border-night-border bg-white dark:bg-night-card hover:bg-slate-100 dark:hover:bg-slate-800 transition text-slate-600 dark:text-slate-300"
        title="Notificări și preferințe cont"
        aria-label="Notificări"
      >
        <Bell className="w-4 h-4" strokeWidth={1.8} />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 card shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/70 dark:border-night-border flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold">Notificări</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {unreadCount > 0 ? `${unreadCount} necitite` : 'Toate notificările sunt citite'}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleSync}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                title="Actualizează alerte"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                  title="Marchează toate citite"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={openPreferences}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-sky-600 dark:text-sky-400"
                title="Preferințe notificări ale contului"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-night-border">
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Nu există notificări în acest moment.
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => handleMarkRead(n)}
                  className={`px-4 py-3 cursor-pointer transition hover:bg-slate-50 dark:hover:bg-night-surface flex items-start gap-2.5 ${
                    n.is_read ? 'opacity-70' : 'bg-sky-50/40 dark:bg-sky-950/20'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${sevDot(n.severity)}`} />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                      {n.title}
                    </div>
                    {n.message && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {n.message}
                      </div>
                    )}
                    <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-2">
                      <span>{new Date(n.created_at + 'Z').toLocaleString('ro-RO')}</span>
                      {n.email_sent === 1 && <span className="badge-sky text-[9px]">Email trimis</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDelete(n.id, e)}
                    className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400"
                    title="Șterge notificarea"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-slate-200/70 dark:border-night-border bg-slate-50/70 dark:bg-night-surface flex items-center justify-between">
            <button
              type="button"
              onClick={openPreferences}
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Personalizează notificările contului
            </button>
          </div>
        </div>
      )}

      {prefsOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="card w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200/80 dark:border-night-border flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Preferințe notificări ale contului</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Alege individual ce alerte primești în aplicație și pe email (prin serverul SMTP configurat).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrefsOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-3">
              {prefsSavedMsg && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                  {prefsSavedMsg}
                </div>
              )}

              <div className="grid grid-cols-12 text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-3 pb-1">
                <div className="col-span-8">Categorie notificare</div>
                <div className="col-span-2 text-center flex items-center justify-center gap-1">
                  <Monitor className="w-3.5 h-3.5" /> Aplicație
                </div>
                <div className="col-span-2 text-center flex items-center justify-center gap-1">
                  <Mail className="w-3.5 h-3.5" /> Email
                </div>
              </div>

              {categories.map((cat) => {
                const cur = prefs[cat.key] || { in_app: cat.default_in_app, email: cat.default_email };
                return (
                  <div
                    key={cat.key}
                    className="grid grid-cols-12 items-center gap-2 p-3 rounded-xl border border-slate-200/70 dark:border-night-border bg-slate-50/50 dark:bg-night-surface"
                  >
                    <div className="col-span-8 pr-2">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">{cat.label}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{cat.description}</div>
                    </div>
                    <div className="col-span-2 flex justify-center">
                      <input
                        type="checkbox"
                        checked={cur.in_app}
                        onChange={() => togglePref(cat.key, 'in_app')}
                        className="w-4 h-4 rounded accent-sky-600 cursor-pointer"
                      />
                    </div>
                    <div className="col-span-2 flex justify-center">
                      <input
                        type="checkbox"
                        checked={cur.email}
                        onChange={() => togglePref(cat.key, 'email')}
                        className="w-4 h-4 rounded accent-sky-600 cursor-pointer"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-6 py-4 border-t border-slate-200/80 dark:border-night-border flex items-center justify-end gap-2">
              <button type="button" onClick={() => setPrefsOpen(false)} className="btn-soft text-xs">
                Închide
              </button>
              <button
                type="button"
                onClick={savePreferences}
                disabled={savingPrefs}
                className="btn-primary text-xs"
              >
                {savingPrefs ? 'Se salvează...' : 'Salvează preferințele'}
              </button>
            </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
