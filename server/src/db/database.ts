import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import bcrypt from 'bcryptjs';
import { config } from '../config';
import hg2139Catalog from './hg2139Catalog.json';

const dbDir = path.dirname(config.dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new Database(config.dbPath);

// Configure SQLite for durable, concurrent on-premises institutional use
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'administrator_cladire' CHECK (role IN ('administrator', 'gestionar', 'verificator', 'administrator_cladire', 'contabil', 'comandant', 'utilizator')),
      requested_role TEXT NOT NULL DEFAULT 'administrator_cladire' CHECK (requested_role IN ('administrator', 'gestionar', 'verificator', 'administrator_cladire', 'contabil', 'comandant', 'utilizator')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
      must_change_password INTEGER NOT NULL DEFAULT 0,
      building_id INTEGER REFERENCES buildings(id) ON DELETE SET NULL,
      warehouse_type_id INTEGER REFERENCES warehouse_types(id) ON DELETE SET NULL,
      rejection_reason TEXT NOT NULL DEFAULT '',
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_at TEXT,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS institution_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS buildings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      floors TEXT NOT NULL DEFAULT '',
      manager_name TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS warehouse_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      color_theme TEXT NOT NULL DEFAULT 'sky' CHECK (color_theme IN ('mint', 'sky', 'lavender', 'peach', 'rose', 'slate')),
      description TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS warehouses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      building_id INTEGER REFERENCES buildings(id) ON DELETE SET NULL,
      warehouse_type_id INTEGER REFERENCES warehouse_types(id) ON DELETE SET NULL,
      room_location TEXT NOT NULL DEFAULT '',
      manager_name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS global_options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      field_type TEXT NOT NULL CHECK (field_type IN ('text', 'number', 'select', 'boolean', 'date')),
      options_json TEXT NOT NULL DEFAULT '[]',
      unit TEXT NOT NULL DEFAULT '',
      default_value TEXT NOT NULL DEFAULT '',
      is_required INTEGER NOT NULL DEFAULT 0,
      show_in_table INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      barcode TEXT NOT NULL UNIQUE COLLATE NOCASE,
      barcode_format TEXT NOT NULL DEFAULT 'CODE128' CHECK (barcode_format IN ('CODE128', 'EAN13', 'CODE39', 'QR')),
      sku TEXT UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL DEFAULT 'buc',
      unit_price REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'RON',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS product_global_option_values (
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      option_id INTEGER NOT NULL REFERENCES global_options(id) ON DELETE CASCADE,
      value TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (product_id, option_id)
    );

    CREATE TABLE IF NOT EXISTS product_custom_options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      option_key TEXT NOT NULL,
      option_value TEXT NOT NULL,
      option_unit TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS stock_levels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
      quantity REAL NOT NULL DEFAULT 0,
      min_quantity REAL NOT NULL DEFAULT 0,
      shelf_location TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (product_id, warehouse_id)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      movement_type TEXT NOT NULL CHECK (movement_type IN ('IN', 'OUT', 'TRANSFER', 'ADJUST')),
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      from_warehouse_id INTEGER REFERENCES warehouses(id) ON DELETE SET NULL,
      to_warehouse_id INTEGER REFERENCES warehouses(id) ON DELETE SET NULL,
      quantity REAL NOT NULL,
      previous_quantity REAL,
      new_quantity REAL,
      unit_price REAL NOT NULL DEFAULT 0,
      document_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS scan_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scanned_code TEXT NOT NULL,
      found INTEGER NOT NULL DEFAULT 0,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      source TEXT NOT NULL DEFAULT 'hid',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS persons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_code TEXT UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT '',
      job_title TEXT NOT NULL DEFAULT '',
      room_location TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS person_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
      quantity REAL NOT NULL CHECK (quantity > 0),
      inventory_number TEXT NOT NULL DEFAULT '',
      condition_status TEXT NOT NULL DEFAULT 'Bună',
      document_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'returned')),
      assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      returned_at TEXT,
      returned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      return_warehouse_id INTEGER REFERENCES warehouses(id) ON DELETE SET NULL,
      return_notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS person_audits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'cancelled')),
      started_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS person_audit_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      audit_id INTEGER NOT NULL REFERENCES person_audits(id) ON DELETE CASCADE,
      assignment_id INTEGER REFERENCES person_assignments(id) ON DELETE SET NULL,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      barcode TEXT NOT NULL,
      product_name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'buc',
      warehouse_name TEXT NOT NULL DEFAULT '',
      inventory_number TEXT NOT NULL DEFAULT '',
      expected_qty REAL NOT NULL DEFAULT 0,
      scanned_qty REAL NOT NULL DEFAULT 0,
      item_type TEXT NOT NULL DEFAULT 'expected' CHECK (item_type IN ('expected', 'unexpected', 'unknown')),
      notes TEXT NOT NULL DEFAULT '',
      last_scanned_at TEXT
    );

    CREATE TABLE IF NOT EXISTS verifier_person_scopes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
      assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, person_id)
    );

    CREATE TABLE IF NOT EXISTS verifier_warehouse_scopes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
      assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, warehouse_id)
    );

    CREATE TABLE IF NOT EXISTS warehouse_audits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'cancelled')),
      started_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS warehouse_audit_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      audit_id INTEGER NOT NULL REFERENCES warehouse_audits(id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      barcode TEXT NOT NULL,
      product_name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'buc',
      shelf_location TEXT NOT NULL DEFAULT '',
      expected_qty REAL NOT NULL DEFAULT 0,
      scanned_qty REAL NOT NULL DEFAULT 0,
      item_type TEXT NOT NULL DEFAULT 'expected' CHECK (item_type IN ('expected', 'unexpected', 'unknown')),
      notes TEXT NOT NULL DEFAULT '',
      last_scanned_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
    CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
    CREATE INDEX IF NOT EXISTS idx_stock_levels_warehouse ON stock_levels(warehouse_id);
    CREATE INDEX IF NOT EXISTS idx_stock_levels_product ON stock_levels(product_id);
    CREATE INDEX IF NOT EXISTS idx_movements_created ON stock_movements(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_movements_product ON stock_movements(product_id);
    CREATE INDEX IF NOT EXISTS idx_scan_logs_created ON scan_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
    CREATE INDEX IF NOT EXISTS idx_person_assignments_person ON person_assignments(person_id, status);
    CREATE INDEX IF NOT EXISTS idx_person_assignments_product ON person_assignments(product_id);
    CREATE INDEX IF NOT EXISTS idx_person_audits_person ON person_audits(person_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_person_audit_items_audit ON person_audit_items(audit_id);
    CREATE INDEX IF NOT EXISTS idx_verifier_person_user ON verifier_person_scopes(user_id);
    CREATE INDEX IF NOT EXISTS idx_verifier_warehouse_user ON verifier_warehouse_scopes(user_id);
    CREATE INDEX IF NOT EXISTS idx_warehouse_audits_wh ON warehouse_audits(warehouse_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_warehouse_audit_items_audit ON warehouse_audit_items(audit_id);

    CREATE TABLE IF NOT EXISTS product_serial_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      serial_number TEXT NOT NULL UNIQUE COLLATE NOCASE,
      inventory_number TEXT NOT NULL DEFAULT '',
      unit_barcode TEXT UNIQUE COLLATE NOCASE,
      warehouse_id INTEGER REFERENCES warehouses(id) ON DELETE SET NULL,
      person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
      quality_status TEXT NOT NULL DEFAULT 'nou' CHECK (quality_status IN ('nou', 'in_folosinta', 'necesita_reparatii', 'propus_declasare', 'casat', 'custodie')),
      regime TEXT NOT NULL DEFAULT 'serviciu' CHECK (regime IN ('serviciu', 'stoc')),
      put_in_use_date TEXT NOT NULL DEFAULT '',
      metrology_due_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS official_inventories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ozu_number TEXT NOT NULL,
      ozu_date TEXT NOT NULL,
      title TEXT NOT NULL,
      inventory_type TEXT NOT NULL DEFAULT 'anuala' CHECK (inventory_type IN ('anuala', 'predare_primire', 'inopinata', 'reorganizare')),
      warehouse_id INTEGER REFERENCES warehouses(id) ON DELETE SET NULL,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'planificata' CHECK (status IN ('planificata', 'declaratie_luata', 'in_desfasurare', 'finalizata', 'aprobata')),
      freeze_movements INTEGER NOT NULL DEFAULT 1,
      manager_declaration_json TEXT NOT NULL DEFAULT '{}',
      manager_declaration_at TEXT,
      pv_number TEXT NOT NULL DEFAULT '',
      findings_summary TEXT NOT NULL DEFAULT '',
      approved_by_name TEXT NOT NULL DEFAULT '',
      approved_at TEXT,
      accounting_deadline TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS official_inventory_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inventory_id INTEGER NOT NULL REFERENCES official_inventories(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      rank_title TEXT NOT NULL DEFAULT '',
      member_role TEXT NOT NULL DEFAULT 'membru' CHECK (member_role IN ('presedinte', 'membru', 'specialist_tehnic'))
    );

    CREATE TABLE IF NOT EXISTS warehouse_handovers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
      ozu_number TEXT NOT NULL,
      ozu_date TEXT NOT NULL,
      order_ref TEXT NOT NULL DEFAULT '',
      handover_type TEXT NOT NULL DEFAULT 'predare_primire' CHECK (handover_type IN ('predare_primire', 'suplinire_temporara')),
      from_manager_name TEXT NOT NULL,
      from_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      to_manager_name TEXT NOT NULL,
      to_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      delegate_name TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL,
      deadline_date TEXT NOT NULL,
      inventory_id INTEGER REFERENCES official_inventories(id) ON DELETE SET NULL,
      seals_applied INTEGER NOT NULL DEFAULT 1,
      discrepancies_notes TEXT NOT NULL DEFAULT '',
      pv_number TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'in_derulare' CHECK (status IN ('in_derulare', 'semnat', 'aprobat')),
      approved_by_name TEXT NOT NULL DEFAULT '',
      approved_at TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS manager_guarantees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      role_category TEXT NOT NULL DEFAULT 'anexa_1_gestionar' CHECK (role_category IN ('anexa_1_gestionar', 'anexa_2_negestionar')),
      function_title TEXT NOT NULL,
      warehouse_id INTEGER REFERENCES warehouses(id) ON DELETE SET NULL,
      contract_no TEXT NOT NULL DEFAULT '',
      contract_date TEXT NOT NULL DEFAULT '',
      base_salary_net REAL NOT NULL DEFAULT 0,
      guarantee_multiplier REAL NOT NULL DEFAULT 1,
      required_amount REAL NOT NULL DEFAULT 0,
      retained_amount REAL NOT NULL DEFAULT 0,
      bank_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'in_constituire' CHECK (status IN ('in_constituire', 'constituita', 'restituita', 'executata')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS disposal_proposals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      proposal_no TEXT NOT NULL,
      proposal_type TEXT NOT NULL DEFAULT 'declasare' CHECK (proposal_type IN ('scoatere_functiune', 'declasare', 'casare')),
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      serial_unit_id INTEGER REFERENCES product_serial_units(id) ON DELETE SET NULL,
      warehouse_id INTEGER REFERENCES warehouses(id) ON DELETE SET NULL,
      quantity REAL NOT NULL DEFAULT 1,
      unit_price REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      inventory_id INTEGER REFERENCES official_inventories(id) ON DELETE SET NULL,
      inventory_approved_date TEXT NOT NULL DEFAULT '',
      proposal_deadline TEXT NOT NULL DEFAULT '',
      approval_level TEXT NOT NULL DEFAULT 'comandant_um' CHECK (approval_level IN ('comandant_um', 'ordonator_secundar', 'ordonator_principal')),
      legal_opinion_no TEXT NOT NULL DEFAULT '',
      cfp_visa_no TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'propus' CHECK (status IN ('propus', 'avizat_cfp_juridic', 'aprobat', 'casat', 'respins')),
      approved_date TEXT NOT NULL DEFAULT '',
      scrapping_deadline TEXT NOT NULL DEFAULT '',
      scrapped_at TEXT NOT NULL DEFAULT '',
      recovered_materials TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS damage_cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_no TEXT NOT NULL,
      inventory_id INTEGER REFERENCES official_inventories(id) ON DELETE SET NULL,
      warehouse_id INTEGER REFERENCES warehouses(id) ON DELETE SET NULL,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      serial_unit_id INTEGER REFERENCES product_serial_units(id) ON DELETE SET NULL,
      discrepancy_type TEXT NOT NULL DEFAULT 'minus' CHECK (discrepancy_type IN ('minus', 'degradare', 'uzura_prematura', 'plus')),
      quantity REAL NOT NULL DEFAULT 1,
      accounting_value REAL NOT NULL DEFAULT 0,
      replacement_value REAL NOT NULL DEFAULT 0,
      responsible_name TEXT NOT NULL DEFAULT '',
      manager_explanation TEXT NOT NULL DEFAULT '',
      commission_notes TEXT NOT NULL DEFAULT '',
      payment_commitment_no TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'constatat' CHECK (status IN ('constatat', 'cercetare_administrativa', 'angajament_plata', 'decizie_imputare', 'solutionat')),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_serial_units_product ON product_serial_units(product_id);
    CREATE INDEX IF NOT EXISTS idx_serial_units_barcode ON product_serial_units(unit_barcode);
    CREATE INDEX IF NOT EXISTS idx_official_inventories_wh ON official_inventories(warehouse_id);
    CREATE INDEX IF NOT EXISTS idx_handovers_wh ON warehouse_handovers(warehouse_id);
    CREATE INDEX IF NOT EXISTS idx_disposals_product ON disposal_proposals(product_id);
    CREATE INDEX IF NOT EXISTS idx_damages_wh ON damage_cases(warehouse_id);

    CREATE TABLE IF NOT EXISTS warehouse_card_bars (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      inventory_id INTEGER REFERENCES official_inventories(id) ON DELETE SET NULL,
      ozu_number TEXT NOT NULL DEFAULT '',
      barred_qty REAL NOT NULL DEFAULT 0,
      barred_by_name TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS document_sequences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_year INTEGER NOT NULL,
      warehouse_id INTEGER NOT NULL DEFAULT 0,
      doc_type TEXT NOT NULL,
      last_seq INTEGER NOT NULL DEFAULT 0,
      UNIQUE (doc_year, warehouse_id, doc_type)
    );

    CREATE INDEX IF NOT EXISTS idx_card_bars_wh_prod ON warehouse_card_bars(warehouse_id, product_id);
  `);

  // Safe migration for existing SQLite databases (adds 'verificator', 'administrator_cladire', 'contabil', 'comandant' to users CHECK constraint)
  const usersTableSql = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined;
  if (
    usersTableSql?.sql &&
    (!usersTableSql.sql.includes("'verificator'") ||
      !usersTableSql.sql.includes("'administrator_cladire'") ||
      !usersTableSql.sql.includes("'contabil'") ||
      !usersTableSql.sql.includes("'comandant'"))
  ) {
    db.pragma('foreign_keys = OFF');
    const existingCols = (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map(
      (c) => c.name
    );
    const hasMustChange = existingCols.includes('must_change_password');
    const hasBuilding = existingCols.includes('building_id');
    const hasWhType = existingCols.includes('warehouse_type_id');
    const migrateUsers = db.transaction(() => {
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE COLLATE NOCASE,
          email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          full_name TEXT NOT NULL,
          department TEXT NOT NULL DEFAULT '',
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'administrator_cladire' CHECK (role IN ('administrator', 'gestionar', 'verificator', 'administrator_cladire', 'contabil', 'comandant', 'utilizator')),
          requested_role TEXT NOT NULL DEFAULT 'administrator_cladire' CHECK (requested_role IN ('administrator', 'gestionar', 'verificator', 'administrator_cladire', 'contabil', 'comandant', 'utilizator')),
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
          must_change_password INTEGER NOT NULL DEFAULT 0,
          building_id INTEGER REFERENCES buildings(id) ON DELETE SET NULL,
          warehouse_type_id INTEGER REFERENCES warehouse_types(id) ON DELETE SET NULL,
          rejection_reason TEXT NOT NULL DEFAULT '',
          approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          approved_at TEXT,
          last_login_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO users_new (
          id, username, email, full_name, department, password_hash, role, requested_role,
          status, must_change_password, building_id, warehouse_type_id,
          rejection_reason, approved_by, approved_at, last_login_at, created_at, updated_at
        )
        SELECT
          id, username, email, full_name, department, password_hash,
          CASE WHEN role = 'utilizator' THEN 'administrator_cladire' ELSE role END,
          CASE WHEN requested_role = 'utilizator' THEN 'administrator_cladire' ELSE requested_role END,
          status,
          ${hasMustChange ? 'must_change_password' : '0'},
          ${hasBuilding ? 'building_id' : 'NULL'},
          ${hasWhType ? 'warehouse_type_id' : 'NULL'},
          rejection_reason, approved_by, approved_at, last_login_at, created_at, updated_at
        FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
        CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
      `);
    });
    migrateUsers();
    db.pragma('foreign_keys = ON');
  }

  // Normalize any legacy 'utilizator' role to 'administrator_cladire'
  db.exec(`
    UPDATE users SET role = 'administrator_cladire' WHERE role = 'utilizator';
    UPDATE users SET requested_role = 'administrator_cladire' WHERE requested_role = 'utilizator';
  `);

  // Safe v1.3.0 column migrations for existing databases (buildings & warehouse_types links)
  const ensureColumn = (table: string, col: string, definition: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${definition}`);
    }
  };
  ensureColumn('warehouses', 'building_id', 'INTEGER REFERENCES buildings(id) ON DELETE SET NULL');
  ensureColumn('warehouses', 'warehouse_type_id', 'INTEGER REFERENCES warehouse_types(id) ON DELETE SET NULL');
  ensureColumn('warehouses', 'room_location', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('persons', 'building_id', 'INTEGER REFERENCES buildings(id) ON DELETE SET NULL');
  ensureColumn('users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'building_id', 'INTEGER REFERENCES buildings(id) ON DELETE SET NULL');
  ensureColumn('users', 'warehouse_type_id', 'INTEGER REFERENCES warehouse_types(id) ON DELETE SET NULL');

  // Safe v1.5.0 column migrations for MApN compliance
  ensureColumn('warehouses', 'manager_user_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
  ensureColumn('warehouses', 'regime', "TEXT NOT NULL DEFAULT 'serviciu'");
  ensureColumn('warehouses', 'inventory_frequency', "TEXT NOT NULL DEFAULT 'anual'");
  ensureColumn('warehouses', 'inventory_frozen', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('warehouses', 'last_inventory_date', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('products', 'nato_class', "TEXT NOT NULL DEFAULT 'CLASA_II'");
  ensureColumn('products', 'accounting_category', "TEXT NOT NULL DEFAULT 'obiect_inventar'");
  ensureColumn('products', 'regime', "TEXT NOT NULL DEFAULT 'serviciu'");
  ensureColumn('products', 'quality_status', "TEXT NOT NULL DEFAULT 'nou'");
  ensureColumn('products', 'is_serialized', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('products', 'norm_lifespan_months', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('products', 'required_qty', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('products', 'expiry_date', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('products', 'metrology_due_date', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('stock_movements', 'doc_type', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('stock_movements', 'during_inventory', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('stock_movements', 'storno_of_movement_id', 'INTEGER REFERENCES stock_movements(id) ON DELETE SET NULL');
  ensureColumn('stock_movements', 'countersigned_by', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('damage_cases', 'market_offers_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('manager_guarantees', 'refund_deadline', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('persons', 'mission_status', "TEXT NOT NULL DEFAULT 'prezent'");
  ensureColumn('persons', 'mission_details', "TEXT NOT NULL DEFAULT ''");

  // Safe v2.1.0 migrations: HG 2139/2004 amortization, nomenclature & custom table views
  ensureColumn('products', 'classification_code', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('products', 'depreciation_years', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('products', 'commissioning_date', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('product_serial_units', 'classification_code', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('product_serial_units', 'depreciation_years', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('product_serial_units', 'acquisition_value', 'REAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS depreciation_nomenclature (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      group_no INTEGER NOT NULL DEFAULT 2 CHECK (group_no IN (1, 2, 3, 4)),
      name TEXT NOT NULL,
      min_years INTEGER NOT NULL DEFAULT 1,
      max_years INTEGER NOT NULL DEFAULT 1,
      default_years INTEGER NOT NULL DEFAULT 1,
      source_norm TEXT NOT NULL DEFAULT 'HG 2139/2004',
      notes TEXT NOT NULL DEFAULT '',
      is_custom INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_depreciation_nom_group ON depreciation_nomenclature(group_no, code);

    CREATE TABLE IF NOT EXISTS user_table_views (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      table_key TEXT NOT NULL DEFAULT 'products',
      view_name TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      columns_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_user_table_views_user ON user_table_views(user_id, table_key);

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'system',
      severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'success', 'warning', 'danger')),
      title TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      email_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, id DESC);

    CREATE TABLE IF NOT EXISTS user_notification_prefs (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      prefs_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_pwd_reset_user ON password_reset_tokens(user_id, expires_at);

    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      to_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      template TEXT NOT NULL DEFAULT 'generic',
      status TEXT NOT NULL DEFAULT 'sent',
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      level TEXT NOT NULL CHECK (level IN ('securitate', 'administrare', 'operatii', 'catalog', 'gestiune_persoane', 'conformitate')),
      severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT '',
      entity_id TEXT NOT NULL DEFAULT '',
      entity_label TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      username TEXT NOT NULL DEFAULT '',
      user_full_name TEXT NOT NULL DEFAULT '',
      user_role TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      http_method TEXT NOT NULL DEFAULT '',
      request_path TEXT NOT NULL DEFAULT '',
      status_code INTEGER NOT NULL DEFAULT 200,
      prev_hash TEXT NOT NULL DEFAULT '',
      entry_hash TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_audit_logs_level_created ON audit_logs(level, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_severity ON audit_logs(severity, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
  `);

  seedDepreciationNomenclature();

  // If an existing database already has an approved admin, default setup_completed to 'true'; otherwise create initial admin/admin with mandatory password change and trigger installer
  const existingAdmin = db
    .prepare("SELECT id FROM users WHERE role = 'administrator' AND status = 'approved' LIMIT 1")
    .get();

  const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (totalUsers === 0 && !config.seedDemoData) {
    const initialHash = bcrypt.hashSync('admin', 10);
    db.prepare(
      `INSERT INTO users (username, email, full_name, department, password_hash, role, requested_role, status, must_change_password, approved_at)
       VALUES ('admin', 'admin@institutie.local', 'Administrator sistem', 'Administrare sistem', ?, 'administrator', 'administrator', 'approved', 1, datetime('now'))`
    ).run(initialHash);
  }

  const defaultSettings: Record<string, string> = {
    setup_completed: existingAdmin ? 'true' : 'false',
    institution_name: 'Instituție publică, sistem de gestiune a stocurilor',
    institution_short_name: 'StocGest',
    institution_cui: 'RO12345678',
    institution_address: 'Str. Administrației nr. 1, Sector 1, București',
    institution_city: 'București',
    institution_phone: '',
    institution_email: '',
    institution_director: '',
    barcode_default_format: 'CODE128',
    barcode_prefix: 'INST',
    ean13_prefix: '200',
    barcode_next_sequence: '1',
    allow_negative_stock: 'false',
    allow_self_registration: 'true',
    require_document_no: 'false',
    doc_header_echelon: 'MINISTERUL APĂRĂRII NAȚIONALE',
    doc_commander_title: 'Comandantul / Șeful unității',
    doc_commander_name: '',
    doc_logistics_chief: '',
    doc_chief_accountant: '',
    doc_footer_note: 'Document generat conform Ordin M.256/2024 și Normelor Fi.-12 (M.Of. 769/2025).',
    smtp_enabled: 'false',
    smtp_host: '',
    smtp_port: '587',
    smtp_secure: 'false',
    smtp_user: '',
    smtp_pass: '',
    smtp_from_email: '',
    smtp_from_name: 'StocGest | Notificări',
    app_public_url: '',
  };

  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO institution_settings (key, value) VALUES (?, ?)'
  );
  const tx = db.transaction(() => {
    for (const [key, value] of Object.entries(defaultSettings)) {
      insertSetting.run(key, value);
    }
  });
  tx();
}

export function getSetting(key: string, fallback = ''): string {
  const row = db
    .prepare('SELECT value FROM institution_settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function getAllSettings(): Record<string, string> {
  const rows = db
    .prepare('SELECT key, value FROM institution_settings')
    .all() as { key: string; value: string }[];
  const result: Record<string, string> = {};
  for (const r of rows) {
    result[r.key] = r.value;
  }
  return result;
}

export function seedDepreciationNomenclature(): number {
  const count = (
    db.prepare('SELECT COUNT(*) as c FROM depreciation_nomenclature').get() as { c: number }
  ).c;
  if (count > 0) return count;

  const ins = db.prepare(
    `INSERT OR IGNORE INTO depreciation_nomenclature
     (code, group_no, name, min_years, max_years, default_years, source_norm, notes, is_custom)
     VALUES (?, ?, ?, ?, ?, ?, ?, '', 0)`
  );
  const tx = db.transaction(() => {
    for (const item of hg2139Catalog as Array<{
      code: string;
      group_no: number;
      name: string;
      min_years: number;
      max_years: number;
      default_years: number;
      source_norm: string;
    }>) {
      ins.run(
        item.code,
        item.group_no,
        item.name,
        item.min_years,
        item.max_years,
        item.default_years,
        item.source_norm || 'HG 2139/2004'
      );
    }
  });
  tx();
  return (
    db.prepare('SELECT COUNT(*) as c FROM depreciation_nomenclature').get() as { c: number }
  ).c;
}
