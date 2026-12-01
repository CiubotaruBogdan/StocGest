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
  Mail,
  ClipboardCheck,
  ShieldAlert,
  LogOut,
  Copy,
} from 'lucide-react';
import { apiFetch, ApiError, setStoredToken } from '../api/client';
import { BarcodeFormat, PastelColor, User, UserRole } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { PasswordStrengthInput } from '../components/PasswordStrengthInput';
import { checkStrongPassword } from '../utils/password';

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
  building_code: string;
  warehouse_type_code: string;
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

interface CreatedAccountSummary {
  username: string;
  email: string;
  full_name: string;
  role: string;
  generated_password: string;
  email_status: 'sent_smtp' | 'queued_local';
  email_note: string;
}

interface SetupConfigResponse {
  setup_completed: boolean;
  has_admin: boolean;
  admin_must_change_password?: boolean;
  current_admin?: {
    id: number;
    username: string;
    full_name: string;
    email: string;
    department: string;
  } | null;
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
    building_code?: string | null;
    warehouse_type_code?: string | null;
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
  { id: 1, title: 'Securitate și instituție', short: 'Instituție', icon: Building2 },
  { id: 2, title: 'Pavilioane / clădiri', short: 'Pavilioane', icon: MapPin },
  { id: 3, title: 'Tipuri de gestiuni', short: 'Tipuri gestiuni', icon: Layers },
  { id: 4, title: 'Responsabili și conturi', short: 'Responsabili', icon: Users },
  { id: 5, title: 'Gestiuni și arondare', short: 'Gestiuni', icon: WarehouseIcon },
  { id: 6, title: 'Coduri bare și finalizare', short: 'Finalizare', icon: CheckCircle2 },
];

function roleLabel(role: UserRole | string): string {
  switch (role) {
    case 'administrator':
      return 'Administrator';
    case 'gestionar':
      return 'Gestionar';
    case 'verificator':
      return 'Verificator';
    case 'administrator_cladire':
    case 'utilizator':
    default:
      return 'Administrator clădire';
  }
}

export const SetupWizardPage: React.FC<SetupWizardPageProps> = ({
  isInitialInstall,
  onClose,
  onCompleted,
}) => {
  const { isDark, toggleTheme } = useTheme();
  const { logout } = useAuth();
  const [step, setStep] = useState(1);
  const [attemptedSteps, setAttemptedSteps] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasAdmin, setHasAdmin] = useState(true);
  const [mustChangeAdminPass, setMustChangeAdminPass] = useState(isInitialInstall);
  const [completedSummary, setCompletedSummary] = useState<{
    token?: string | null;
    user?: User | null;
    accounts: CreatedAccountSummary[];
  } | null>(null);
  const [copiedUser, setCopiedUser] = useState<string | null>(null);

  // Step 1: Mandatory Admin Security + Institution & Address
  const [adminFullName, setAdminFullName] = useState('Administrator sistem');
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminEmail, setAdminEmail] = useState('admin@institutie.local');
  const [adminDept, setAdminDept] = useState('Administrare sistem');
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');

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

  // Step 4: Responsibles (Gestionar, Verificator, Administrator clădire)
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
        setMustChangeAdminPass(Boolean(cfg.admin_must_change_password) || !cfg.has_admin);

        if (cfg.current_admin) {
          setAdminFullName(cfg.current_admin.full_name || 'Administrator sistem');
          setAdminUsername(cfg.current_admin.username || 'admin');
          setAdminEmail(cfg.current_admin.email || 'admin@institutie.local');
          setAdminDept(cfg.current_admin.department || 'Administrare sistem');
        }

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
              name: 'Pavilion A · Administrativ',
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
              name: 'Magazie centrală și materiale',
              color_theme: 'mint',
              description: 'Stocuri curente și recepție centralizată',
            },
            {
              code: 'IT_ECHIP',
              name: 'Echipamente IT și mijloace fixe',
              color_theme: 'sky',
              description: 'Stații de lucru, imprimante, rețelistică',
            },
            {
              code: 'CONSUMABILE',
              name: 'Birotică și consumabile',
              color_theme: 'lavender',
              description: 'Papetărie, dosare și materiale de birou',
            },
            {
              code: 'TEHNIC_PSI',
              name: 'Întreținere, tehnic și PSI',
              color_theme: 'peach',
              description: 'Piese tehnice, materiale întreținere și PSI',
            },
          ]);
        }

        setResponsibles(
          cfg.responsibles
            .filter((r) => !(r.role === 'administrator' && r.username === cfg.current_admin?.username))
            .map((r) => ({
              id: r.id,
              username: r.username,
              full_name: r.full_name,
              email: r.email,
              department: r.department || '',
              role: r.role === 'utilizator' ? 'administrator_cladire' : r.role,
              building_code: r.building_code || '',
              warehouse_type_code: r.warehouse_type_code || '',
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

  const adminPassPolicy = checkStrongPassword(adminNewPassword);
  const showErr = (stepNum: number) => Boolean(attemptedSteps[stepNum]);

  const availableManagers = Array.from(
    new Set(
      [
        adminFullName.trim(),
        ...responsibles.map((r) => r.full_name.trim()).filter(Boolean),
      ].filter(Boolean)
    )
  );

  const availableVerifiers = responsibles.filter(
    (r) => r.role === 'verificator' && r.username.trim()
  );

  const validateStep = (s: number): string | null => {
    if (s === 1) {
      if (mustChangeAdminPass) {
        if (!adminFullName.trim() || adminFullName.trim().length < 2) {
          return 'Introduceți numele complet al administratorului principal.';
        }
        if (!adminEmail.trim() || !adminEmail.includes('@')) {
          return 'Introduceți o adresă de email validă pentru administrator.';
        }
        if (!adminPassPolicy.valid) {
          return 'Parola nouă a administratorului trebuie să aibă minim 12 caractere și să conțină litere mari, litere mici, cifre și caractere speciale.';
        }
        if (adminNewPassword !== adminConfirmPassword) {
          return 'Parola nouă și confirmarea parolei Administratorului nu coincid.';
        }
      }
      if (instName.trim().length < 2) return 'Introduceți denumirea oficială a instituției.';
      if (instAddress.trim().length < 2) return 'Introduceți adresa sediului principal al instituției.';
    }
    if (s === 2) {
      for (const b of buildings) {
        if (!b.code.trim() || b.name.trim().length < 2) {
          return 'Completați codul și denumirea pentru fiecare pavilion (câmpurile marcate cu roșu).';
        }
      }
    }
    if (s === 3) {
      for (const wt of warehouseTypes) {
        if (!wt.code.trim() || wt.name.trim().length < 2) {
          return 'Completați codul și denumirea pentru fiecare tip de gestiune.';
        }
      }
    }
    if (s === 4) {
      for (const r of responsibles) {
        if (!r.full_name.trim() || r.username.trim().length < 3 || !r.email.includes('@')) {
          return 'Completați numele complet, username-ul (min. 3 caractere) și emailul valid pentru toți responsabilii.';
        }
        if (r.role === 'gestionar' && warehouseTypes.length > 0 && !r.warehouse_type_code.trim()) {
          return `Selectați tipul de gestiune din pasul 3 pentru gestionarul "${r.full_name || 'nou'}".`;
        }
        if (r.role === 'administrator_cladire' && buildings.length > 0 && !r.building_code.trim()) {
          return `Selectați pavilionul / clădirea din pasul 2 pentru administratorul de clădire "${r.full_name || 'nou'}".`;
        }
      }
    }
    if (s === 5) {
      for (const w of warehouses) {
        if (!w.code.trim() || w.name.trim().length < 2) {
          return 'Completați codul și denumirea pentru fiecare gestiune.';
        }
      }
    }
    return null;
  };

  const goNext = () => {
    setAttemptedSteps((prev) => ({ ...prev, [step]: true }));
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
        setAttemptedSteps((prev) => ({ ...prev, [s]: true }));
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
          building_code: r.role === 'administrator_cladire' ? r.building_code : '',
          warehouse_type_code: r.role === 'gestionar' ? r.warehouse_type_code : '',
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
          department: adminDept.trim() || 'Administrare sistem',
          password: adminNewPassword,
        };
      } else if (mustChangeAdminPass || adminNewPassword) {
        payload.admin_password_change = {
          new_password: adminNewPassword,
          full_name: adminFullName.trim(),
          email: adminEmail.trim(),
          department: adminDept.trim(),
        };
      }

      const res = await apiFetch<{
        ok: boolean;
        message: string;
        token?: string | null;
        user?: User | null;
        created_accounts?: CreatedAccountSummary[];
      }>('/api/setup/complete', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res.token) {
        setStoredToken(res.token);
      }

      if (res.created_accounts && res.created_accounts.length > 0) {
        setCompletedSummary({
          token: res.token,
          user: res.user,
          accounts: res.created_accounts,
        });
      } else {
        await onCompleted({ token: res.token, user: res.user });
      }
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
        name: 'Pavilion A · administrativ și birouri',
        address: instAddress || 'Sediu principal',
        floors: 'S+P+2',
        manager_name: '',
        notes: 'Secretariat, birotică, magazie centrală',
      },
      {
        code: 'CORP-B',
        name: 'Pavilion B · IT și laboratoare',
        address: instAddress || 'Sediu principal',
        floors: 'P+2',
        manager_name: '',
        notes: 'Infrastructură IT, laboratoare și servicii tehnice',
      },
      {
        code: 'ANEXA-T',
        name: 'Anexa tehnică și depozite',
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

  const addResponsible = (role: 'gestionar' | 'verificator' | 'administrator_cladire') => {
    setResponsibles((prev) => [
      ...prev,
      {
        username: '',
        full_name: '',
        email: '',
        department:
          role === 'verificator'
            ? 'Comisia de inventariere'
            : role === 'gestionar'
              ? 'Serviciul Gestiune'
              : 'Administrare Pavilion',
        role,
        building_code: role === 'administrator_cladire' ? buildings[0]?.code || '' : '',
        warehouse_type_code: role === 'gestionar' ? warehouseTypes[0]?.code || '' : '',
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

  // Final Confirmation Screen after creating responsibles with automatic passwords & email dispatch
  if (completedSummary) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-night-bg flex items-center justify-center p-4">
        <div className="card max-w-2xl w-full p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <span className="p-3 rounded-2xl bg-emerald-100/90 dark:bg-emerald-500/15 text-emerald-700 dark:text-indigo-300 shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Inițializarea platformei a fost finalizată!
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pentru conturile noi de responsabili s-au generat automat parole puternice (14 caractere) și s-au emis notificările pe email.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {completedSummary.accounts.map((acc) => (
              <div
                key={acc.username}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/80 dark:border-night-border flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold flex items-center gap-2">
                    <span>{acc.full_name}</span>
                    <span className="badge-sky text-[10px]">{roleLabel(acc.role)}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-mono">{acc.username}</span> · {acc.email}
                  </div>
                  <div className="text-[11px] text-emerald-700 dark:text-indigo-300 flex items-center gap-1">
                    <Mail className="w-3 h-3" /> {acc.email_note}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-night-card border border-slate-200 dark:border-night-border font-mono text-[11px]">
                    {acc.generated_password}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          `Utilizator: ${acc.username} | Parolă: ${acc.generated_password}`
                        );
                        setCopiedUser(acc.username);
                        setTimeout(() => setCopiedUser(null), 1800);
                      } catch {
                        // ignore
                      }
                    }}
                    className="btn-soft py-1.5 px-2.5 text-[11px]"
                    title="Copiază datele de acces"
                  >
                    {copiedUser === acc.username ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => onCompleted({ token: completedSummary.token, user: completedSummary.user })}
              className="btn-primary px-6"
            >
              Intră în platforma StocGest <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-night-bg text-slate-800 dark:text-[#f1f2f6] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-night-surface/90 backdrop-blur-md border-b border-slate-200/80 dark:border-night-border px-4 sm:px-8 py-3.5">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-100 dark:bg-indigo-500/15 text-sky-700 dark:text-indigo-300 flex items-center justify-center border border-sky-200/70 dark:border-indigo-400/25">
              <Wand2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-semibold text-sm sm:text-base text-slate-900 dark:text-white">
                  StocGest · Asistent instalare și configurare platformă
                </h1>
                <span className={isInitialInstall ? 'badge-mint text-[10px]' : 'badge-lavender text-[10px]'}>
                  {isInitialInstall ? 'Inițializare platformă' : 'Configurare structură'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-400">
                Pasul {step} din {STEPS.length} · {STEPS[step - 1].title}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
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
            {onClose ? (
              <button onClick={onClose} className="btn-soft text-xs py-2 px-3">
                <X className="w-3.5 h-3.5" /> Înapoi la platformă
              </button>
            ) : (
              <button
                onClick={logout}
                className="btn-soft text-xs py-2 px-3 text-rose-600 dark:text-rose-300"
                title="Deconectare"
              >
                <LogOut className="w-3.5 h-3.5" /> Ieșire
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
                      ? 'bg-sky-100/90 dark:bg-indigo-500/15 text-sky-900 dark:text-indigo-200 font-semibold ring-1 ring-sky-300 dark:ring-indigo-400/40'
                      : isDone
                        ? 'bg-emerald-50/80 dark:bg-emerald-500/15 text-emerald-800 dark:text-indigo-200 hover:bg-emerald-100/80'
                        : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100/60 dark:hover:bg-night-surface'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                      isCurrent
                        ? 'bg-sky-600 dark:bg-indigo-500 text-white dark:text-white'
                        : isDone
                          ? 'bg-emerald-500 dark:bg-emerald-500 text-white dark:text-white'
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
          <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-400/25 px-4 py-3 text-xs text-rose-700 dark:text-rose-200 font-medium">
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
            {/* STEP 1: MANDATORY ADMIN PASSWORD CHANGE + INSTITUTION         */}
            {/* ============================================================= */}
            {step === 1 && (
              <div className="space-y-6">
                {mustChangeAdminPass && (
                  <div className="p-5 rounded-2xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/25 space-y-4">
                    <div className="flex items-start gap-3">
                      <span className="p-2 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                        <ShieldAlert className="w-5 h-5" />
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                          Schimbare obligatorie parolă administrator (cont inițial <span className="font-mono">{adminUsername}</span>)
                        </h3>
                        <p className="text-xs text-amber-800/90 dark:text-amber-200/80 mt-0.5">
                          Pentru a securiza platforma la prima inițializare, parola implicită <span className="font-mono font-semibold">admin</span> trebuie înlocuită cu o parolă puternică (minim 12 caractere cu majuscule, minuscule, cifre și caractere speciale).
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium mb-1">Nume administrator *</label>
                        <input
                          type="text"
                          value={adminFullName}
                          onChange={(e) => setAdminFullName(e.target.value)}
                          className={`input-field text-xs ${
                            showErr(1) && adminFullName.trim().length < 2 ? 'input-field-error' : ''
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Email administrator *</label>
                        <input
                          type="email"
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          className={`input-field text-xs ${
                            showErr(1) && (!adminEmail.trim() || !adminEmail.includes('@'))
                              ? 'input-field-error'
                              : ''
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Departament</label>
                        <input
                          type="text"
                          value={adminDept}
                          onChange={(e) => setAdminDept(e.target.value)}
                          className="input-field text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                      <PasswordStrengthInput
                        label="Parolă nouă administrator"
                        required
                        value={adminNewPassword}
                        onChange={setAdminNewPassword}
                        onGenerated={(pwd) => setAdminConfirmPassword(pwd)}
                        error={showErr(1) && !adminPassPolicy.valid}
                      />
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium">Confirmă parola nouă *</label>
                        <input
                          type="password"
                          value={adminConfirmPassword}
                          onChange={(e) => setAdminConfirmPassword(e.target.value)}
                          placeholder="Repetați noua parolă"
                          className={`input-field font-mono text-xs ${
                            showErr(1) &&
                            (!adminConfirmPassword || adminConfirmPassword !== adminNewPassword)
                              ? 'input-field-error'
                              : ''
                          }`}
                        />
                        {showErr(1) && adminConfirmPassword && adminConfirmPassword !== adminNewPassword && (
                          <p className="text-[11px] text-rose-600 dark:text-rose-300">
                            Parolele nu coincid.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-5">
                  <div className="flex items-start gap-3">
                    <span className="p-2.5 rounded-xl bg-sky-100 dark:bg-indigo-500/15 text-sky-700 dark:text-indigo-300">
                      <Building2 className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">Date instituție și adresă sediu</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Aceste informații apar în antetul platformei, pe etichete și pe procesele-verbale de inventariere.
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
                        placeholder="ex. U.M. 01482 / Primăria Municipiului / Spitalul Clinic..."
                        className={`input-field ${
                          showErr(1) && instName.trim().length < 2 ? 'input-field-error' : ''
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">Acronim / nume scurt</label>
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
                        className={`input-field ${
                          showErr(1) && instAddress.trim().length < 2 ? 'input-field-error' : ''
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">Localitate / județ</label>
                      <input
                        type="text"
                        value={instCity}
                        onChange={(e) => setInstCity(e.target.value)}
                        placeholder="ex. București / Iași"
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
                      Conducător instituție / comandant / director (pentru antet procese-verbale)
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
              </div>
            )}

            {/* ============================================================= */}
            {/* STEP 2: BUILDINGS / PAVILIOANE                                */}
            {/* ============================================================= */}
            {step === 2 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="p-2.5 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300">
                      <MapPin className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">Pavilioane / corpuri de clădire</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Definește corpurile, pavilioanele sau punctele de lucru. Administratorii de clădire de la pasul 4 vor alege din această listă.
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
                  <div className="p-8 rounded-2xl border border-solid border-slate-200 dark:border-night-border bg-slate-50/70 dark:bg-night-surface/70 text-center text-xs text-slate-400">
                    Nu ai adăugat încă niciun pavilion. Apasă „Adaugă pavilion” sau „Șablon 3 pavilioane”.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {buildings.map((b, idx) => (
                      <div
                        key={b.id ?? `new-b-${idx}`}
                        className="p-4 rounded-2xl bg-slate-50/80 dark:bg-night-surface/80 border border-slate-200/70 dark:border-night-border space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Cod *</label>
                            <input
                              type="text"
                              value={b.code}
                              onChange={(e) =>
                                setBuildings((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, code: e.target.value } : x))
                                )
                              }
                              placeholder="CORP-A"
                              className={`input-field font-mono text-xs ${
                                showErr(2) && !b.code.trim() ? 'input-field-error' : ''
                              }`}
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Denumire pavilion *</label>
                            <input
                              type="text"
                              value={b.name}
                              onChange={(e) =>
                                setBuildings((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                                )
                              }
                              placeholder="Pavilion A · Administrativ"
                              className={`input-field text-xs ${
                                showErr(2) && b.name.trim().length < 2 ? 'input-field-error' : ''
                              }`}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Etaje / zone</label>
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
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Responsabil clădire</label>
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
                              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/20"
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
                    <span className="p-2.5 rounded-xl bg-violet-100 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300">
                      <Layers className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">Tipuri de gestiuni</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Clasifică gestiunile instituției cu etichete pastel. Gestionarii adăugați la pasul 4 vor selecta tipul de gestiune din această listă.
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
                        className="p-4 rounded-2xl bg-slate-50/80 dark:bg-night-surface/80 border border-slate-200/70 dark:border-night-border"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Cod *</label>
                            <input
                              type="text"
                              value={wt.code}
                              onChange={(e) =>
                                setWarehouseTypes((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, code: e.target.value } : x))
                                )
                              }
                              className={`input-field font-mono text-xs ${
                                showErr(3) && !wt.code.trim() ? 'input-field-error' : ''
                              }`}
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Denumire tip *</label>
                            <input
                              type="text"
                              value={wt.name}
                              onChange={(e) =>
                                setWarehouseTypes((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                                )
                              }
                              placeholder="ex. Obiecte de inventar"
                              className={`input-field text-xs ${
                                showErr(3) && wt.name.trim().length < 2 ? 'input-field-error' : ''
                              }`}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Culoare pastel</label>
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
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Descriere scurtă</label>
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
                              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/20"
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
            {/* STEP 4: RESPONSIBLES (AUTO PASSWORD + EMAIL, DISTINCT ROLES)  */}
            {/* ============================================================= */}
            {step === 4 && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="p-2.5 rounded-xl bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-indigo-300">
                      <Users className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">
                        Responsabili: gestionari, verificatori și administratori clădire
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Adaugă responsabilii platformei. Gestionarii aleg tipul de gestiune din pasul 3, iar administratorii de clădire aleg pavilionul din pasul 2.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Automatic password + email info banner */}
                <div className="rounded-xl p-3.5 bg-sky-50/80 dark:bg-sky-500/10 border border-sky-200/80 dark:border-sky-500/30 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2.5">
                  <Mail className="w-4 h-4 shrink-0 mt-0.5 text-sky-600 dark:text-indigo-300" />
                  <span>
                    <strong>Generare automată parole:</strong> Nu se introduce parolă manual pentru conturile noi. La finalizare, sistemul generează automat câte o parolă puternică (14 caractere) pentru fiecare responsabil și o transmite pe adresa de email introdusă.
                  </span>
                </div>

                {/* 3 Distinct Role Action Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => addResponsible('gestionar')}
                    className="btn-pastel-sky py-3 px-4 justify-start text-left"
                  >
                    <span className="p-1.5 rounded-lg bg-white/70 dark:bg-night-card/80">
                      <WarehouseIcon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold flex items-center gap-1">
                        <Plus className="w-3.5 h-3.5" /> Gestionar nou
                      </div>
                      <div className="text-[10px] opacity-80 truncate">
                        Alege din tipurile de gestiuni (pasul 3)
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => addResponsible('verificator')}
                    className="btn-pastel-mint py-3 px-4 justify-start text-left"
                  >
                    <span className="p-1.5 rounded-lg bg-white/70 dark:bg-night-card/80">
                      <ClipboardCheck className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold flex items-center gap-1">
                        <Plus className="w-3.5 h-3.5" /> Verificator nou
                      </div>
                      <div className="text-[10px] opacity-80 truncate">
                        Comisie inventariere gestiuni & persoane
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => addResponsible('administrator_cladire')}
                    className="btn-pastel-peach py-3 px-4 justify-start text-left"
                  >
                    <span className="p-1.5 rounded-lg bg-white/70 dark:bg-night-card/80">
                      <Building2 className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold flex items-center gap-1">
                        <Plus className="w-3.5 h-3.5" /> Administrator clădire nou
                      </div>
                      <div className="text-[10px] opacity-80 truncate">
                        Alege din pavilioanele create (pasul 2)
                      </div>
                    </div>
                  </button>
                </div>

                {/* Responsibles list */}
                {responsibles.length === 0 ? (
                  <div className="p-6 rounded-2xl border border-solid border-slate-200 dark:border-night-border bg-slate-50/70 dark:bg-night-surface/70 text-center text-xs text-slate-400">
                    Nu ai adăugat încă responsabili suplimentari. Alege unul dintre cele 3 roluri de mai sus pentru a adăuga rapid conturi.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {responsibles.map((r, idx) => {
                      const roleBadgeClass =
                        r.role === 'gestionar'
                          ? 'badge-sky'
                          : r.role === 'verificator'
                            ? 'badge-mint'
                            : r.role === 'administrator_cladire'
                              ? 'badge-peach'
                              : 'badge-lavender';

                      return (
                        <div
                          key={r.id ?? `new-r-${idx}`}
                          className="p-4 rounded-2xl bg-slate-50/80 dark:bg-night-surface/80 border border-slate-200/70 dark:border-night-border space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={roleBadgeClass}>{roleLabel(r.role)}</span>
                            <div className="flex items-center gap-2">
                              {!r.id && (
                                <span className="text-[11px] text-slate-400 dark:text-slate-400 flex items-center gap-1">
                                  <Mail className="w-3 h-3" /> Parolă auto-generată pe email
                                </span>
                              )}
                              {r.id ? (
                                <span className="badge-mint text-[10px]">Cont activ</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setResponsibles((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/20"
                                  title="Elimină responsabil"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                            <div className="sm:col-span-3">
                              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                Nume complet *
                              </label>
                              <input
                                type="text"
                                value={r.full_name}
                                onChange={(e) =>
                                  setResponsibles((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, full_name: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="ex. Ion Popescu"
                                className={`input-field text-xs ${
                                  showErr(4) && !r.full_name.trim() ? 'input-field-error' : ''
                                }`}
                              />
                            </div>

                            <div className="sm:col-span-2">
                              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                Username *
                              </label>
                              <input
                                type="text"
                                value={r.username}
                                disabled={Boolean(r.id)}
                                onChange={(e) =>
                                  setResponsibles((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, username: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="ion.popescu"
                                className={`input-field font-mono text-xs disabled:opacity-60 ${
                                  showErr(4) && r.username.trim().length < 3
                                    ? 'input-field-error'
                                    : ''
                                }`}
                              />
                            </div>

                            <div className="sm:col-span-3">
                              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                Email (pentru trimitere parolă) *
                              </label>
                              <input
                                type="email"
                                value={r.email}
                                disabled={Boolean(r.id)}
                                onChange={(e) =>
                                  setResponsibles((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, email: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="ion.popescu@institutie.ro"
                                className={`input-field text-xs disabled:opacity-60 ${
                                  showErr(4) && (!r.email.trim() || !r.email.includes('@'))
                                    ? 'input-field-error'
                                    : ''
                                }`}
                              />
                            </div>

                            {/* Contextual assignment dropdown based on role */}
                            <div className="sm:col-span-4">
                              {r.role === 'gestionar' ? (
                                <>
                                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                    Tip gestiune (din pasul 3) *
                                  </label>
                                  <select
                                    value={r.warehouse_type_code}
                                    onChange={(e) =>
                                      setResponsibles((prev) =>
                                        prev.map((x, i) =>
                                          i === idx
                                            ? { ...x, warehouse_type_code: e.target.value }
                                            : x
                                        )
                                      )
                                    }
                                    className={`input-field text-xs ${
                                      showErr(4) &&
                                      warehouseTypes.length > 0 &&
                                      !r.warehouse_type_code.trim()
                                        ? 'input-field-error'
                                        : ''
                                    }`}
                                  >
                                    <option value="">Selectează tipul de gestiune...</option>
                                    {warehouseTypes.map((wt) => (
                                      <option key={wt.code} value={wt.code}>
                                        {wt.code} · {wt.name}
                                      </option>
                                    ))}
                                  </select>
                                </>
                              ) : r.role === 'administrator_cladire' ? (
                                <>
                                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                    Pavilion / clădire (din pasul 2) *
                                  </label>
                                  <select
                                    value={r.building_code}
                                    onChange={(e) =>
                                      setResponsibles((prev) =>
                                        prev.map((x, i) =>
                                          i === idx ? { ...x, building_code: e.target.value } : x
                                        )
                                      )
                                    }
                                    className={`input-field text-xs ${
                                      showErr(4) && buildings.length > 0 && !r.building_code.trim()
                                        ? 'input-field-error'
                                        : ''
                                    }`}
                                  >
                                    <option value="">Selectează pavilionul / clădirea...</option>
                                    {buildings.map((b) => (
                                      <option key={b.code} value={b.code}>
                                        {b.code} · {b.name}
                                      </option>
                                    ))}
                                  </select>
                                </>
                              ) : (
                                <>
                                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                    Comisie / compartiment
                                  </label>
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
                                    placeholder="Comisia de inventariere"
                                    className="input-field text-xs"
                                  />
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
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
                    <span className="p-2.5 rounded-xl bg-sky-100 dark:bg-indigo-500/15 text-sky-700 dark:text-indigo-300">
                      <WarehouseIcon className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">Gestiuni inițiale, pavilioane și responsabili</h2>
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
                  <div className="p-8 rounded-2xl border border-solid border-slate-200 dark:border-night-border bg-slate-50/70 dark:bg-night-surface/70 text-center text-xs text-slate-400">
                    Nu ai definit încă gestiuni. Apasă „Adaugă gestiune” pentru a crea prima gestiune a instituției.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {warehouses.map((w, idx) => (
                      <div
                        key={w.id ?? `new-wh-${idx}`}
                        className="p-4 rounded-2xl bg-slate-50/80 dark:bg-night-surface/80 border border-slate-200/70 dark:border-night-border space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Cod *</label>
                            <input
                              type="text"
                              value={w.code}
                              onChange={(e) =>
                                setWarehouses((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, code: e.target.value } : x))
                                )
                              }
                              className={`input-field font-mono text-xs ${
                                showErr(5) && !w.code.trim() ? 'input-field-error' : ''
                              }`}
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Denumire gestiune *</label>
                            <input
                              type="text"
                              value={w.name}
                              onChange={(e) =>
                                setWarehouses((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                                )
                              }
                              placeholder="ex. Magazie Centrală"
                              className={`input-field text-xs ${
                                showErr(5) && w.name.trim().length < 2 ? 'input-field-error' : ''
                              }`}
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Pavilion</label>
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
                              <option value="">Fără pavilion</option>
                              {buildings.map((b) => (
                                <option key={b.code} value={b.code}>
                                  {b.code} · {b.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Tip gestiune</label>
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
                              <option value="">General</option>
                              {warehouseTypes.map((wt) => (
                                <option key={wt.code} value={wt.code}>
                                  {wt.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => setWarehouses((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/20"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                              Cameră / etaj / rampă
                            </label>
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
                              placeholder="ex. Subsol, Camera S04"
                              className="input-field text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                              Responsabil / gestionar
                            </label>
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
                              placeholder="Selectează sau scrie nume"
                              className="input-field text-xs"
                            />
                            <datalist id={`managers-list-${idx}`}>
                              {availableManagers.map((m) => (
                                <option key={m} value={m} />
                              ))}
                            </datalist>
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                              Descriere scurtă
                            </label>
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
                              placeholder="Scopul gestiunii..."
                              className="input-field text-xs"
                            />
                          </div>
                        </div>

                        {availableVerifiers.length > 0 && (
                          <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="text-slate-500 dark:text-slate-400 font-medium">
                              Verificatori arondați:
                            </span>
                            {availableVerifiers.map((v) => {
                              const checked = w.verifier_usernames.includes(v.username);
                              return (
                                <button
                                  key={v.username}
                                  type="button"
                                  onClick={() => toggleWarehouseVerifier(idx, v.username)}
                                  className={`px-2.5 py-1 rounded-full border transition text-[11px] ${
                                    checked
                                      ? 'bg-emerald-100 dark:bg-emerald-500/15 border-emerald-300 dark:border-indigo-400/40 text-emerald-800 dark:text-indigo-200 font-medium'
                                      : 'bg-white dark:bg-night-card border-slate-200 dark:border-night-border text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {checked ? '✓ ' : '+ '}
                                  {v.full_name || v.username}
                                </button>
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
            {/* STEP 6: BARCODE POLICIES & FINAL SUMMARY                      */}
            {/* ============================================================= */}
            {step === 6 && (
              <div className="space-y-6">
                <div className="flex items-start gap-3">
                  <span className="p-2.5 rounded-xl bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-indigo-300">
                    <ScanBarcode className="w-5 h-5" />
                  </span>
                  <div>
                    <h2 className="text-lg font-semibold">Politici coduri de bare și sumar final</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Stabilește formatul incremental al codurilor de bare, politicile de operare și verifică rezumatul configurării înainte de salvare.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Format implicit cod bare</label>
                    <select
                      value={barcodeFormat}
                      onChange={(e) => setBarcodeFormat(e.target.value as BarcodeFormat)}
                      className="input-field text-xs"
                    >
                      <option value="CODE128">CODE 128</option>
                      <option value="EAN13">EAN-13 (Intern 200-299)</option>
                      <option value="CODE39">CODE 39</option>
                      <option value="QR">QR Code</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Prefix alfanumeric</label>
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
                    <label className="block text-xs font-medium mb-1">Nr. secvențial start</label>
                    <input
                      type="number"
                      min={1}
                      value={nextSeq}
                      onChange={(e) => setNextSeq(e.target.value)}
                      className="input-field font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-night-surface border border-slate-200/80 dark:border-night-border flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Previzualizare următor cod incremental generat:
                  </span>
                  <span className="font-mono font-semibold text-sky-700 dark:text-indigo-300 bg-white dark:bg-night-card px-3 py-1 rounded-lg border border-slate-200 dark:border-night-border">
                    {previewBarcode}
                  </span>
                </div>

                <div className="space-y-2.5 text-xs">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowSelfReg}
                      onChange={(e) => setAllowSelfReg(e.target.checked)}
                      className="rounded"
                    />
                    <span>Permite înregistrarea de conturi noi (necesită aprobarea unui Administrator)</span>
                  </label>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowNegStock}
                      onChange={(e) => setAllowNegStock(e.target.checked)}
                      className="rounded"
                    />
                    <span>Permite stoc negativ la operațiunile de ieșire din gestiune</span>
                  </label>
                </div>

                {/* Final Configuration Summary */}
                <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-night-surface border border-slate-200/80 dark:border-night-border space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-indigo-300" />
                    Rezumat configurare platformă
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                    <div className="p-3 rounded-xl bg-white dark:bg-night-card border border-slate-200/70 dark:border-night-border">
                      <div className="text-lg font-semibold font-mono">{buildings.length}</div>
                      <div className="text-[11px] text-slate-400">Pavilioane</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-night-card border border-slate-200/70 dark:border-night-border">
                      <div className="text-lg font-semibold font-mono">{warehouseTypes.length}</div>
                      <div className="text-[11px] text-slate-400">Tipuri gestiuni</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-night-card border border-slate-200/70 dark:border-night-border">
                      <div className="text-lg font-semibold font-mono">{responsibles.length}</div>
                      <div className="text-[11px] text-slate-400">Responsabili</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-night-card border border-slate-200/70 dark:border-night-border">
                      <div className="text-lg font-semibold font-mono">{warehouses.length}</div>
                      <div className="text-[11px] text-slate-400">Gestiuni</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-night-card border border-slate-200/70 dark:border-night-border">
                      <div className="text-lg font-semibold font-mono">{barcodeFormat}</div>
                      <div className="text-[11px] text-slate-400">Coduri bare</div>
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    <strong className="text-slate-800 dark:text-white">{instName}</strong>
                    {instAddress ? ` · ${instAddress}` : ''}
                    {instCity ? `, ${instCity}` : ''}
                  </div>
                </div>
              </div>
            )}

            {/* Navigation Footer */}
            <div className="pt-4 border-t border-slate-200/80 dark:border-night-border flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={goPrev}
                disabled={step === 1 || saving}
                className="btn-soft text-xs"
              >
                <ChevronLeft className="w-4 h-4" /> Pasul anterior
              </button>

              {step < STEPS.length ? (
                <button type="button" onClick={goNext} className="btn-primary text-xs px-5">
                  Continuă <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleFinish}
                  className="btn-primary text-xs px-6"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {saving ? 'Se salvează configurarea...' : 'Finalizează configurarea platformei'}
                </button>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
