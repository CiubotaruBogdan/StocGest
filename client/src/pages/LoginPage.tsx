import React, { useEffect, useState } from 'react';
import {
  ScanBarcode,
  LogIn,
  UserPlus,
  CheckCircle2,
  AlertCircle,
  Clock,
  Info,
  ShieldAlert,
  KeyRound,
  ArrowLeft,
} from 'lucide-react';
import { apiFetch, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ThemeToggleButton } from '../components/ThemeToggleButton';

export const LoginPage: React.FC = () => {
  const { login, setupCompleted } = useAuth();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [institutionName, setInstitutionName] = useState('StocGest · gestiune stocuri');
  const [allowReg, setAllowReg] = useState(true);
  const [serverSetupCompleted, setServerSetupCompleted] = useState(setupCompleted);

  // Login form
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginSubmitted, setLoginSubmitted] = useState(false);

  // Register form
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDept, setRegDept] = useState('');
  const [regRole, setRegRole] = useState<
    'administrator_cladire' | 'gestionar' | 'verificator' | 'contabil' | 'comandant'
  >(
    'administrator_cladire'
  );
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [regSubmitted, setRegSubmitted] = useState(false);

  // Forgot password / Reset by token form
  const [forgotStep, setForgotStep] = useState<'request' | 'confirm'>('request');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetConfirmPass, setResetConfirmPass] = useState('');
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);
  const [showDemoHints, setShowDemoHints] = useState(false);

  useEffect(() => {
    setServerSetupCompleted(setupCompleted);
  }, [setupCompleted]);

  useEffect(() => {
    apiFetch<{
      institution_name: string;
      allow_self_registration: boolean;
      setup_completed?: boolean;
    }>('/api/auth/public-info')
      .then((d) => {
        if (d.institution_name) setInstitutionName(d.institution_name);
        setAllowReg(Boolean(d.allow_self_registration));
        if (typeof d.setup_completed === 'boolean') {
          setServerSetupCompleted(d.setup_completed);
        }
      })
      .catch(() => {});
  }, []);

  const isFreshSetup = !serverSetupCompleted;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginSubmitted(true);
    setError(null);
    setErrorCode(null);

    if (!username.trim() || !password) {
      setError('Completați numele de utilizator și parola.');
      return;
    }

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
    setRegSubmitted(true);
    setError(null);
    setRegSuccess(null);

    if (
      !regFullName.trim() ||
      !regUsername.trim() ||
      !regEmail.trim() ||
      !regPassword ||
      !regConfirm
    ) {
      setError('Completați toate câmpurile obligatorii marcate.');
      return;
    }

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
      setRegSubmitted(false);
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

  const handleRequestPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setForgotMessage(null);
    if (!forgotIdentifier.trim()) {
      setError('Introduceți numele de utilizator sau adresa de email.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
      });
      setForgotMessage(res.message);
      setForgotStep('confirm');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Nu s-a putut procesa cererea de resetare.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setForgotMessage(null);
    if (!forgotIdentifier.trim() || !resetToken.trim() || !resetNewPass || !resetConfirmPass) {
      setError('Completați utilizatorul/emailul, codul de resetare și noua parolă.');
      return;
    }
    if (resetNewPass !== resetConfirmPass) {
      setError('Parolele introduse nu coincid.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password-token', {
        method: 'POST',
        body: JSON.stringify({
          identifier: forgotIdentifier.trim(),
          code: resetToken.trim(),
          new_password: resetNewPass,
        }),
      });
      setRegSuccess(res.message);
      setMode('login');
      setForgotStep('request');
      setResetToken('');
      setResetNewPass('');
      setResetConfirmPass('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Codul este invalid sau a expirat.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-night-bg flex flex-col items-center justify-center p-4 relative">
      {/* Night/Day icon-only toggle top-right */}
      <ThemeToggleButton className="absolute top-4 right-4" />

      <div className="w-full max-w-md space-y-5">
        {/* Minimal Brand Header */}
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-sky-100/90 dark:bg-indigo-500/15 text-sky-700 dark:text-indigo-300 flex items-center justify-center mx-auto border border-sky-200/70 dark:border-indigo-400/25">
            <ScanBarcode className="w-6 h-6" strokeWidth={1.75} />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            StocGest
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">{institutionName}</p>
        </div>

        {/* First-Run Initialization Notice */}
        {isFreshSetup && (
          <div className="rounded-2xl p-4 bg-amber-50/90 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/25 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-3">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
            <div className="space-y-1">
              <p className="font-semibold">Inițializare platformă necesară</p>
              <p className="leading-relaxed">
                Autentificați-vă cu utilizator <span className="font-mono font-semibold">admin</span> și parolă{' '}
                <span className="font-mono font-semibold">admin</span> pentru a porni asistentul de configurare. La prima inițializare veți fi obligat să schimbați parola implicită (min. 12 caractere complexe).
              </p>
            </div>
          </div>
        )}

        {/* Auth Card */}
        <div className="card p-6 space-y-5">
          {allowReg && !isFreshSetup && mode !== 'forgot' && (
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
                  ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-400/25 text-amber-800 dark:text-amber-200'
                  : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-400/25 text-rose-700 dark:text-rose-200'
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
            <div className="rounded-xl px-4 py-3.5 text-xs bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-teal-400/35 text-emerald-800 dark:text-indigo-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium">Confirmare</p>
                <p>{regSuccess}</p>
              </div>
            </div>
          )}

          {forgotMessage && mode === 'forgot' && (
            <div className="rounded-xl px-4 py-3 text-xs bg-sky-50 dark:bg-sky-500/15 border border-sky-200 dark:border-sky-400/30 text-sky-800 dark:text-sky-200">
              {forgotMessage}
            </div>
          )}

          {mode === 'forgot' && !isFreshSetup ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <h2 className="text-sm font-semibold">Resetare parolă prin email</h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setForgotMessage(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Înapoi
                </button>
              </div>

              {forgotStep === 'request' ? (
                <form onSubmit={handleRequestPasswordReset} className="space-y-3.5" noValidate>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Introduceți adresa de email sau numele de utilizator. Dacă serverul SMTP este configurat, veți primi un cod de resetare valabil 60 de minute.
                  </p>
                  <div>
                    <label className="block text-xs font-medium mb-1">Utilizator sau email *</label>
                    <input
                      type="text"
                      value={forgotIdentifier}
                      onChange={(e) => setForgotIdentifier(e.target.value)}
                      placeholder="ex. ion.popescu@institutie.local"
                      className="input-field"
                      autoFocus
                    />
                  </div>
                  <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
                    {loading ? 'Se trimite...' : 'Trimite cod de resetare'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setForgotStep('confirm')}
                    className="w-full text-center text-xs text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    Am deja un cod de resetare primit pe email
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmPasswordReset} className="space-y-3.5" noValidate>
                  <div>
                    <label className="block text-xs font-medium mb-1">Utilizator sau email *</label>
                    <input
                      type="text"
                      value={forgotIdentifier}
                      onChange={(e) => setForgotIdentifier(e.target.value)}
                      placeholder="ex. ion.popescu@institutie.local"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Cod de resetare *</label>
                    <input
                      type="text"
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      placeholder="Introduceți codul primit pe email"
                      className="input-field font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Parolă nouă *</label>
                    <input
                      type="password"
                      value={resetNewPass}
                      onChange={(e) => setResetNewPass(e.target.value)}
                      placeholder="Min. 12 caractere (litere mari, mici, cifre, simbol)"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Confirmă parola nouă *</label>
                    <input
                      type="password"
                      value={resetConfirmPass}
                      onChange={(e) => setResetConfirmPass(e.target.value)}
                      placeholder="Repetă parola nouă"
                      className="input-field"
                    />
                  </div>
                  <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
                    {loading ? 'Se actualizează...' : 'Setează parola nouă'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setForgotStep('request')}
                    className="w-full text-center text-xs text-slate-500 hover:underline"
                  >
                    Solicită un cod nou
                  </button>
                </form>
              )}
            </div>
          ) : mode === 'login' || isFreshSetup ? (
            <form onSubmit={handleLogin} className="space-y-4" noValidate>
              <div>
                <label className="block text-xs font-medium mb-1.5">Utilizator sau email *</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ex. admin"
                  className={`input-field ${loginSubmitted && !username.trim() ? 'input-field-error' : ''}`}
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Parolă *</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`input-field ${loginSubmitted && !password ? 'input-field-error' : ''}`}
                />
              </div>
              <button type="submit" disabled={loading} className="btn-primary w-full py-2.5">
                {loading
                  ? 'Se verifică...'
                  : isFreshSetup
                    ? 'Autentificare și pornire inițializare'
                    : 'Intră în aplicație'}
              </button>
              {!isFreshSetup && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setForgotStep('request');
                      setError(null);
                      setRegSuccess(null);
                      setForgotMessage(null);
                    }}
                    className="text-xs text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    Ai uitat parola? Resetează prin email
                  </button>
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-3.5" noValidate>
              <div>
                <label className="block text-xs font-medium mb-1">Nume complet *</label>
                <input
                  type="text"
                  value={regFullName}
                  onChange={(e) => setRegFullName(e.target.value)}
                  placeholder="ex. Ion Popescu"
                  className={`input-field ${regSubmitted && !regFullName.trim() ? 'input-field-error' : ''}`}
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
                    className={`input-field ${regSubmitted && !regUsername.trim() ? 'input-field-error' : ''}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Rol solicitat</label>
                  <select
                    value={regRole}
                    onChange={(e) =>
                      setRegRole(
                        e.target.value as
                          | 'administrator_cladire'
                          | 'gestionar'
                          | 'verificator'
                          | 'contabil'
                          | 'comandant'
                      )
                    }
                    className="input-field"
                  >
                    <option value="administrator_cladire">Administrator clădire</option>
                    <option value="verificator">Verificator (Comisie inventar)</option>
                    <option value="gestionar">Gestionar</option>
                    <option value="contabil">Contabil financiar (M.25/2012)</option>
                    <option value="comandant">Comandant unitate (Aprobări OZU)</option>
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
                  className={`input-field ${
                    regSubmitted && (!regEmail.trim() || !regEmail.includes('@'))
                      ? 'input-field-error'
                      : ''
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Departament / Structură</label>
                <input
                  type="text"
                  value={regDept}
                  onChange={(e) => setRegDept(e.target.value)}
                  placeholder="ex. Biroul Logistică"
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
                    className={`input-field ${regSubmitted && !regPassword ? 'input-field-error' : ''}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Confirmă parola *</label>
                  <input
                    type="password"
                    value={regConfirm}
                    onChange={(e) => setRegConfirm(e.target.value)}
                    placeholder="Repetă parola"
                    className={`input-field ${
                      regSubmitted && (!regConfirm || regConfirm !== regPassword)
                        ? 'input-field-error'
                        : ''
                    }`}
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
        {!isFreshSetup && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setShowDemoHints((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
            >
              <Info className="w-3.5 h-3.5" />
              {showDemoHints ? 'Ascunde conturile de test' : 'Conturi de test disponibile'}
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
                  <span className="badge-mint">Administrator clădire</span>
                  <span className="font-mono text-slate-600 dark:text-slate-300">utilizator / user123</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="badge-mint">Contabil (U.M. 01482)</span>
                  <span className="font-mono text-slate-600 dark:text-slate-300">contabil.um / Financiar#2026!</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="badge-rose">Comandant (U.M. 01482)</span>
                  <span className="font-mono text-slate-600 dark:text-slate-300">comandant.um / Comandant#2026!</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
