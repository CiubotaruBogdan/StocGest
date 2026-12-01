export type UserRole = 'administrator' | 'gestionar' | 'utilizator';
export type UserStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type BarcodeFormat = 'CODE128' | 'EAN13' | 'CODE39' | 'QR';

export interface User {
  id: number;
  username: string;
  email: string;
  full_name: string;
  department: string;
  role: UserRole;
  requested_role?: UserRole;
  status: UserStatus;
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

export type AppPage =
  | 'dashboard'
  | 'scanner'
  | 'products'
  | 'warehouses'
  | 'barcodes'
  | 'options'
  | 'movements'
  | 'admin';
