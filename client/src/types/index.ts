export type UserRole =
  | 'administrator'
  | 'gestionar'
  | 'verificator'
  | 'contabil'
  | 'comandant'
  | 'administrator_cladire'
  | 'utilizator';
export type UserStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type BarcodeFormat = 'CODE128' | 'EAN13' | 'CODE39' | 'QR';
export type PastelColor = 'mint' | 'sky' | 'lavender' | 'peach' | 'rose' | 'slate';

export interface Building {
  id: number;
  code: string;
  name: string;
  address: string;
  floors: string;
  manager_name: string;
  notes: string;
  is_active: number | boolean;
  warehouse_count?: number;
}

export interface WarehouseType {
  id: number;
  code: string;
  name: string;
  color_theme: PastelColor;
  description: string;
  is_active: number | boolean;
  sort_order: number;
  warehouse_count?: number;
}

export interface User {
  id: number;
  username: string;
  email: string;
  full_name: string;
  department: string;
  role: UserRole;
  requested_role?: UserRole;
  status: UserStatus;
  must_change_password?: boolean;
  building_id?: number | null;
  building_code?: string | null;
  building_name?: string | null;
  warehouse_type_id?: number | null;
  warehouse_type_code?: string | null;
  warehouse_type_name?: string | null;
  rejection_reason?: string;
  approved_by_name?: string | null;
  approved_at?: string | null;
  last_login_at?: string | null;
  created_at?: string;
}

export interface Warehouse {
  id: number;
  code: string;
  name: string;
  location: string;
  building_id?: number | null;
  building_code?: string | null;
  building_name?: string | null;
  warehouse_type_id?: number | null;
  warehouse_type_code?: string | null;
  warehouse_type_name?: string | null;
  warehouse_type_color?: PastelColor | null;
  room_location?: string;
  manager_name: string;
  manager_user_id?: number | null;
  regime?: 'serviciu' | 'stoc';
  inventory_frequency?: 'lunar' | 'trimestrial' | 'semestrial' | 'anual' | 'bienal';
  inventory_frozen?: number | boolean;
  last_inventory_date?: string;
  description: string;
  is_active: number | boolean;
  product_count?: number;
  total_quantity?: number;
  total_value?: number;
  low_stock_count?: number;
}

export interface GlobalOption {
  id: number;
  code: string;
  name: string;
  field_type: 'text' | 'number' | 'select' | 'boolean' | 'date';
  options: string[];
  unit: string;
  default_value: string;
  is_required: boolean;
  show_in_table: boolean;
  is_active: boolean;
  sort_order: number;
}

export interface ProductGlobalOptionValue {
  option_id: number;
  code: string;
  name: string;
  field_type: string;
  unit: string;
  show_in_table: number;
  value: string;
}

export interface ProductCustomOption {
  id?: number;
  option_key: string;
  option_value: string;
  option_unit: string;
}

export interface ProductStockLevel {
  id: number;
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  warehouse_location: string;
  quantity: number;
  min_quantity: number;
  shelf_location: string;
  updated_at: string;
}

export interface Product {
  id: number;
  barcode: string;
  barcode_format: BarcodeFormat;
  sku: string | null;
  name: string;
  description: string;
  unit: string;
  unit_price: number;
  currency: string;
  is_active: boolean;
  nato_class?: 'CLASA_I' | 'CLASA_II' | 'CLASA_III' | 'CLASA_III_A' | 'CLASA_IV' | 'CLASA_V';
  accounting_category?: 'mijloc_fix' | 'obiect_inventar' | 'consumabil' | 'stoc_rezerva';
  regime?: 'serviciu' | 'stoc';
  quality_status?: 'nou' | 'in_folosinta' | 'necesita_reparatii' | 'propus_declasare' | 'casat' | 'custodie';
  is_serialized?: boolean;
  serial_count?: number;
  norm_lifespan_months?: number;
  required_qty?: number;
  expiry_date?: string;
  metrology_due_date?: string;
  classification_code?: string;
  depreciation_years?: number;
  commissioning_date?: string;
  total_quantity: number;
  total_value: number;
  has_low_stock: boolean;
  global_options: ProductGlobalOptionValue[];
  global_option_values: Record<string, string>;
  custom_options: ProductCustomOption[];
  stocks: ProductStockLevel[];
  created_at?: string;
  updated_at?: string;
}

export interface StockMovement {
  id: number;
  movement_type: 'IN' | 'OUT' | 'TRANSFER' | 'ADJUST';
  product_id: number;
  product_name?: string;
  product_barcode?: string;
  product_unit?: string;
  from_warehouse_id?: number | null;
  from_warehouse_code?: string | null;
  from_warehouse_name?: string | null;
  to_warehouse_id?: number | null;
  to_warehouse_code?: string | null;
  to_warehouse_name?: string | null;
  quantity: number;
  previous_quantity?: number | null;
  new_quantity?: number | null;
  unit_price: number;
  document_no: string;
  doc_type?: string;
  during_inventory?: number | boolean;
  storno_of_movement_id?: number | null;
  countersigned_by?: string;
  notes: string;
  user_name?: string | null;
  created_at: string;
}

export interface WarehouseCardBar {
  id: number;
  product_id: number;
  warehouse_id: number;
  inventory_id: number | null;
  ozu_number: string;
  barred_qty: number;
  barred_by_name: string;
  notes: string;
  created_at: string;
}

export interface MarketOffer {
  supplier: string;
  price: number;
  date?: string;
  ref?: string;
}

export interface ScanLog {
  id: number;
  scanned_code: string;
  found: number;
  product_id: number | null;
  product_name?: string | null;
  product_barcode?: string | null;
  source: string;
  user_name?: string | null;
  created_at: string;
}

export interface Person {
  id: number;
  employee_code: string | null;
  full_name: string;
  department: string;
  job_title: string;
  room_location: string;
  phone: string;
  email: string;
  notes: string;
  mission_status?: 'prezent' | 'misiune_externa' | 'detasat' | 'concediu_lung';
  mission_details?: string;
  is_active: number | boolean;
  active_assignments_count?: number;
  active_units?: number;
  active_value?: number;
  active_audit_id?: number | null;
  last_audit_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PersonAssignment {
  id: number;
  person_id: number;
  product_id: number;
  warehouse_id: number;
  quantity: number;
  inventory_number: string;
  condition_status: string;
  document_no: string;
  notes: string;
  status: 'active' | 'returned';
  assigned_at: string;
  assigned_by_name?: string | null;
  returned_at?: string | null;
  returned_by_name?: string | null;
  return_warehouse_id?: number | null;
  return_warehouse_code?: string | null;
  return_warehouse_name?: string | null;
  return_notes?: string;
  product_name: string;
  product_barcode: string;
  barcode_format: BarcodeFormat;
  product_sku?: string | null;
  product_unit: string;
  unit_price: number;
  currency: string;
  warehouse_code: string;
  warehouse_name: string;
}

export interface PersonAuditItem {
  id: number;
  audit_id: number;
  assignment_id: number | null;
  product_id: number | null;
  barcode: string;
  product_name: string;
  unit: string;
  warehouse_name: string;
  inventory_number: string;
  expected_qty: number;
  scanned_qty: number;
  item_type: 'expected' | 'unexpected' | 'unknown';
  check_status: 'pending' | 'partial' | 'matched' | 'over' | 'unexpected' | 'unknown';
  notes: string;
  last_scanned_at: string | null;
}

export interface PersonAuditSummary {
  expected_lines: number;
  expected_units: number;
  verified_units: number;
  matched_lines: number;
  partial_lines: number;
  missing_lines: number;
  over_lines: number;
  unexpected_lines: number;
  unknown_lines: number;
  progress_pct: number;
}

export interface PersonAudit {
  id: number;
  person_id: number;
  person_name?: string;
  person_code?: string | null;
  person_department?: string;
  status: 'in_progress' | 'completed' | 'cancelled';
  started_by_name?: string | null;
  started_at: string;
  completed_at: string | null;
  notes: string;
  items: PersonAuditItem[];
  summary: PersonAuditSummary;
}

export interface PersonAuditHistoryItem {
  id: number;
  status: 'in_progress' | 'completed' | 'cancelled';
  started_at: string;
  completed_at: string | null;
  notes: string;
  started_by_name?: string | null;
  expected_lines: number;
  verified_lines: number;
  extra_lines: number;
}

export interface WarehouseAuditItem {
  id: number;
  audit_id: number;
  product_id: number | null;
  barcode: string;
  product_name: string;
  unit: string;
  shelf_location: string;
  expected_qty: number;
  scanned_qty: number;
  item_type: 'expected' | 'unexpected' | 'unknown';
  check_status: 'pending' | 'partial' | 'matched' | 'over' | 'unexpected' | 'unknown';
  notes: string;
  last_scanned_at: string | null;
}

export interface WarehouseAudit {
  id: number;
  warehouse_id: number;
  warehouse_code: string;
  warehouse_name: string;
  warehouse_location: string;
  warehouse_manager: string;
  status: 'in_progress' | 'completed' | 'cancelled';
  started_by_name?: string | null;
  started_at: string;
  completed_at: string | null;
  notes: string;
  items: WarehouseAuditItem[];
  summary: PersonAuditSummary;
}

export interface VerifierAssignmentUser {
  id: number;
  username: string;
  full_name: string;
  email: string;
  department: string;
  role: UserRole;
  status: UserStatus;
  warehouse_ids: number[];
  person_ids: number[];
}

export interface ProductSerialUnit {
  id: number;
  product_id: number;
  product_name?: string;
  product_barcode?: string;
  nato_class?: string;
  accounting_category?: string;
  unit_price?: number;
  serial_number: string;
  inventory_number: string;
  unit_barcode: string | null;
  warehouse_id: number | null;
  warehouse_code?: string | null;
  warehouse_name?: string | null;
  person_id: number | null;
  person_name?: string | null;
  person_department?: string | null;
  quality_status: 'nou' | 'in_folosinta' | 'necesita_reparatii' | 'propus_declasare' | 'casat' | 'custodie';
  regime: 'serviciu' | 'stoc';
  put_in_use_date: string;
  metrology_due_date: string;
  notes: string;
  created_at?: string;
}

export interface OfficialInventoryMember {
  id: number;
  inventory_id: number;
  user_id: number | null;
  full_name: string;
  rank_title: string;
  member_role: 'presedinte' | 'membru' | 'specialist_tehnic';
}

export interface OfficialInventory {
  id: number;
  ozu_number: string;
  ozu_date: string;
  title: string;
  inventory_type: 'anuala' | 'predare_primire' | 'inopinata' | 'reorganizare';
  warehouse_id: number | null;
  warehouse_code?: string | null;
  warehouse_name?: string | null;
  warehouse_manager?: string | null;
  period_start: string;
  period_end: string;
  status: 'planificata' | 'declaratie_luata' | 'in_desfasurare' | 'finalizata' | 'aprobata';
  freeze_movements: boolean;
  manager_declaration: Record<string, string>;
  manager_declaration_at: string | null;
  pv_number: string;
  findings_summary: string;
  approved_by_name: string;
  approved_at: string | null;
  accounting_deadline: string | null;
  members: OfficialInventoryMember[];
  last_in_doc: { document_no: string; created_at: string } | null;
  last_out_doc: { document_no: string; created_at: string } | null;
}

export interface WarehouseHandover {
  id: number;
  warehouse_id: number;
  warehouse_code?: string;
  warehouse_name?: string;
  ozu_number: string;
  ozu_date: string;
  order_ref: string;
  handover_type: 'predare_primire' | 'suplinire_temporara';
  from_manager_name: string;
  to_manager_name: string;
  delegate_name: string;
  start_date: string;
  deadline_date: string;
  days_left?: number;
  days_elapsed?: number;
  exceeded_60_days?: boolean;
  inventory_id: number | null;
  inventory_ozu?: string | null;
  inventory_status?: string | null;
  seals_applied: boolean;
  discrepancies_notes: string;
  pv_number: string;
  status: 'in_derulare' | 'semnat' | 'aprobat';
  approved_by_name: string;
  approved_at: string | null;
}

export interface ManagerGuarantee {
  id: number;
  user_id: number | null;
  full_name: string;
  role_category: 'anexa_1_gestionar' | 'anexa_2_negestionar';
  function_title: string;
  warehouse_id: number | null;
  warehouse_code?: string | null;
  warehouse_name?: string | null;
  contract_no: string;
  contract_date: string;
  base_salary_net: number;
  guarantee_multiplier: number;
  required_amount: number;
  retained_amount: number;
  bank_name: string;
  status: 'in_constituire' | 'constituita' | 'restituita' | 'executata';
  refund_deadline?: string;
  notes: string;
}

export interface DisposalProposal {
  id: number;
  proposal_no: string;
  proposal_type: 'scoatere_functiune' | 'declasare' | 'casare';
  product_id: number;
  product_name?: string;
  product_barcode?: string;
  product_unit?: string;
  accounting_category?: string;
  serial_unit_id: number | null;
  serial_number?: string | null;
  warehouse_id: number | null;
  warehouse_code?: string | null;
  warehouse_name?: string | null;
  quantity: number;
  unit_price: number;
  reason: string;
  inventory_id: number | null;
  inventory_approved_date: string;
  proposal_deadline: string;
  proposal_days_left?: number | null;
  approval_level: 'comandant_um' | 'ordonator_secundar' | 'ordonator_principal';
  legal_opinion_no: string;
  cfp_visa_no: string;
  status: 'propus' | 'avizat_cfp_juridic' | 'aprobat' | 'casat' | 'respins';
  approved_date: string;
  scrapping_deadline: string;
  scrapping_days_left?: number | null;
  scrapped_at: string;
  recovered_materials: string;
}

export interface DamageCase {
  id: number;
  case_no: string;
  inventory_id: number | null;
  warehouse_id: number | null;
  warehouse_code?: string | null;
  warehouse_name?: string | null;
  product_id: number | null;
  product_name?: string | null;
  product_barcode?: string | null;
  serial_unit_id: number | null;
  serial_number?: string | null;
  discrepancy_type: 'minus' | 'degradare' | 'uzura_prematura' | 'plus';
  quantity: number;
  accounting_value: number;
  replacement_value: number;
  market_offers?: MarketOffer[];
  responsible_name: string;
  manager_explanation: string;
  commission_notes: string;
  payment_commitment_no: string;
  status: 'constatat' | 'cercetare_administrativa' | 'angajament_plata' | 'decizie_imputare' | 'solutionat';
  created_at: string;
}

export interface ComplianceAlertsResponse {
  today: string;
  summary: {
    total_serials: number;
    open_inventories: number;
    active_handovers: number;
    pending_disposals: number;
    open_damages: number;
    active_guarantees: number;
    expiring_count: number;
    metrology_count: number;
    slow_moving_count: number;
    lifespan_count: number;
  };
  calendar: Array<{
    id: number;
    code: string;
    name: string;
    manager_name: string;
    regime: string;
    inventory_frequency: string;
    inventory_frozen: boolean;
    last_inventory_date: string;
    active_products: number;
    period_label: string;
    next_due_date: string;
    ozu_recommended_by: string;
    days_left: number;
    status: 'overdue' | 'ozu_required' | 'upcoming' | 'ok';
  }>;
  expiring_products: Array<{
    id: number;
    barcode: string;
    name: string;
    nato_class: string;
    expiry_date: string;
    total_qty: number;
  }>;
  metrology_alerts: Array<{
    source: string;
    id: number;
    code: string;
    name: string;
    metrology_due_date: string;
  }>;
  slow_moving: Array<{
    id: number;
    barcode: string;
    name: string;
    nato_class: string;
    total_qty: number;
    last_movement_at: string;
  }>;
  lifespan_alerts: Array<{
    assignment_id: number;
    person_name: string;
    product_name: string;
    norm_lifespan_months: number;
    assigned_at: string;
    inventory_number: string;
    norm_end_date: string;
  }>;
  active_handovers: WarehouseHandover[];
  pending_disposals: Array<DisposalProposal & { active_deadline: string; days_left: number | null }>;
}

export type AppPage =
  | 'dashboard'
  | 'scanner'
  | 'products'
  | 'warehouses'
  | 'persons'
  | 'verifications'
  | 'compliance'
  | 'barcodes'
  | 'options'
  | 'movements'
  | 'audit'
  | 'admin';

export interface DepreciationNomenclatureItem {
  id: number;
  code: string;
  group_no: 1 | 2 | 3 | 4;
  name: string;
  min_years: number;
  max_years: number;
  default_years: number;
  source_norm: string;
  notes: string;
  is_custom: number;
}

export interface AmortizationItem {
  item_key: string;
  source_type: 'serial' | 'lot';
  product_id: number;
  serial_id: number | null;
  product_name: string;
  barcode: string;
  serial_number: string;
  inventory_number: string;
  warehouse_id: number | null;
  warehouse_code: string;
  warehouse_name: string;
  person_name: string;
  accounting_category: string;
  quality_status: string;
  classification_code: string;
  nomenclature_name: string;
  group_no: number | null;
  min_years: number;
  max_years: number;
  source_norm: string;
  depreciation_years: number;
  total_months: number;
  commissioning_date: string;
  depreciation_end_date: string;
  months_elapsed: number;
  months_remaining: number;
  months_overdue: number;
  depreciation_percent: number;
  quantity: number;
  unit: string;
  unit_price: number;
  inventory_value: number;
  monthly_depreciation: number;
  accumulated_depreciation: number;
  remaining_value: number;
  status: 'eligibil_casare' | 'aproape_amortizat' | 'in_amortizare' | 'neincadrat';
  has_open_disposal: boolean;
}

export interface TableColumnConfig {
  key: string;
  label: string;
  visible: boolean;
  defaultLabel?: string;
}

export interface SavedTableView {
  id: number;
  table_key: string;
  view_name: string;
  is_default: boolean;
  columns: TableColumnConfig[];
}

export interface AppNotification {
  id: number;
  category: string;
  severity: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  message: string;
  link: string;
  is_read: number;
  email_sent: number;
  created_at: string;
}

export type AuditLevel =
  | 'securitate'
  | 'administrare'
  | 'operatii'
  | 'catalog'
  | 'gestiune_persoane'
  | 'conformitate';

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface AuditLevelMeta {
  key: AuditLevel;
  label: string;
  short_label: string;
  description: string;
}

export interface AuditLogEntry {
  id: number;
  created_at: string;
  level: AuditLevel;
  severity: AuditSeverity;
  action: string;
  entity_type: string;
  entity_id: string;
  entity_label: string;
  summary: string;
  details: Record<string, unknown>;
  user_id: number | null;
  username: string;
  user_full_name: string;
  user_role: string;
  ip_address: string;
  user_agent: string;
  http_method: string;
  request_path: string;
  status_code: number;
  prev_hash: string;
  entry_hash: string;
}

export interface AuditVerifyResult {
  valid: boolean;
  total_checked: number;
  broken_ids: number[];
  last_hash: string;
  checked_at: string;
}

export interface NotificationCategoryMeta {
  key: string;
  label: string;
  description: string;
  default_in_app: boolean;
  default_email: boolean;
}

export type NotificationPrefsMap = Record<string, { in_app: boolean; email: boolean }>;

export interface EmailLogItem {
  id: number;
  to_email: string;
  subject: string;
  template: string;
  status: 'sent' | 'failed' | 'skipped' | 'skipped_disabled';
  error_message?: string;
  created_at: string;
}
