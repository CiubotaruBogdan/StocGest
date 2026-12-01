import React, { useEffect, useState } from 'react';
import {
  Building2,
  MapPin,
  Layers,
  Users,
  Warehouse as WarehouseIcon,
  ScanBarcode,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  Plus,
  Trash2,
  Sun,
  Moon,
  Sparkles,
  ShieldCheck,
  X,
  Check,
  Wand2,
} from 'lucide-react';
import { apiFetch, ApiError, setStoredToken } from '../api/client';
import { BarcodeFormat, PastelColor, User, UserRole } from '../types';
import { useTheme } from '../context/ThemeContext';

interface DraftBuilding {
  id?: number;
  code: string;
  name: string;
  address: string;
  floors: string;
  manager_name: string;
  notes: string;
}

interface DraftWarehouseType {
  id?: number;
  code: string;
  name: string;
  color_theme: PastelColor;
  description: string;
}

interface DraftResponsible {
  id?: number;
  username: string;
  full_name: string;
  email: string;
  department: string;
  role: UserRole;
  password: string;
}

interface DraftWarehouse {
  id?: number;
  code: string;
  name: string;
  building_code: string;
  warehouse_type_code: string;
  room_location: string;
  manager_name: string;
  description: string;
  verifier_usernames: string[];
}

interface SetupConfigResponse {
  setup_completed: boolean;
  has_admin: boolean;
  settings: Record<string, string>;
  buildings: DraftBuilding[];
  warehouse_types: DraftWarehouseType[];
  warehouses: Array<{
    id: number;
    code: string;
    name: string;
    building_code?: string | null;
    warehouse_type_code?: string | null;
    room_location?: string;
    location?: string;
    manager_name?: string;
    description?: string;
    verifier_usernames?: string[];
  }>;
  responsibles: Array<{
    id: number;
    username: string;
    email: string;
    full_name: string;
    department: string;
    role: UserRole;
  }>;
}

interface SetupWizardPageProps {
  isInitialInstall: boolean;
  onClose?: () => void;
  onCompleted: (result: { token?: string | null; user?: User | null }) => Promise<void> | void;
}

const COLOR_OPTIONS: Array<{ value: PastelColor; label: string; badgeClass: string }> = [
  { value: 'mint', label: 'Mentă', badgeClass: 'badge-mint' },
  { value: 'sky', label: 'Albastru pastel', badgeClass: 'badge-sky' },
  { value: 'lavender', label: 'Lavandă', badgeClass: 'badge-lavender' },
  { value: 'peach', label: 'Piersică', badgeClass: 'badge-peach' },
  { value: 'rose', label: 'Roz pastel', badgeClass: 'badge-rose' },
  { value: 'slate', label: 'Neutru', badgeClass: 'badge-slate' },
];

const STEPS = [
  { id: 1, title: 'Instituție & Adresă', short: 'Instituție', icon: Building2 },
  { id: 2, title: 'Pavilioane / Clădiri', short: 'Pavilioane', icon: MapPin },
  { id: 3, title: 'Tipuri de gestiuni', short: 'Tipuri gestiuni', icon: Layers },
  { id: 4, title: 'Responsabili & Conturi', short: 'Responsabili', icon: Users },
  { id: 5, title: 'Gestiuni & Arondare', short: 'Gestiuni', icon: WarehouseIcon },
  { id: 6, title: 'Coduri bare & Finalizare', short: 'Finalizare', icon: CheckCircle2 },
];

export const SetupWizardPage: React.FC<SetupWizardPageProps> = ({
  isInitialInstall,
  onClose,
  onCompleted,
}) => {
  const { isDark, toggleTheme } = useTheme();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasAdmin, setHasAdmin] = useState(!isInitialInstall);

  // Step 1: Institution & Address
  const [instName, setInstName] = useState('');
  const [instShort, setInstShort] = useState('StocGest');
  const [instCui, setInstCui] = useState('');
  const [instAddress, setInstAddress] = useState('');
  const [instCity, setInstCity] = useState('');
  const [instPhone, setInstPhone] = useState('');
  const [instEmail, setInstEmail] = useState('');
  const [instDirector, setInstDirector] = useState('');

  // Step 2: Buildings (Pavilioane)
  const [buildings, setBuildings] = useState<DraftBuilding[]>([]);

  // Step 3: Warehouse Types (Tipuri de gestiuni)
  const [warehouseTypes, setWarehouseTypes] = useState<DraftWarehouseType[]>([]);

  // Step 4: Primary Admin (if !hasAdmin) + Responsibles
  const [adminFullName, setAdminFullName] = useState('Administrator Sistem');
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminEmail, setAdminEmail] = useState('admin@institutie.local');
  const [adminDept, setAdminDept] = useState('Serviciul IT & Administrare');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirm, setAdminConfirm] = useState('');
  const [responsibles, setResponsibles] = useState<DraftResponsible[]>([]);

  // Step 5: Warehouses
  const [warehouses, setWarehouses] = useState<DraftWarehouse[]>([]);

  // Step 6: Barcode & Platform Policies
  const [barcodeFormat, setBarcodeFormat] = useState<BarcodeFormat>('CODE128');
  const [barcodePrefix, setBarcodePrefix] = useState('INST');
  const [ean13Prefix, setEan13Prefix] = useState('200');
  const [nextSeq, setNextSeq] = useState('1');
  const [allowSelfReg, setAllowSelfReg] = useState(true);
  const [allowNegStock, setAllowNegStock] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const cfg = await apiFetch<SetupConfigResponse>('/api/setup/config');
        setHasAdmin(cfg.has_admin);
        const s = cfg.settings || {};
        setInstName(s.institution_name || '');
        setInstShort(s.institution_short_name || 'StocGest');
        setInstCui(s.institution_cui || '');
        setInstAddress(s.institution_address || '');
        setInstCity(s.institution_city || '');
        setInstPhone(s.institution_phone || '');
        setInstEmail(s.institution_email || '');
        setInstDirector(s.institution_director || '');

        setBarcodeFormat((s.barcode_default_format as BarcodeFormat) || 'CODE128');
        setBarcodePrefix(s.barcode_prefix || 'INST');
        setEan13Prefix(s.ean13_prefix || '200');
        setNextSeq(s.barcode_next_sequence || '1');
        setAllowSelfReg(s.allow_self_registration !== 'false');
        setAllowNegStock(s.allow_negative_stock === 'true');

        if (cfg.buildings.length > 0) {
          setBuildings(
            cfg.buildings.map((b) => ({
              id: b.id,
              code: b.code,
              name: b.name,
              address: b.address || '',
              floors: b.floors || '',
              manager_name: b.manager_name || '',
              notes: b.notes || '',
            }))
          );
        } else {
          setBuildings([
            {
              code: 'CORP-A',
              name: 'Pavilion A — Administrativ',
              address: s.institution_address || '',
              floors: 'P+2',
              manager_name: '',
              notes: 'Sediu administrativ și birouri',
            },
          ]);
        }

        if (cfg.warehouse_types.length > 0) {
          setWarehouseTypes(
            cfg.warehouse_types.map((wt) => ({
              id: wt.id,
              code: wt.code,
              name: wt.name,
              color_theme: wt.color_theme || 'sky',
              description: wt.description || '',
            }))
          );
        } else {
          setWarehouseTypes([
            {
              code: 'MAGAZIE',
              name: 'Magazie centrală & materiale',
              color_theme: 'mint',
              description: 'Stocuri curente și recepție centralizată',
            },
            {
              code: 'IT_ECHIP',
              name: 'Echipamente IT & Mijloace fixe',
              color_theme: 'sky',
              description: 'Stații de lucru, imprimante, rețelistică',
            },
            {
              code: 'CONSUMABILE',
              name: 'Birotică & Consumabile',
              color_theme: 'lavender',
              description: 'Papetărie, dosare și materiale de birou',
            },
            {
              code: 'TEHNIC_PSI',
              name: 'Întreținere, Tehnic & PSI',
              color_theme: 'peach',
              description: 'Piese tehnice, materiale întreținere și PSI',
            },
          ]);
        }

        setResponsibles(
          cfg.responsibles.map((r) => ({
            id: r.id,
            username: r.username,
            full_name: r.full_name,
            email: r.email,
            department: r.department || '',
            role: r.role,
            password: '',
          }))
        );

        setWarehouses(
          cfg.warehouses.map((w) => ({
            id: w.id,
            code: w.code,
            name: w.name,
            building_code: w.building_code || '',
            warehouse_type_code: w.warehouse_type_code || '',
            room_location: w.room_location || w.location || '',
            manager_name: w.manager_name || '',
            description: w.description || '',
            verifier_usernames: w.verifier_usernames || [],
          }))
        );
      } catch (err: unknown) {
        setError(err instanceof ApiError ? err.message : 'Nu s-a putut încărca configurarea.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // All candidate manager names (admin + responsibles)
  const availableManagers = Array.from(
    new Set(
      [
        !hasAdmin && adminFullName.trim() ? adminFullName.trim() : '',
        ...responsibles.map((r) => r.full_name.trim()).filter(Boolean),
      ].filter(Boolean)
    )
  );

  // All verifier accounts (existing or newly added in Step 4)
  const availableVerifiers = responsibles.filter(
    (r) => r.role === 'verificator' && r.username.trim()
  );

  const validateStep = (s: number): string | null => {
    if (s === 1) {
      if (instName.trim().length < 2) return 'Introduceți denumirea oficială a instituției.';
      if (instAddress.trim().length < 2) return 'Introduceți adresa sediului principal al instituției.';
    }
    if (s === 2) {
      for (const b of buildings) {
        if (!b.code.trim() || b.name.trim().length < 2) {
          return 'Fiecare pavilion trebuie să aibă un cod și o denumire (minim 2 caractere).';
        }
      }
    }
    if (s === 3) {
      for (const wt of warehouseTypes) {
        if (!wt.code.trim() || wt.name.trim().length < 2) {
          return 'Fiecare tip de gestiune trebuie să aibă un cod și o denumire.';
        }
      }
    }
    if (s === 4) {
      if (!hasAdmin) {
        if (adminFullName.trim().length < 2) return 'Introduceți numele complet al Administratorului principal.';
        if (adminUsername.trim().length < 3) return 'Username-ul Administratorului trebuie să aibă minim 3 caractere.';
        if (!adminEmail.includes('@')) return 'Introduceți o adresă de email validă pentru Administrator.';
        if (adminPassword.length < 6) return 'Parola Administratorului trebuie să aibă minim 6 caractere.';
        if (adminPassword !== adminConfirm) return 'Parola și confirmarea parolei Administratorului nu coincid.';
      }
      for (const r of responsibles) {
        if (!r.full_name.trim() || !r.username.trim() || !r.email.includes('@')) {
          return 'Verificați ca toți responsabilii adăugați să aibă nume complet, username și email valid.';
        }
        if (!r.id && r.password && r.password.length < 6) {
          return `Parola pentru "${r.full_name}" trebuie să aibă minim 6 caractere (sau lăsați necompletat pentru parola implicită).`;
        }
      }
    }
    if (s === 5) {
      for (const w of warehouses) {
        if (!w.code.trim() || w.name.trim().length < 2) {
          return 'Fiecare gestiune trebuie să aibă cod și denumire.';
        }
      }
    }
    return null;
  };

  const goNext = () => {
    const err = validateStep(step);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setStep((prev) => Math.min(STEPS.length, prev + 1));
  };

  const goPrev = () => {
    setError(null);
    setStep((prev) => Math.max(1, prev - 1));
  };

  const handleFinish = async () => {
    for (let s = 1; s <= 5; s++) {
      const err = validateStep(s);
      if (err) {
        setStep(s);
        setError(err);
        return;
      }
    }
    setError(null);
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        institution: {
          institution_name: instName.trim(),
          institution_short_name: instShort.trim() || 'StocGest',
          institution_cui: instCui.trim(),
          institution_address: instAddress.trim(),
          institution_city: instCity.trim(),
          institution_phone: instPhone.trim(),
          institution_email: instEmail.trim(),
          institution_director: instDirector.trim(),
        },
        buildings: buildings.map((b) => ({
          ...(b.id ? { id: b.id } : {}),
          code: b.code.trim().toUpperCase(),
          name: b.name.trim(),
          address: b.address.trim(),
          floors: b.floors.trim(),
          manager_name: b.manager_name.trim(),
          notes: b.notes.trim(),
        })),
        warehouse_types: warehouseTypes.map((wt) => ({
          ...(wt.id ? { id: wt.id } : {}),
          code: wt.code.trim().toUpperCase(),
          name: wt.name.trim(),
          color_theme: wt.color_theme,
          description: wt.description.trim(),
        })),
        responsibles: responsibles.map((r) => ({
          ...(r.id ? { id: r.id } : {}),
          username: r.username.trim(),
          full_name: r.full_name.trim(),
          email: r.email.trim(),
          department: r.department.trim(),
          role: r.role,
          password: r.password,
        })),
        warehouses: warehouses.map((w) => ({
          ...(w.id ? { id: w.id } : {}),
          code: w.code.trim().toUpperCase(),
          name: w.name.trim(),
          building_code: w.building_code,
          warehouse_type_code: w.warehouse_type_code,
          room_location: w.room_location.trim(),
          manager_name: w.manager_name.trim(),
          description: w.description.trim(),
          verifier_usernames: w.verifier_usernames,
        })),
        policies: {
          barcode_default_format: barcodeFormat,
          barcode_prefix: barcodePrefix.trim().toUpperCase() || 'INST',
          ean13_prefix: /^\d{3}$/.test(ean13Prefix.trim()) ? ean13Prefix.trim() : '200',
          barcode_next_sequence: Math.max(1, Number(nextSeq) || 1),
          allow_self_registration: allowSelfReg,
          allow_negative_stock: allowNegStock,
        },
      };

      if (!hasAdmin) {
        payload.admin_account = {
          username: adminUsername.trim(),
          full_name: adminFullName.trim(),
          email: adminEmail.trim(),
          department: adminDept.trim() || 'Administrare Sistem',
          password: adminPassword,
        };
      }

      const res = await apiFetch<{
        ok: boolean;
        message: string;
        token?: string | null;
        user?: User | null;
      }>('/api/setup/complete', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res.token) {
        setStoredToken(res.token);
      }
      await onCompleted({ token: res.token, user: res.user });
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Eroare la salvarea configurării.');
    } finally {
      setSaving(false);
    }
  };

  const loadSampleBuildings = () => {
    setBuildings([
      {
        code: 'CORP-A',
        name: 'Pavilion A — Administrativ & Birouri',
        address: instAddress || 'Sediu principal',
        floors: 'S+P+2',
        manager_name: '',
        notes: 'Secretariat, birotică, magazie centrală',
      },
      {
        code: 'CORP-B',
        name: 'Pavilion B — IT & Laboratoare',
        address: instAddress || 'Sediu principal',
        floors: 'P+2',
        manager_name: '',
        notes: 'Infrastructură IT, laboratoare și servicii tehnice',
      },
      {
        code: 'ANEXA-T',
        name: 'Anexa Tehnică & Depozite',
        address: instAddress || 'Curte tehnică',
        floors: 'P',
        manager_name: '',
        notes: 'Depozit materiale întreținere, piese și echipamente PSI',
      },
    ]);
  };

  const addBuilding = () => {
    setBuildings((prev) => [
      ...prev,
      {
        code: `PAV-${prev.length + 1}`,
        name: '',
        address: instAddress,
        floors: 'P+1',
        manager_name: '',
        notes: '',
      },
    ]);
  };

  const addWarehouseType = () => {
    const colors: PastelColor[] = ['mint', 'sky', 'lavender', 'peach', 'rose', 'slate'];
    setWarehouseTypes((prev) => [
      ...prev,
      {
        code: `TIP-${prev.length + 1}`,
        name: '',
        color_theme: colors[prev.length % colors.length],
        description: '',
      },
    ]);
  };

  const addResponsible = (role: UserRole = 'gestionar') => {
    setResponsibles((prev) => [
      ...prev,
      {
        username: '',
        full_name: '',
        email: '',
        department: role === 'verificator' ? 'Comisia de Inventariere' : 'Serviciul Gestiune',
        role,
        password: '',
      },
    ]);
  };

  const addWarehouse = () => {
    setWarehouses((prev) => [
      ...prev,
      {
        code: `G-${String(prev.length + 1).padStart(2, '0')}`,
        name: '',
        building_code: buildings[0]?.code || '',
        warehouse_type_code: warehouseTypes[0]?.code || '',
        room_location: '',
        manager_name: availableManagers[0] || '',
        description: '',
        verifier_usernames: [],
      },
    ]);
  };

  const toggleWarehouseVerifier = (whIndex: number, username: string) => {
    setWarehouses((prev) =>
      prev.map((w, idx) => {
        if (idx !== whIndex) return w;
        const has = w.verifier_usernames.includes(username);
        return {
          ...w,
          verifier_usernames: has
            ? w.verifier_usernames.filter((u) => u !== username)
            : [...w.verifier_usernames, username],
        };
      })
    );
  };

  const previewBarcode =
    barcodeFormat === 'EAN13'
      ? `${(ean13Prefix || '200').padEnd(3, '0')}${String(Math.max(1, Number(nextSeq) || 1)).padStart(9, '0')}X`
      : `${(barcodePrefix || 'INST').toUpperCase()}-${String(Math.max(1, Number(nextSeq) || 1)).padStart(6, '0')}`;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-night-bg text-slate-800 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-night-surface/90 backdrop-blur-md border-b border-slate-200/80 dark:border-night-border px-4 sm:px-8 py-3.5">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 flex items-center justify-center">
              <Wand2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-semibold text-sm sm:text-base text-slate-900 dark:text-white">
                  StocGest · Asistent instalare & configurare platformă
                </h1>
                <span className={isInitialInstall ? 'badge-mint text-[10px]' : 'badge-lavender text-[10px]'}>
                  {isInitialInstall ? 'Inițializare platformă' : 'Configurare structură'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Pasul {step} din {STEPS.length} — {STEPS[step - 1].title}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button onClick={toggleTheme} className="btn-soft text-xs py-1.5 px-3">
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
            {onClose && (
              <button onClick={onClose} className="btn-soft text-xs py-1.5 px-3">
                <X className="w-3.5 h-3.5" /> Înapoi la platformă
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 py-6 space-y-6">
        {/* Stepper Bar */}
        <div className="card p-3 sm:p-4">
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            {STEPS.map((st) => {
              const Icon = st.icon;
              const isCurrent = st.id === step;
              const isDone = st.id < step;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    if (st.id < step || !isInitialInstall) {
                      setError(null);
                      setStep(st.id);
                    }
                  }}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl text-left transition text-xs ${
                    isCurrent
                      ? 'bg-sky-100/90 dark:bg-sky-900/50 text-sky-900 dark:text-sky-100 font-semibold ring-1 ring-sky-300 dark:ring-sky-700'
                      : isDone
                        ? 'bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80'
                        : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100/60 dark:hover:bg-night-surface'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                      isCurrent
                        ? 'bg-sky-600 text-white'
                        : isDone
                          ? 'bg-emerald-500 text-white'
                          : 'bg-slate-100 dark:bg-night-surface text-slate-400'
                    }`}
                  >
                    {isDone ? <Check className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
                  </span>
                  <span className="truncate">{st.short}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-4 py-3 text-xs text-rose-700 dark:text-rose-200 font-medium">
            {error}
          </div>
        )}

        {loading ? (
          <div className="card p-12 text-center text-xs text-slate-400">
            Se încarcă configurarea platformei...
          </div>
        ) : (
          <div className="card p-5 sm:p-7 space-y-6">
            {/* ============================================================= */}
            {/* STEP 1: INSTITUTION IDENTITY & ADDRESS                        */}
            {/* ============================================================= */}
            {step === 1 && (
              <div className="space-y-5">
                <div className="flex items-start gap-3">
                  <span className="p-2.5 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300">
                    <Building2 className="w-5 h-5" />
                  </span>
                  <div>
                    <h2 className="text-lg font-semibold">Date instituție & Adresă sediu</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Aceste informații apar în antetul platformei, pe etichete și pe Procesele-Verbale de inventariere.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium mb-1">Denumire oficială instituție *</label>
                    <input
                      type="text"
                      value={instName}
                      onChange={(e) => setInstName(e.target.value)}
                      placeholder="ex. Primăria Municipiului / Spitalul Clinic / Universitatea..."
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Acronim / Nume scurt</label>
                    <input
                      type="text"
                      value={instShort}
                      onChange={(e) => setInstShort(e.target.value)}
                      placeholder="ex. StocGest"
                      className="input-field"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium mb-1">Adresa sediului principal *</label>
                    <input
                      type="text"
                      value={instAddress}
                      onChange={(e) => setInstAddress(e.target.value)}
                      placeholder="Str., nr., sector / clădire"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Localitate / Județ</label>
                    <input
                      type="text"
                      value={instCity}
                      onChange={(e) => setInstCity(e.target.value)}
                      placeholder="ex. București / Cluj-Napoca"
                      className="input-field"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">CUI / CIF</label>
                    <input
                      type="text"
                      value={instCui}
                      onChange={(e) => setInstCui(e.target.value)}
                      placeholder="ex. RO12345678"
                      className="input-field font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Telefon administrație</label>
                    <input
                      type="text"
                      value={instPhone}
                      onChange={(e) => setInstPhone(e.target.value)}
                      placeholder="ex. 021-310-0000"
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Email oficial</label>
                    <input
                      type="email"
                      value={instEmail}
                      onChange={(e) => setInstEmail(e.target.value)}
                      placeholder="secretariat@institutie.ro"
                      className="input-field"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    Conducător instituție / Director (pentru antet Procese-Verbale)
                  </label>
                  <input
                    type="text"
                    value={instDirector}
                    onChange={(e) => setInstDirector(e.target.value)}
                    placeholder="Nume și prenume conducător instituție"
                    className="input-field sm:max-w-md"
                  />
                </div>
              </div>
            )}

            {/* ============================================================= */}
            {/* STEP 2: BUILDINGS / PAVILIOANE                                */}
            {/* ============================================================= */}
            {step === 2 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="p-2.5 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
                      <MapPin className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">Pavilioane / Corpuri de clădire</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Definește corpurile, pavilioanele sau punctele de lucru unde se află gestiunile și birourile.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={loadSampleBuildings}
                      className="btn-pastel-lavender text-xs"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Șablon 3 pavilioane
                    </button>
                    <button type="button" onClick={addBuilding} className="btn-primary text-xs">
                      <Plus className="w-3.5 h-3.5" /> Adaugă pavilion
                    </button>
                  </div>
                </div>

                {buildings.length === 0 ? (
                  <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-night-border text-center text-xs text-slate-400">
                    Nu ai adăugat încă niciun pavilion. Poți apăsa „Adaugă pavilion” sau „Șablon 3 pavilioane”.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {buildings.map((b, idx) => (
                      <div
                        key={b.id ?? `new-b-${idx}`}
                        className="p-4 rounded-2xl bg-slate-50/80 dark:bg-night-surface/70 border border-slate-200/70 dark:border-night-border space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Cod *</label>
                            <input
                              type="text"
                              value={b.code}
                              onChange={(e) =>
                                setBuildings((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, code: e.target.value } : x))
                                )
                              }
                              placeholder="CORP-A"
                              className="input-field font-mono text-xs"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Denumire pavilion *</label>
                            <input
                              type="text"
                              value={b.name}
                              onChange={(e) =>
                                setBuildings((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                                )
                              }
                              placeholder="Pavilion A — Administrativ"
                              className="input-field text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Etaje / Zone</label>
                            <input
                              type="text"
                              value={b.floors}
                              onChange={(e) =>
                                setBuildings((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, floors: e.target.value } : x))
                                )
                              }
                              placeholder="S+P+2"
                              className="input-field text-xs"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Responsabil clădire</label>
                            <input
                              type="text"
                              value={b.manager_name}
                              onChange={(e) =>
                                setBuildings((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, manager_name: e.target.value } : x))
                                )
                              }
                              placeholder="Nume responsabil"
                              className="input-field text-xs"
                            />
                          </div>
                          <div className="sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => setBuildings((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              title="Elimină din listă"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={b.address}
                            onChange={(e) =>
                              setBuildings((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, address: e.target.value } : x))
                              )
                            }
                            placeholder="Adresă / punct de lucru (dacă diferă de sediul principal)"
                            className="input-field text-xs"
                          />
                          <input
                            type="text"
                            value={b.notes}
                            onChange={(e) =>
                              setBuildings((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, notes: e.target.value } : x))
                              )
                            }
                            placeholder="Observații (ex. acces auto, laboratoare, arhivă)"
                            className="input-field text-xs"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ============================================================= */}
            {/* STEP 3: WAREHOUSE TYPES (TIPURI DE GESTIUNI)                  */}
            {/* ============================================================= */}
            {step === 3 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="p-2.5 rounded-xl bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300">
                      <Layers className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">Tipuri de gestiuni</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Clasifică gestiunile instituției (ex. Magazie, IT & Mijloace fixe, Consumabile, Obiecte inventar, PSI) cu etichete pastel.
                      </p>
                    </div>
                  </div>
                  <button type="button" onClick={addWarehouseType} className="btn-primary text-xs">
                    <Plus className="w-3.5 h-3.5" /> Adaugă tip gestiune
                  </button>
                </div>

                <div className="space-y-3">
                  {warehouseTypes.map((wt, idx) => {
                    const colorMeta =
                      COLOR_OPTIONS.find((c) => c.value === wt.color_theme) || COLOR_OPTIONS[1];
                    return (
                      <div
                        key={wt.id ?? `new-wt-${idx}`}
                        className="p-4 rounded-2xl bg-slate-50/80 dark:bg-night-surface/70 border border-slate-200/70 dark:border-night-border"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Cod *</label>
                            <input
                              type="text"
                              value={wt.code}
                              onChange={(e) =>
                                setWarehouseTypes((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, code: e.target.value } : x))
                                )
                              }
                              className="input-field font-mono text-xs"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Denumire tip *</label>
                            <input
                              type="text"
                              value={wt.name}
                              onChange={(e) =>
                                setWarehouseTypes((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                                )
                              }
                              placeholder="ex. Obiecte de inventar"
                              className="input-field text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Culoare pastel</label>
                            <select
                              value={wt.color_theme}
                              onChange={(e) =>
                                setWarehouseTypes((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? { ...x, color_theme: e.target.value as PastelColor }
                                      : x
                                  )
                                )
                              }
                              className="input-field text-xs"
                            >
                              {COLOR_OPTIONS.map((c) => (
                                <option key={c.value} value={c.value}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Descriere scurtă</label>
                            <input
                              type="text"
                              value={wt.description}
                              onChange={(e) =>
                                setWarehouseTypes((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, description: e.target.value } : x
                                  )
                                )
                              }
                              placeholder="Ce bunuri intră aici..."
                              className="input-field text-xs"
                            />
                          </div>
                          <div className="sm:col-span-1 flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setWarehouseTypes((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
                          <span>Previzualizare etichetă:</span>
                          <span className={colorMeta.badgeClass}>
                            {wt.name || wt.code || 'Tip gestiune'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ============================================================= */}
            {/* STEP 4: PRIMARY ADMIN & RESPONSIBLES                          */}
            {/* ============================================================= */}
            {step === 4 && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="p-2.5 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                      <Users className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">Responsabili, Gestionari & Verificatori</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Configurează conturile inițiale ale responsabililor. Aceștia vor putea fi alocați direct pe gestiuni în pasul următor.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => addResponsible('gestionar')}
                      className="btn-pastel-sky text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" /> Gestionar nou
                    </button>
                    <button
                      type="button"
                      onClick={() => addResponsible('verificator')}
                      className="btn-pastel-mint text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" /> Verificator nou
                    </button>
                  </div>
                </div>

                {/* Primary Admin creation (only on fresh install without admin) */}
                {!hasAdmin && (
                  <div className="p-4 rounded-2xl bg-violet-50/70 dark:bg-violet-950/30 border border-violet-200/80 dark:border-violet-800/70 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-violet-900 dark:text-violet-200">
                      <ShieldCheck className="w-4 h-4" /> Cont Administrator Principal (obligatoriu la instalare)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium mb-1">Nume complet *</label>
                        <input
                          type="text"
                          value={adminFullName}
                          onChange={(e) => setAdminFullName(e.target.value)}
                          className="input-field text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium mb-1">Username *</label>
                        <input
                          type="text"
                          value={adminUsername}
                          onChange={(e) => setAdminUsername(e.target.value)}
                          className="input-field font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium mb-1">Email *</label>
                        <input
                          type="email"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          className="input-field text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium mb-1">Departament</label>
                        <input
                          type="text"
                          value={adminDept}
                          onChange={(e) => setAdminDept(e.target.value)}
                          className="input-field text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium mb-1">Parolă (min. 6 car.) *</label>
                        <input
                          type="password"
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          placeholder="Alegeți o parolă sigură"
                          className="input-field text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium mb-1">Confirmare parolă *</label>
                        <input
                          type="password"
                          value={adminConfirm}
                          onChange={(e) => setAdminConfirm(e.target.value)}
                          placeholder="Repetați parola"
                          className="input-field text-xs"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Responsibles list */}
                {responsibles.length === 0 ? (
                  <div className="p-6 rounded-2xl border border-dashed border-slate-200 dark:border-night-border text-center text-xs text-slate-400">
                    Nu ai adăugat încă responsabili suplimentari. Poți adăuga gestionari și verificatori acum sau ulterior din panoul Administrare.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {responsibles.map((r, idx) => (
                      <div
                        key={r.id ?? `new-r-${idx}`}
                        className="p-3.5 rounded-2xl bg-slate-50/80 dark:bg-night-surface/70 border border-slate-200/70 dark:border-night-border"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                          <div className="sm:col-span-3">
                            <label className="block text-[11px] text-slate-500 mb-1">Nume complet *</label>
                            <input
                              type="text"
                              value={r.full_name}
                              onChange={(e) =>
                                setResponsibles((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, full_name: e.target.value } : x))
                                )
                              }
                              placeholder="ex. Ion Popescu"
                              className="input-field text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] text-slate-500 mb-1">Username *</label>
                            <input
                              type="text"
                              value={r.username}
                              disabled={Boolean(r.id)}
                              onChange={(e) =>
                                setResponsibles((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, username: e.target.value } : x))
                                )
                              }
                              placeholder="ion.popescu"
                              className="input-field font-mono text-xs disabled:opacity-60"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] text-slate-500 mb-1">Email *</label>
                            <input
                              type="email"
                              value={r.email}
                              disabled={Boolean(r.id)}
                              onChange={(e) =>
                                setResponsibles((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, email: e.target.value } : x))
                                )
                              }
                              placeholder="ion@inst.ro"
                              className="input-field text-xs disabled:opacity-60"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] text-slate-500 mb-1">Rol</label>
                            <select
                              value={r.role}
                              disabled={Boolean(r.id)}
                              onChange={(e) =>
                                setResponsibles((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, role: e.target.value as UserRole } : x
                                  )
                                )
                              }
                              className="input-field text-xs disabled:opacity-60"
                            >
                              <option value="gestionar">Gestionar</option>
                              <option value="verificator">Verificator</option>
                              <option value="administrator">Administrator</option>
                              <option value="utilizator">Utilizator</option>
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] text-slate-500 mb-1">
                              {r.id ? 'Departament' : 'Parolă inițială'}
                            </label>
                            {r.id ? (
                              <input
                                type="text"
                                value={r.department}
                                onChange={(e) =>
                                  setResponsibles((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, department: e.target.value } : x
                                    )
                                  )
                                }
                                className="input-field text-xs"
                              />
                            ) : (
                              <input
                                type="password"
                                value={r.password}
                                onChange={(e) =>
                                  setResponsibles((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, password: e.target.value } : x))
                                  )
                                }
                                placeholder="Implicit: StocGest2026!"
                                className="input-field text-xs"
                              />
                            )}
                          </div>
                          <div className="sm:col-span-1 flex justify-end">
                            {r.id ? (
                              <span className="badge-mint text-[10px]">Activ</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setResponsibles((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="p-2 rounded-xl text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ============================================================= */}
            {/* STEP 5: WAREHOUSES (LINKED TO PAVILION + TYPE + RESPONSIBLE)  */}
            {/* ============================================================= */}
            {step === 5 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="p-2.5 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300">
                      <WarehouseIcon className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">Gestiuni inițiale, Pavilioane & Responsabili</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Asociază fiecare gestiune cu un pavilion, un tip de gestiune, responsabilul (gestionarul) și verificatorii arondați.
                      </p>
                    </div>
                  </div>
                  <button type="button" onClick={addWarehouse} className="btn-primary text-xs">
                    <Plus className="w-3.5 h-3.5" /> Adaugă gestiune
                  </button>
                </div>

                {warehouses.length === 0 ? (
                  <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-night-border text-center text-xs text-slate-400">
                    Nu ai definit încă gestiuni. Apasă „Adaugă gestiune” pentru a crea prima gestiune a instituției.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {warehouses.map((w, idx) => (
                      <div
                        key={w.id ?? `new-wh-${idx}`}
                        className="p-4 rounded-2xl bg-slate-50/80 dark:bg-night-surface/70 border border-slate-200/70 dark:border-night-border space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Cod *</label>
                            <input
                              type="text"
                              value={w.code}
                              onChange={(e) =>
                                setWarehouses((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, code: e.target.value } : x))
                                )
                              }
                              className="input-field font-mono text-xs"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Denumire gestiune *</label>
                            <input
                              type="text"
                              value={w.name}
                              onChange={(e) =>
                                setWarehouses((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                                )
                              }
                              placeholder="ex. Magazie Centrală"
                              className="input-field text-xs"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Pavilion</label>
                            <select
                              value={w.building_code}
                              onChange={(e) =>
                                setWarehouses((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, building_code: e.target.value } : x
                                  )
                                )
                              }
                              className="input-field text-xs"
                            >
                              <option value="">— Fără pavilion —</option>
                              {buildings.map((b) => (
                                <option key={b.code} value={b.code}>
                                  {b.code} — {b.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 mb-1">Tip gestiune</label>
                            <select
                              value={w.warehouse_type_code}
                              onChange={(e) =>
                                setWarehouses((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, warehouse_type_code: e.target.value } : x
                                  )
                                )
                              }
                              className="input-field text-xs"
                            >
                              <option value="">— General —</option>
                              {warehouseTypes.map((wt) => (
                                <option key={wt.code} value={wt.code}>
                                  {wt.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-1 flex justify-end">
                            {!w.id && (
                              <button
                                type="button"
                                onClick={() =>
                                  setWarehouses((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="p-2 rounded-xl text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Etaj / Cameră / Zonă</label>
                            <input
                              type="text"
                              value={w.room_location}
                              onChange={(e) =>
                                setWarehouses((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, room_location: e.target.value } : x
                                  )
                                )
                              }
                              placeholder="ex. Parter, Camera P12"
                              className="input-field text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Responsabil / Gestionar</label>
                            <input
                              type="text"
                              list={`managers-list-${idx}`}
                              value={w.manager_name}
                              onChange={(e) =>
                                setWarehouses((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, manager_name: e.target.value } : x
                                  )
                                )
                              }
                              placeholder="Alege sau scrie responsabilul"
                              className="input-field text-xs"
                            />
                            <datalist id={`managers-list-${idx}`}>
                              {availableManagers.map((m) => (
                                <option key={m} value={m} />
                              ))}
                            </datalist>
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Descriere</label>
                            <input
                              type="text"
                              value={w.description}
                              onChange={(e) =>
                                setWarehouses((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, description: e.target.value } : x
                                  )
                                )
                              }
                              placeholder="Notă scurtă"
                              className="input-field text-xs"
                            />
                          </div>
                        </div>

                        {availableVerifiers.length > 0 && (
                          <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-[11px] text-slate-500 font-medium">
                              Verificatori arondați:
                            </span>
                            {availableVerifiers.map((v) => {
                              const checked = w.verifier_usernames.includes(v.username);
                              return (
                                <label
                                  key={v.username}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border cursor-pointer text-[11px] transition ${
                                    checked
                                      ? 'bg-emerald-100/80 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                                      : 'bg-white dark:bg-night-card border-slate-200 dark:border-night-border text-slate-500'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleWarehouseVerifier(idx, v.username)}
                                    className="rounded"
                                  />
                                  <span>{v.full_name || v.username}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ============================================================= */}
            {/* STEP 6: BARCODES, POLICIES & FINAL SUMMARY                    */}
            {/* ============================================================= */}
            {step === 6 && (
              <div className="space-y-6">
                <div className="flex items-start gap-3">
                  <span className="p-2.5 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                    <ScanBarcode className="w-5 h-5" />
                  </span>
                  <div>
                    <h2 className="text-lg font-semibold">Coduri de bare incrementale, Politici & Sumar final</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Stabilește formatul codurilor de bare și verifică sumarul înainte de a finaliza configurarea.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium mb-1">Format implicit</label>
                    <select
                      value={barcodeFormat}
                      onChange={(e) => setBarcodeFormat(e.target.value as BarcodeFormat)}
                      className="input-field text-xs"
                    >
                      <option value="CODE128">CODE 128 (Recomandat)</option>
                      <option value="EAN13">EAN-13 (13 cifre)</option>
                      <option value="CODE39">CODE 39</option>
                      <option value="QR">QR Code</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Prefix incremental</label>
                    <input
                      type="text"
                      value={barcodePrefix}
                      onChange={(e) => setBarcodePrefix(e.target.value.toUpperCase())}
                      className="input-field font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Prefix EAN-13 (3 cifre)</label>
                    <input
                      type="text"
                      maxLength={3}
                      value={ean13Prefix}
                      onChange={(e) => setEan13Prefix(e.target.value)}
                      className="input-field font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Nr. start secvență</label>
                    <input
                      type="number"
                      min={1}
                      value={nextSeq}
                      onChange={(e) => setNextSeq(e.target.value)}
                      className="input-field font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="px-4 py-2.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/60 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sky-800 dark:text-sky-200">
                    Exemplu următorul cod generat automat:
                  </span>
                  <span className="font-mono font-bold text-sm text-sky-900 dark:text-sky-100">
                    {previewBarcode}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200/80 dark:border-night-border cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={allowSelfReg}
                      onChange={(e) => setAllowSelfReg(e.target.checked)}
                      className="mt-0.5 rounded"
                    />
                    <div>
                      <div className="font-medium">Permite cereri de cont nou (cu aprobare Admin)</div>
                      <div className="text-[11px] text-slate-400">
                        Angajații pot solicita acces, iar conturile rămân blocate până la aprobarea Administratorului.
                      </div>
                    </div>
                  </label>
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200/80 dark:border-night-border cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={allowNegStock}
                      onChange={(e) => setAllowNegStock(e.target.checked)}
                      className="mt-0.5 rounded"
                    />
                    <div>
                      <div className="font-medium">Permite stoc negativ la ieșiri</div>
                      <div className="text-[11px] text-slate-400">
                        Implicit dezactivat (recomandat pentru disciplina de gestiune instituțională).
                      </div>
                    </div>
                  </label>
                </div>

                {/* Final visual summary */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-night-surface border border-slate-200/80 dark:border-night-border space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Sumar configurare platformă
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-white dark:bg-night-card border border-slate-200/60 dark:border-night-border">
                      <div className="text-[11px] text-slate-400">Pavilioane</div>
                      <div className="text-lg font-bold">{buildings.length}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-night-card border border-slate-200/60 dark:border-night-border">
                      <div className="text-[11px] text-slate-400">Tipuri gestiuni</div>
                      <div className="text-lg font-bold">{warehouseTypes.length}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-night-card border border-slate-200/60 dark:border-night-border">
                      <div className="text-[11px] text-slate-400">Responsabili</div>
                      <div className="text-lg font-bold">
                        {responsibles.length + (!hasAdmin ? 1 : 0)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-night-card border border-slate-200/60 dark:border-night-border">
                      <div className="text-[11px] text-slate-400">Gestiuni</div>
                      <div className="text-lg font-bold">{warehouses.length}</div>
                    </div>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                    <div>
                      <strong>Instituție:</strong> {instName || '—'} {instCui ? `(${instCui})` : ''}
                    </div>
                    <div>
                      <strong>Adresă:</strong> {instAddress || '—'}
                      {instCity ? `, ${instCity}` : ''}
                    </div>
                    {instDirector && (
                      <div>
                        <strong>Director:</strong> {instDirector}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Footer Navigation Buttons */}
            <div className="pt-4 border-t border-slate-200/70 dark:border-night-border flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={goPrev}
                disabled={step === 1 || saving}
                className="btn-soft text-xs px-4 py-2 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" /> Pasul anterior
              </button>

              {step < STEPS.length ? (
                <button type="button" onClick={goNext} className="btn-primary text-xs px-5 py-2.5">
                  Pasul următor <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleFinish}
                  disabled={saving}
                  className="btn-primary text-xs px-6 py-2.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {saving
                    ? 'Se salvează configurația...'
                    : isInitialInstall
                      ? 'Finalizează instalarea platformei'
                      : 'Salvează configurația platformei'}
                </button>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
