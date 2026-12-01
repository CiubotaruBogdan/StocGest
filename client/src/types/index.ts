export type UserRole = 'administrator' | 'gestionar' | 'verificator' | 'administrator_cladire' | 'utilizator';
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
  notes: string;
  user_name?: string | null;
  created_at: string;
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

export type AppPage =
  | 'dashboard'
  | 'scanner'
  | 'products'
  | 'warehouses'
  | 'persons'
  | 'verifications'
  | 'barcodes'
  | 'options'
  | 'movements'
  | 'admin';
