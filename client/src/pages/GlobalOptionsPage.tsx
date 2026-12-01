import React, { useState } from 'react';
import { Plus, Edit3, Trash2, X, SlidersHorizontal } from 'lucide-react';
import { apiFetch } from '../api/client';
import { GlobalOption } from '../types';
import { useAuth } from '../context/AuthContext';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface GlobalOptionsPageProps {
  options: GlobalOption[];
  onRefresh: () => void;
}

const typeLabels: Record<string, { label: string; cls: string }> = {
  select: { label: 'Listă valori', cls: 'badge-lavender' },
  text: { label: 'Text', cls: 'badge-sky' },
  number: { label: 'Numeric', cls: 'badge-mint' },
  boolean: { label: 'Da / Nu', cls: 'badge-peach' },
  date: { label: 'Dată', cls: 'badge-slate' },
};

export const GlobalOptionsPage: React.FC<GlobalOptionsPageProps> = ({ options, onRefresh }) => {
  const { isAdmin } = useAuth();
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<GlobalOption | null>(null);
  useEscapeKey(() => setShowModal(false), showModal);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [fieldType, setFieldType] = useState<GlobalOption['field_type']>('select');
  const [choicesText, setChoicesText] = useState('');
  const [unit, setUnit] = useState('');
  const [defaultValue, setDefaultValue] = useState('');
  const [isRequired, setIsRequired] = useState(false);
  const [showInTable, setShowInTable] = useState(true);
  const [sortOrder, setSortOrder] = useState('10');
  const [error, setError] = useState<string | null>(null);

  const openNew = () => {
    setEditing(null);
    setName('');
    setCode('');
    setFieldType('select');
    setChoicesText('');
    setUnit('');
    setDefaultValue('');
    setIsRequired(false);
    setShowInTable(true);
    setSortOrder(String(options.length + 1));
    setError(null);
    setShowModal(true);
  };

  const openEdit = (opt: GlobalOption) => {
    setEditing(opt);
    setName(opt.name);
    setCode(opt.code);
    setFieldType(opt.field_type);
    setChoicesText(opt.options.join('\n'));
    setUnit(opt.unit);
    setDefaultValue(opt.default_value);
    setIsRequired(opt.is_required);
    setShowInTable(opt.show_in_table);
    setSortOrder(String(opt.sort_order));
    setError(null);
    setShowModal(true);
  };

  const autoSlug = (val: string) =>
    val
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedChoices = choicesText
      .split(/\n|,/)
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      name: name.trim(),
      code: (code.trim() || autoSlug(name)).toLowerCase(),
      field_type: fieldType,
      options: fieldType === 'select' ? parsedChoices : [],
      unit: unit.trim(),
      default_value: defaultValue.trim(),
      is_required: isRequired,
      show_in_table: showInTable,
      sort_order: Number(sortOrder) || 0,
    };

    try {
      if (editing) {
        await apiFetch(`/api/global-options/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/global-options', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowModal(false);
      onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Eroare la salvare.');
    }
  };

  const handleDelete = async (opt: GlobalOption) => {
    if (!window.confirm(`Ștergi opțiunea generală "${opt.name}"?`)) return;
    try {
      await apiFetch(`/api/global-options/${opt.id}`, { method: 'DELETE' });
      onRefresh();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Nu s-a putut șterge opțiunea.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Opțiuni generale produse</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Definește câmpurile generale customizabile care apar automat pentru toate produsele (pe lângă opțiunile custom per produs).
          </p>
        </div>
        <button onClick={openNew} className="btn-primary">
          <Plus className="w-4 h-4" /> Opțiune generală nouă
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {options.map((opt) => {
          const t = typeLabels[opt.field_type] || typeLabels.text;
          return (
            <div key={opt.id} className="card p-4 space-y-3 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="p-2 rounded-xl bg-violet-100/80 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300">
                      <SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{opt.name}</div>
                      <div className="font-mono text-[11px] text-slate-400">{opt.code}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => openEdit(opt)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {isAdmin && (
                      <button
                        onClick={() => handleDelete(opt)}
                        className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <span className={t.cls}>{t.label}</span>
                  {opt.is_required && <span className="badge-rose">Obligatoriu</span>}
                  {opt.show_in_table && <span className="badge-sky">Vizibil în catalog</span>}
                  {opt.unit && <span className="badge-slate">Unit: {opt.unit}</span>}
                </div>

                {opt.field_type === 'select' && opt.options.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {opt.options.map((v) => (
                      <span
                        key={v}
                        className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-night-surface text-slate-600 dark:text-slate-300"
                      >
                        {v}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="text-[11px] text-slate-400 pt-2 border-t border-slate-100 dark:border-night-border flex justify-between">
                <span>Ordine: #{opt.sort_order}</span>
                <span>Implicit: {opt.default_value || '/'}</span>
              </div>
            </div>
          );
        })}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="card w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-night-border">
              <h3 className="text-base font-semibold">
                {editing ? 'Editare opțiune generală' : 'Opțiune generală nouă'}
              </h3>
              <button onClick={() => setShowModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Denumire afișată *</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (!editing) setCode(autoSlug(e.target.value));
                    }}
                    placeholder="ex. Furnizor"
                    className="input-field"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Cod tehnic *</label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="ex. furnizor"
                    className="input-field font-mono"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium mb-1">Tip câmp</label>
                  <select
                    value={fieldType}
                    onChange={(e) => setFieldType(e.target.value as GlobalOption['field_type'])}
                    className="input-field"
                  >
                    <option value="select">Listă predefinită (Select)</option>
                    <option value="text">Text liber</option>
                    <option value="number">Numeric</option>
                    <option value="boolean">Da / Nu</option>
                    <option value="date">Dată calendaristică</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Ordine</label>
                  <input
                    type="number"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    className="input-field font-mono"
                  />
                </div>
              </div>

              {fieldType === 'select' && (
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Valori posibile (câte una pe linie) *
                  </label>
                  <textarea
                    rows={4}
                    value={choicesText}
                    onChange={(e) => setChoicesText(e.target.value)}
                    placeholder={'Nou\nUtilizat\nÎn reparație\nCasat'}
                    className="input-field"
                    required
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Unitate (opțional)</label>
                  <input
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="ex. luni, kg, W"
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Valoare implicită</label>
                  <input
                    type="text"
                    value={defaultValue}
                    onChange={(e) => setDefaultValue(e.target.value)}
                    className="input-field"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isRequired}
                    onChange={(e) => setIsRequired(e.target.checked)}
                    className="rounded"
                  />
                  <span>Câmp obligatoriu</span>
                </label>
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showInTable}
                    onChange={(e) => setShowInTable(e.target.checked)}
                    className="rounded"
                  />
                  <span>Afișează coloană în catalog</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="btn-soft">
                  Anulează
                </button>
                <button type="submit" className="btn-primary">
                  Salvează opțiunea
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
