import React, { useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, RefreshCw } from 'lucide-react';
import { checkStrongPassword, generateClientStrongPassword } from '../utils/password';

interface PasswordStrengthInputProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  onGenerated?: (generated: string) => void;
  placeholder?: string;
  error?: boolean;
  errorText?: string;
  compact?: boolean;
  required?: boolean;
}

export const PasswordStrengthInput: React.FC<PasswordStrengthInputProps> = ({
  label,
  value,
  onChange,
  onGenerated,
  placeholder = 'Minim 12 caractere (A-Z, a-z, 0-9, simbol)',
  error = false,
  errorText,
  compact = false,
  required = false,
}) => {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  const check = checkStrongPassword(value);

  const handleGenerate = () => {
    const pwd = generateClientStrongPassword(16);
    onChange(pwd);
    setVisible(true);
    if (onGenerated) onGenerated(pwd);
  };

  const handleCopy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions on non-HTTPS LAN
    }
  };

  const rules = [
    { ok: check.minLength, label: 'Min. 12 caractere' },
    { ok: check.hasUpper, label: 'Litere mari (A-Z)' },
    { ok: check.hasLower, label: 'Litere mici (a-z)' },
    { ok: check.hasNumber, label: 'Cifre (0-9)' },
    { ok: check.hasSpecial, label: 'Caracter special' },
  ];

  return (
    <div className="space-y-2">
      {label && (
        <div className="flex items-center justify-between gap-2">
          <label className="block text-xs font-medium">
            {label} {required ? '*' : ''}
          </label>
          <button
            type="button"
            onClick={handleGenerate}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 dark:text-indigo-300 hover:underline"
          >
            <RefreshCw className="w-3 h-3" /> Generează parolă
          </button>
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type={visible ? 'text' : 'password'}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className={`input-field pl-8 pr-16 font-mono ${compact ? 'text-xs py-1.5' : 'text-xs'} ${
              error ? 'input-field-error' : ''
            }`}
          />
          <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
            {value && (
              <button
                type="button"
                onClick={handleCopy}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-night-elevated transition"
                title="Copiază parola"
                aria-label="Copiază parola"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-night-elevated transition"
              title={visible ? 'Ascunde parola' : 'Afișează parola'}
              aria-label={visible ? 'Ascunde parola' : 'Afișează parola'}
            >
              {visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {!label && (
          <button
            type="button"
            onClick={handleGenerate}
            className="btn-pastel-mint text-xs py-2 px-2.5 shrink-0"
            title="Generează parolă puternică (16 caractere)"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Generează
          </button>
        )}
      </div>

      {/* Strength bar */}
      <div className="grid grid-cols-5 gap-1">
        {[1, 2, 3, 4, 5].map((lvl) => (
          <div
            key={lvl}
            className={`h-1 rounded-full transition-colors ${
              check.score >= lvl
                ? check.valid
                  ? 'bg-emerald-500 dark:bg-indigo-500'
                  : check.score >= 3
                    ? 'bg-amber-400'
                    : 'bg-rose-400'
                : 'bg-slate-200 dark:bg-night-border'
            }`}
          />
        ))}
      </div>

      {/* Rules pills */}
      <div className="flex flex-wrap gap-1.5">
        {rules.map((r) => (
          <span
            key={r.label}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium border transition ${
              r.ok
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-indigo-200 dark:border-teal-500/30'
                : error
                  ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30'
                  : 'bg-slate-100/80 text-slate-500 border-slate-200/80 dark:bg-night-surface dark:text-slate-400 dark:border-night-border'
            }`}
          >
            {r.ok && <Check className="w-2.5 h-2.5" />}
            {r.label}
          </span>
        ))}
      </div>

      {errorText && <p className="text-[11px] text-rose-600 dark:text-rose-300">{errorText}</p>}
    </div>
  );
};
