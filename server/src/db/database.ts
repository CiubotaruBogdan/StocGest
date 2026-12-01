import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import bcrypt from 'bcryptjs';
import { config } from '../config';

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
      role TEXT NOT NULL DEFAULT 'administrator_cladire' CHECK (role IN ('administrator', 'gestionar', 'verificator', 'administrator_cladire', 'utilizator')),
      requested_role TEXT NOT NULL DEFAULT 'administrator_cladire' CHECK (requested_role IN ('administrator', 'gestionar', 'verificator', 'administrator_cladire', 'utilizator')),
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
  `);

  // Safe migration for existing SQLite databases created before v1.2.0 (adds 'verificator' to users CHECK constraint)
  const usersTableSql = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined;
  if (
    usersTableSql?.sql &&
    (!usersTableSql.sql.includes("'verificator'") || !usersTableSql.sql.includes("'administrator_cladire'"))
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
          role TEXT NOT NULL DEFAULT 'administrator_cladire' CHECK (role IN ('administrator', 'gestionar', 'verificator', 'administrator_cladire', 'utilizator')),
          requested_role TEXT NOT NULL DEFAULT 'administrator_cladire' CHECK (requested_role IN ('administrator', 'gestionar', 'verificator', 'administrator_cladire', 'utilizator')),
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
