import React, { useEffect, useState } from 'react';
import {
  ScanBarcode,
  LogIn,
  UserPlus,
  Sun,
  Moon,
  CheckCircle2,
  AlertCircle,
  Clock,
  Info,
} from 'lucide-react';
import { apiFetch, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [institutionName, setInstitutionName] = useState('StocGest — Gestiune Stocuri');
  const [allowReg, setAllowReg] = useState(true);

  // Login form
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Register form
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDept, setRegDept] = useState('');
  const [regRole, setRegRole] = useState<'utilizator' | 'gestionar' | 'verificator'>('utilizator');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);
  const [showDemoHints, setShowDemoHints] = useState(false);

  useEffect(() => {
    apiFetch<{ institution_name: string; allow_self_registration: boolean }>('/api/auth/public-info')
      .then((d) => {
        if (d.institution_name) setInstitutionName(d.institution_name);
        setAllowReg(Boolean(d.allow_self_registration));
      })
      .catch(() => {});
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    setLoading(true);
    try {
      await login(username.trim(), password);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setError(err.message);
        setErrorCode(String(err.data?.code || ''));
      } else {
        setError('Autentificarea a eșuat.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRegSuccess(null);

    if (regPassword !== regConfirm) {
      setError('Parolele introduse nu coincid.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: regFullName,
          username: regUsername,
          email: regEmail,
          department: regDept,
          requested_role: regRole,
          password: regPassword,
        }),
      });
      setRegSuccess(res.message);
      setRegFullName('');
      setRegUsername('');
      setRegEmail('');
      setRegDept('');
      setRegPassword('');
      setRegConfirm('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Eroare la înregistrare.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-night-bg flex flex-col items-center justify-center p-4 relative">
      {/* Night mode toggle top-right */}
      <button
        onClick={toggleTheme}
        className="absolute top-4 right-4 btn-soft text-xs py-1.5 px-3"
        title="Comută modul Zi / Night"
      >
        {isDark ? (
          <>
            <Sun className="w-3.5 h-3.5 text-amber-400" /> Mod Zi
          </>
        ) : (
          <>
            <Moon className="w-3.5 h-3.5 text-violet-500" /> Mod Night
          </>
        )}
      </button>

      <div className="w-full max-w-md space-y-5">
        {/* Minimal Brand Header */}
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-sky-100/90 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 flex items-center justify-center mx-auto">
            <ScanBarcode className="w-6 h-6" strokeWidth={1.75} />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            StocGest
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">{institutionName}</p>
        </div>

        {/* Auth Card */}
        <div className="card p-6 space-y-5">
          {allowReg && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-night-surface">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setRegSuccess(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition ${
                  mode === 'login'
                    ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" /> Autentificare
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                  setErrorCode(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition ${
                  mode === 'register'
                    ? 'bg-white dark:bg-night-card text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" /> Cont nou
              </button>
            </div>
          )}

          {error && (
            <div
              className={`rounded-xl px-4 py-3 text-xs flex items-start gap-2.5 border ${
                errorCode === 'ACCOUNT_PENDING'
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            >
              {errorCode === 'ACCOUNT_PENDING' ? (
                <Clock className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{error}</span>
            </div>
          )}

          {regSuccess && (
            <div className="rounded-xl px-4 py-3.5 text-xs bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium">Cerere înregistrată!</p>
                <p>{regSuccess}</p>
              </div>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">Utilizator sau email</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ex. admin"
                  className="input-field"
                  autoFocus
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Parolă</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="input-field"
                  required
                />
              </div>
              <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
                {loading ? 'Se verifică...' : 'Intră în aplicație'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">Nume complet *</label>
                <input
                  type="text"
                  value={regFullName}
                  onChange={(e) => setRegFullName(e.target.value)}
                  placeholder="ex. Ion Popescu"
                  className="input-field"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Utilizator *</label>
                  <input
                    type="text"
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    placeholder="ion.popescu"
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Rol solicitat</label>
                  <select
                    value={regRole}
                    onChange={(e) =>
                      setRegRole(e.target.value as 'utilizator' | 'gestionar' | 'verificator')
                    }
                    className="input-field"
                  >
                    <option value="utilizator">Utilizator</option>
                    <option value="verificator">Verificator (Comisie inventar)</option>
                    <option value="gestionar">Gestionar</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Email instituțional *</label>
                <input
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="ion.popescu@institutie.local"
                  className="input-field"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Departament / Serviciu</label>
                <input
                  type="text"
                  value={regDept}
                  onChange={(e) => setRegDept(e.target.value)}
                  placeholder="ex. Direcția Tehnică"
                  className="input-field"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Parolă *</label>
                  <input
                    type="password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minim 6 caractere"
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Confirmă parola *</label>
                  <input
                    type="password"
                    value={regConfirm}
                    onChange={(e) => setRegConfirm(e.target.value)}
                    placeholder="Repetă parola"
                    className="input-field"
                    required
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Contul nou va fi activat după aprobarea de către un Administrator.
              </p>
              <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
                {loading ? 'Se trimite...' : 'Trimite cerere înregistrare'}
              </button>
            </form>
          )}
        </div>

        {/* Discreet on-premises initial accounts info */}
        <div className="text-center">
          <button
            type="button"
            onClick={() => setShowDemoHints((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition"
          >
            <Info className="w-3.5 h-3.5" />
            {showDemoHints ? 'Ascunde conturile inițiale' : 'Conturi inițiale de test'}
          </button>

          {showDemoHints && (
            <div className="mt-2 card p-3 text-left text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="badge-lavender">Administrator</span>
                <span className="font-mono text-slate-600 dark:text-slate-300">admin / admin123</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="badge-sky">Gestionar</span>
                <span className="font-mono text-slate-600 dark:text-slate-300">gestionar / gest123</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="badge-peach">Verificator</span>
                <span className="font-mono text-slate-600 dark:text-slate-300">verificator / verif123</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="badge-mint">Utilizator</span>
                <span className="font-mono text-slate-600 dark:text-slate-300">utilizator / user123</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
