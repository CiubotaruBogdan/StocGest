import React, { useEffect, useState, useCallback } from 'react';
import {
  UserCheck,
  UserX,
  Users,
  Settings,
  Database,
  Download,
  Plus,
  Trash2,
  X,
  CheckCircle2,
  Clock,
  Shield,
  Wand2,
} from 'lucide-react';
import { apiFetch, downloadFile } from '../api/client';
import { User, UserRole } from '../types';
import { useAuth } from '../context/AuthContext';

interface SystemInfo {
  mode: string;
  node_version: string;
  platform: string;
  hostname: string;
  uptime_seconds: number;
  db_path: string;
  db_size_bytes: number;
  counts: {
    users: number;
    pending_users: number;
    warehouses: number;
    products: number;
    movements: number;
    scan_logs: number;
  };
}

interface AdminPageProps {
  onOpenInstaller?: () => void;
}

export const AdminPage: React.FC<AdminPageProps> = ({ onOpenInstaller }) => {
  const { user: currentUser, refreshSession } = useAuth();
  const [tab, setTab] = useState<'users' | 'settings' | 'system'>('users');

  const [users, setUsers] = useState<User[]>([]);
  const [roleSelections, setRoleSelections] = useState<Record<number, UserRole>>({});
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create user modal
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [uName, setUName] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uDept, setUDept] = useState('');
  const [uRole, setURole] = useState<UserRole>('utilizator');
  const [uPass, setUPass] = useState('');
  const [uErr, setUErr] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    try {
      const data = await apiFetch<{ users: User[] }>('/api/auth/users');
      setUsers(data.users);
      const map: Record<number, UserRole> = {};
      for (const u of data.users) {
        map[u.id] = (u.status === 'pending' ? u.requested_role || 'utilizator' : u.role) as UserRole;
      }
      setRoleSelections(map);
    } catch {
      // ignore
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const data = await apiFetch<{ settings: Record<string, string> }>('/api/settings');
      setSettings(data.settings);
    } catch {
      // ignore
    }
  }, []);

  const loadSystem = useCallback(async () => {
    try {
      const data = await apiFetch<SystemInfo>('/api/settings/system-info');
      setSysInfo(data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadUsers();
    loadSettings();
    loadSystem();
  }, [loadUsers, loadSettings, loadSystem]);

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleApprove = async (u: User) => {
    const role = roleSelections[u.id] || u.requested_role || 'utilizator';
    try {
      await apiFetch(`/api/auth/users/${u.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      showTempNotice(`Contul "${u.full_name}" a fost aprobat cu rolul ${role}.`);
      await loadUsers();
      await refreshSession();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la aprobare.');
    }
  };

  const handleReject = async (u: User) => {
    const reason = window.prompt(`Motiv respingere pentru ${u.full_name} (opțional):`, '');
    if (reason === null) return;
    try {
      await apiFetch(`/api/auth/users/${u.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      showTempNotice(`Cererea lui "${u.full_name}" a fost respinsă.`);
      await loadUsers();
      await refreshSession();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la respingere.');
    }
  };

  const handleUpdateUserRoleOrStatus = async (
    u: User,
    patch: { role?: UserRole; status?: User['status'] }
  ) => {
    try {
      await apiFetch(`/api/auth/users/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      showTempNotice(`Contul "${u.full_name}" a fost actualizat.`);
      await loadUsers();
      await refreshSession();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la actualizare.');
    }
  };

  const handleDeleteUser = async (u: User) => {
    if (!window.confirm(`Ștergi definitiv contul "${u.full_name}" (${u.username})?`)) return;
    try {
      await apiFetch(`/api/auth/users/${u.id}`, { method: 'DELETE' });
      showTempNotice('Utilizator șters.');
      await loadUsers();
      await refreshSession();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la ștergere.');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUErr(null);
    try {
      await apiFetch('/api/auth/users', {
        method: 'POST',
        body: JSON.stringify({
          full_name: uName,
          username: uUsername,
          email: uEmail,
          department: uDept,
          role: uRole,
          password: uPass,
        }),
      });
      setShowCreateUser(false);
      setUName('');
      setUUsername('');
      setUEmail('');
      setUDept('');
      setUPass('');
      showTempNotice('Utilizator nou creat și aprobat.');
      loadUsers();
    } catch (err: unknown) {
      setUErr(err instanceof Error ? err.message : 'Eroare la creare.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      showTempNotice('Setările instituției au fost salvate.');
      refreshSession();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Eroare la salvarea setărilor.');
    }
  };

  const pendingUsers = users.filter((u) => u.status === 'pending');

  const statusBadge = (s: User['status']) => {
    if (s === 'approved') return <span className="badge-mint">Aprobat</span>;
    if (s === 'pending') return <span className="badge-peach">În așteptare</span>;
    if (s === 'rejected') return <span className="badge-rose">Respins</span>;
    return <span className="badge-slate">Suspendat</span>;
  };

  return (
    <div className="space-y-6">
      {onOpenInstaller && (
        <div className="card p-4 bg-gradient-to-r from-sky-50/90 via-violet-50/70 to-emerald-50/70 dark:from-sky-950/35 dark:via-violet-950/30 dark:to-emerald-950/25 border-sky-200/80 dark:border-sky-800/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="p-2.5 rounded-xl bg-white/80 dark:bg-night-card text-sky-600 dark:text-sky-300 shadow-xs shrink-0">
              <Wand2 className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Asistent instalare & configurare platformă (Installer Walkthrough)
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Configurează ghidat în 6 pași adresa instituției, pavilioanele, tipurile de gestiuni, responsabilii, gestiunile și politicile platformei.
              </p>
            </div>
          </div>
          <button onClick={onOpenInstaller} className="btn-primary text-xs shrink-0">
            <Wand2 className="w-3.5 h-3.5" /> Deschide Installer
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Administrare sistem</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Aprobă conturile noi, gestionează rolurile, setările instituției și backup-ul local SQLite.
          </p>
        </div>

        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-night-surface">
          <button
            onClick={() => setTab('users')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === 'users'
                ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> Utilizatori
            {pendingUsers.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200 text-[10px]">
                {pendingUsers.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab('settings')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === 'settings'
                ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500'
            }`}
          >
            <Settings className="w-3.5 h-3.5" /> Setări instituție
          </button>
          <button
            onClick={() => setTab('system')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === 'system'
                ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500'
            }`}
          >
            <Database className="w-3.5 h-3.5" /> On-Premises & Backup
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: USERS & APPROVALS */}
      {tab === 'users' && (
        <div className="space-y-5">
          {/* Pending Approval Queue */}
          <div className="card p-5 space-y-4 border-amber-200/80 dark:border-amber-900/50">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-amber-100/90 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                  <Clock className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold">Cereri în așteptarea aprobării</h3>
                  <p className="text-xs text-slate-400">
                    Conturile noi create prin înregistrare necesită aprobarea unui Administrator.
                  </p>
                </div>
              </div>
              <span className="badge-peach">{pendingUsers.length} în așteptare</span>
            </div>

            {pendingUsers.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">
                Nu există cereri de conturi în așteptare în acest moment.
              </p>
            ) : (
              <div className="space-y-2.5">
                {pendingUsers.map((u) => (
                  <div
                    key={u.id}
                    className="p-3.5 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-medium">{u.full_name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{u.username}</span> · {u.email}
                        {u.department ? ` · ${u.department}` : ''}
                      </div>
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                        Rol solicitat: <span className="font-semibold">{u.requested_role}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={roleSelections[u.id] || u.requested_role || 'utilizator'}
                        onChange={(e) =>
                          setRoleSelections((prev) => ({
                            ...prev,
                            [u.id]: e.target.value as UserRole,
                          }))
                        }
                        className="input-field w-36 py-1.5 text-xs"
                        title="Rol atribuit la aprobare"
                      >
                        <option value="utilizator">Utilizator</option>
                        <option value="verificator">Verificator</option>
                        <option value="gestionar">Gestionar</option>
                        <option value="administrator">Administrator</option>
                      </select>

                      <button onClick={() => handleApprove(u)} className="btn-pastel-mint text-xs">
                        <UserCheck className="w-3.5 h-3.5" /> Aprobă cont
                      </button>
                      <button onClick={() => handleReject(u)} className="btn-pastel-rose text-xs">
                        <UserX className="w-3.5 h-3.5" /> Respinge
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* All Users Table */}
          <div className="card overflow-hidden">
            <div className="p-4 border-b border-slate-200/70 dark:border-night-border flex items-center justify-between">
              <h3 className="text-sm font-semibold">Toți utilizatorii ({users.length})</h3>
              <button onClick={() => setShowCreateUser(true)} className="btn-primary text-xs">
                <Plus className="w-3.5 h-3.5" /> Creează cont direct
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 dark:bg-night-surface text-slate-500 dark:text-slate-400 border-b border-slate-200/70 dark:border-night-border">
                  <tr>
                    <th className="py-3 px-4 font-medium">Nume & departament</th>
                    <th className="py-3 px-4 font-medium">Utilizator / Email</th>
                    <th className="py-3 px-4 font-medium">Rol</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Acțiuni</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-night-border">
                  {users.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/60 dark:hover:bg-night-surface/50">
                        <td className="py-3 px-4">
                          <div className="font-medium flex items-center gap-1.5">
                            {u.full_name}
                            {isSelf && <span className="badge-sky text-[10px]">Tu</span>}
                          </div>
                          <div className="text-[11px] text-slate-400">{u.department || '—'}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono">{u.username}</div>
                          <div className="text-[11px] text-slate-400">{u.email}</div>
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={u.role}
                            disabled={isSelf}
                            onChange={(e) =>
                              handleUpdateUserRoleOrStatus(u, { role: e.target.value as UserRole })
                            }
                            className="input-field py-1 px-2 text-xs w-36"
                          >
                            <option value="administrator">Administrator</option>
                            <option value="gestionar">Gestionar</option>
                            <option value="verificator">Verificator</option>
                            <option value="utilizator">Utilizator</option>
                          </select>
                        </td>
                        <td className="py-3 px-4">{statusBadge(u.status)}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            {u.status !== 'approved' && (
                              <button
                                onClick={() => handleApprove(u)}
                                className="btn-pastel-mint text-[11px] py-1 px-2"
                              >
                                Activează
                              </button>
                            )}
                            {u.status === 'approved' && !isSelf && (
                              <button
                                onClick={() =>
                                  handleUpdateUserRoleOrStatus(u, { status: 'suspended' })
                                }
                                className="btn-pastel-peach text-[11px] py-1 px-2"
                              >
                                Suspendă
                              </button>
                            )}
                            {!isSelf && (
                              <button
                                onClick={() => handleDeleteUser(u)}
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                                title="Șterge utilizator"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: INSTITUTION SETTINGS */}
      {tab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="card p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-semibold">Date instituție & configurare aplicație</h3>

          <div>
            <label className="block text-xs font-medium mb-1">Denumire instituție</label>
            <input
              type="text"
              value={settings.institution_name || ''}
              onChange={(e) => setSettings({ ...settings, institution_name: e.target.value })}
              className="input-field"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">CUI / CIF</label>
              <input
                type="text"
                value={settings.institution_cui || ''}
                onChange={(e) => setSettings({ ...settings, institution_cui: e.target.value })}
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Format implicit cod de bare</label>
              <select
                value={settings.barcode_default_format || 'CODE128'}
                onChange={(e) =>
                  setSettings({ ...settings, barcode_default_format: e.target.value })
                }
                className="input-field"
              >
                <option value="CODE128">CODE 128</option>
                <option value="EAN13">EAN-13</option>
                <option value="CODE39">CODE 39</option>
                <option value="QR">QR Code</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Prefix cod de bare (CODE128/39)</label>
              <input
                type="text"
                value={settings.barcode_prefix || 'INST'}
                onChange={(e) => setSettings({ ...settings, barcode_prefix: e.target.value })}
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Prefix EAN-13 intern (200-299)</label>
              <input
                type="text"
                maxLength={3}
                value={settings.ean13_prefix || '200'}
                onChange={(e) => setSettings({ ...settings, ean13_prefix: e.target.value })}
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Următorul nr. secvențial</label>
              <input
                type="number"
                min={1}
                value={settings.barcode_next_sequence || '1'}
                onChange={(e) =>
                  setSettings({ ...settings, barcode_next_sequence: e.target.value })
                }
                className="input-field font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Adresă instituție</label>
            <input
              type="text"
              value={settings.institution_address || ''}
              onChange={(e) => setSettings({ ...settings, institution_address: e.target.value })}
              className="input-field"
            />
          </div>

          <div className="space-y-2.5 pt-2">
            <label className="flex items-center gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allow_self_registration === 'true'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    allow_self_registration: e.target.checked ? 'true' : 'false',
                  })
                }
                className="rounded"
              />
              <span>Permite înregistrarea de conturi noi (cu aprobare obligatorie de Administrator)</span>
            </label>
            <label className="flex items-center gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allow_negative_stock === 'true'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    allow_negative_stock: e.target.checked ? 'true' : 'false',
                  })
                }
                className="rounded"
              />
              <span>Permite stoc negativ la operațiunile de ieșire</span>
            </label>
          </div>

          <div className="pt-2">
            <button type="submit" className="btn-primary">
              Salvează setările
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: ON-PREMISES SYSTEM & SQLITE BACKUP */}
      {tab === 'system' && sysInfo && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="card p-5 space-y-4">
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-emerald-100/90 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                <Shield className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-sm font-semibold">Mediu de rulare On-Premises</h3>
                <p className="text-xs text-slate-400">Zero dependențe cloud · datele rămân local.</p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-night-border">
                <span className="text-slate-400">Mod operare</span>
                <span className="font-medium">{sysInfo.mode}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-night-border">
                <span className="text-slate-400">Server / Host</span>
                <span className="font-mono">{sysInfo.hostname} ({sysInfo.platform})</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-night-border">
                <span className="text-slate-400">Versiune Node.js</span>
                <span className="font-mono">{sysInfo.node_version}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-night-border">
                <span className="text-slate-400">Dimensiune bază de date</span>
                <span className="font-mono">{(sysInfo.db_size_bytes / 1024).toFixed(1)} KB</span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-slate-400">Fișier SQLite local</span>
                <span className="font-mono text-[11px] truncate max-w-[260px]" title={sysInfo.db_path}>
                  {sysInfo.db_path}
                </span>
              </div>
            </div>
          </div>

          <div className="card p-5 space-y-4">
            <h3 className="text-sm font-semibold">Backup bază de date locală</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Descarcă o copie completă și consistentă a bazei de date SQLite (`.db`) pentru arhivare pe serverul instituției.
            </p>
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface">
                <div className="text-lg font-semibold font-mono">{sysInfo.counts.products}</div>
                <div className="text-[11px] text-slate-400">Produse</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface">
                <div className="text-lg font-semibold font-mono">{sysInfo.counts.warehouses}</div>
                <div className="text-[11px] text-slate-400">Gestiuni</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-night-surface">
                <div className="text-lg font-semibold font-mono">{sysInfo.counts.movements}</div>
                <div className="text-[11px] text-slate-400">Mișcări</div>
              </div>
            </div>

            <button
              onClick={() =>
                downloadFile(
                  '/api/settings/backup',
                  `stocgest-backup-${new Date().toISOString().slice(0, 10)}.db`
                ).catch((e) => alert(e.message))
              }
              className="btn-primary w-full"
            >
              <Download className="w-4 h-4" /> Descarcă backup SQLite (.db)
            </button>
          </div>
        </div>
      )}

      {/* Modal: Create user directly */}
      {showCreateUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-base font-semibold">Creează utilizator aprobat</h3>
              <button onClick={() => setShowCreateUser(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="p-5 space-y-3.5">
              {uErr && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  {uErr}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium mb-1">Nume complet *</label>
                <input
                  type="text"
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  className="input-field"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Utilizator *</label>
                  <input
                    type="text"
                    value={uUsername}
                    onChange={(e) => setUUsername(e.target.value)}
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Rol</label>
                  <select
                    value={uRole}
                    onChange={(e) => setURole(e.target.value as UserRole)}
                    className="input-field"
                  >
                    <option value="utilizator">Utilizator</option>
                    <option value="verificator">Verificator</option>
                    <option value="gestionar">Gestionar</option>
                    <option value="administrator">Administrator</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Email *</label>
                <input
                  type="email"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  className="input-field"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Departament</label>
                <input
                  type="text"
                  value={uDept}
                  onChange={(e) => setUDept(e.target.value)}
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Parolă inițială *</label>
                <input
                  type="password"
                  value={uPass}
                  onChange={(e) => setUPass(e.target.value)}
                  placeholder="Minim 6 caractere"
                  className="input-field"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreateUser(false)} className="btn-soft">
                  Anulează
                </button>
                <button type="submit" className="btn-primary">
                  Creează cont
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
