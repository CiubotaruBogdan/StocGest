import React, { useState } from 'react';
import { ShieldAlert, Sun, Moon, LogOut, CheckCircle2 } from 'lucide-react';
import { apiFetch, ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { PasswordStrengthInput } from '../components/PasswordStrengthInput';
import { checkStrongPassword } from '../utils/password';

export const ForcePasswordChangePage: React.FC = () => {
  const { user, logout, refreshSession } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const policy = checkStrongPassword(newPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setError(null);

    if (!currentPassword.trim()) {
      setError('Introduceți parola curentă (temporară).');
      return;
    }
    if (!policy.valid) {
      setError('Noua parolă trebuie să îndeplinească toate cele 5 criterii de securitate.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Parola nouă și confirmarea parolei nu coincid.');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/api/auth/password', {
        method: 'PUT',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      await refreshSession();
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Eroare la actualizarea parolei.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-night-bg flex flex-col items-center justify-center p-4 relative">
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <button
          onClick={toggleTheme}
          className="btn-icon-theme"
          title={isDark ? 'Comută la modul zi' : 'Comută la modul noapte'}
          aria-label={isDark ? 'Comută la modul zi' : 'Comută la modul noapte'}
        >
          {isDark ? (
            <Sun className="w-4 h-4 text-amber-300" />
          ) : (
            <Moon className="w-4 h-4 text-violet-500" />
          )}
        </button>
        <button
          onClick={logout}
          className="btn-soft text-xs py-2 px-3 text-rose-600 dark:text-rose-300"
          title="Deconectare"
        >
          <LogOut className="w-3.5 h-3.5" /> Ieșire
        </button>
      </div>

      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-amber-100/90 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto border border-amber-200/80 dark:border-amber-400/25">
            <ShieldAlert className="w-6 h-6" strokeWidth={1.75} />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Schimbare obligatorie parolă
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Contul <span className="font-mono font-semibold">{user?.username}</span> folosește o parolă temporară. Setează o parolă personală sigură pentru a continua.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="card p-6 space-y-4" noValidate>
          {error && (
            <div className="rounded-xl px-4 py-3 text-xs bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/25 text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1">Parola curentă (temporară) *</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Introduceți parola cu care v-ați autentificat"
              className={`input-field ${submitted && !currentPassword.trim() ? 'input-field-error' : ''}`}
              autoFocus
            />
          </div>

          <PasswordStrengthInput
            label="Parolă nouă"
            required
            value={newPassword}
            onChange={setNewPassword}
            onGenerated={(pwd) => setConfirmPassword(pwd)}
            error={submitted && !policy.valid}
          />

          <div>
            <label className="block text-xs font-medium mb-1">Confirmă noua parolă *</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repetați noua parolă"
              className={`input-field font-mono text-xs ${
                submitted && (!confirmPassword || confirmPassword !== newPassword)
                  ? 'input-field-error'
                  : ''
              }`}
            />
          </div>

          <button type="submit" disabled={saving} className="btn-primary w-full py-2.5">
            <CheckCircle2 className="w-4 h-4" />
            {saving ? 'Se actualizează...' : 'Salvează parola și continuă'}
          </button>
        </form>
      </div>
    </div>
  );
};
