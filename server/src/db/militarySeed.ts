import bcrypt from 'bcryptjs';
import { db } from './database';
import { logAuditEvent } from '../utils/audit';

export interface MilitaryImportSummary {
  buildings: number;
  warehouse_types: number;
  warehouses: number;
  users_created: number;
  global_options: number;
  products: number;
  stock_levels: number;
  persons: number;
  person_assignments: number;
  verifier_scopes: number;
  serial_units?: number;
  compliance_records?: number;
}

export function clearOperationalData(includeUsersAndSettings: boolean): void {
  db.exec(`
    DELETE FROM warehouse_card_bars;
    DELETE FROM document_sequences;
    DELETE FROM damage_cases;
    DELETE FROM disposal_proposals;
    DELETE FROM manager_guarantees;
    DELETE FROM warehouse_handovers;
    DELETE FROM official_inventory_members;
    DELETE FROM official_inventories;
    DELETE FROM product_serial_units;
    DELETE FROM warehouse_audit_items;
    DELETE FROM warehouse_audits;
    DELETE FROM verifier_warehouse_scopes;
    DELETE FROM verifier_person_scopes;
    DELETE FROM person_audit_items;
    DELETE FROM person_audits;
    DELETE FROM person_assignments;
    DELETE FROM persons;
    DELETE FROM scan_logs;
    DELETE FROM stock_movements;
    DELETE FROM stock_levels;
    DELETE FROM product_custom_options;
    DELETE FROM product_global_option_values;
    DELETE FROM products;
    DELETE FROM global_options;
    DELETE FROM warehouses;
    DELETE FROM warehouse_types;
    DELETE FROM buildings;
  `);

  db.exec(`DELETE FROM audit_logs;`);

  if (includeUsersAndSettings) {
    db.exec(`
      DELETE FROM notifications;
      DELETE FROM user_notification_prefs;
      DELETE FROM password_reset_tokens;
      DELETE FROM email_logs;
      DELETE FROM users;
      DELETE FROM institution_settings;
    `);
  }
}

export function resetEntirePlatform(): void {
  db.transaction(() => {
    clearOperationalData(true);

    const defaultSettings: Record<string, string> = {
      setup_completed: 'false',
      institution_name: 'Instituție Publică · Sistem Gestiune Stocuri',
      institution_short_name: 'StocGest',
      institution_cui: '',
      institution_address: '',
      institution_city: '',
      institution_phone: '',
      institution_email: '',
      institution_director: '',
      barcode_default_format: 'CODE128',
      barcode_prefix: 'INST',
      ean13_prefix: '200',
      barcode_next_sequence: '1',
      allow_negative_stock: 'false',
      allow_self_registration: 'true',
      doc_header_echelon: 'MINISTERUL APĂRĂRII NAȚIONALE',
      doc_commander_title: 'COMANDANTUL UNITĂȚII MILITARE',
      doc_commander_name: '',
      doc_logistics_chief: '',
      doc_chief_accountant: '',
      doc_footer_note: 'Document emis electronic prin platforma StocGest în conformitate cu normele MApN.',
      require_document_no: 'false',
    };

    const insertSetting = db.prepare(
      'INSERT INTO institution_settings (key, value) VALUES (?, ?)'
    );
    for (const [k, v] of Object.entries(defaultSettings)) {
      insertSetting.run(k, v);
    }

    // Create default initial admin / admin requiring mandatory strong password change during initialization
    const initialAdminHash = bcrypt.hashSync('admin', 10);
    db.prepare(
      `INSERT INTO users (username, email, full_name, department, password_hash, role, requested_role, status, must_change_password, approved_at)
       VALUES ('admin', 'admin@institutie.local', 'Administrator sistem', 'Administrare sistem', ?, 'administrator', 'administrator', 'approved', 1, datetime('now'))`
    ).run(initialAdminHash);
  })();
}

export function importMilitaryTestData(actorAdminId: number): MilitaryImportSummary {
  const summary: MilitaryImportSummary = {
    buildings: 0,
    warehouse_types: 0,
    warehouses: 0,
    users_created: 0,
    global_options: 0,
    products: 0,
    stock_levels: 0,
    persons: 0,
    person_assignments: 0,
    verifier_scopes: 0,
  };

  db.transaction(() => {
    // Clean operational datasets first while keeping existing admin user intact
    clearOperationalData(false);

    // 1. Military unit identity settings
    const upsertSetting = db.prepare(
      'INSERT INTO institution_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    const unitSettings: Record<string, string> = {
      setup_completed: 'true',
      institution_name: 'U.M. 01482 · Baza Logistică și Sprijin Operațional',
      institution_short_name: 'U.M. 01482',
      institution_cui: 'RO4287150',
      institution_address: 'Calea Garnizoanei nr. 14, Sector Logistic',
      institution_city: 'Iași',
      institution_phone: '0232-410-200',
      institution_email: 'logistica@um01482.mil.local',
      institution_director: 'Col. ing. Vasile Munteanu',
      barcode_default_format: 'CODE128',
      barcode_prefix: 'UM01482',
      ean13_prefix: '214',
      barcode_next_sequence: '15',
      allow_negative_stock: 'false',
      allow_self_registration: 'true',
      doc_header_echelon: 'MINISTERUL APĂRĂRII NAȚIONALE · STATUL MAJOR AL FORȚELOR TERESTRE',
      doc_commander_title: 'COMANDANTUL U.M. 01482 IAȘI',
      doc_commander_name: 'Col. ing. Vasile Munteanu',
      doc_logistics_chief: 'Lt.-Col. Sorin Drăgan',
      doc_chief_accountant: 'Cpt. fin. Elena Dumitrescu',
      doc_footer_note: 'Generat electronic cu StocGest v2.0.0 · Regim intern U.M. 01482 (M.256/2024).',
      require_document_no: 'true',
    };
    for (const [k, v] of Object.entries(unitSettings)) {
      upsertSetting.run(k, v);
    }

    // 2. Pavilioane (Military Barracks & Depots)
    const insB = db.prepare(`
      INSERT INTO buildings (code, name, address, floors, manager_name, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const bCmd = insB.run(
      'PAV-CMD',
      'Pavilion Comandament și Stat Major',
      'Calea Garnizoanei nr. 14, Zona A',
      'S+P+2',
      'Lt.-Col. Sorin Drăgan',
      'Comandament, Stat Major, registratură documente și birou logistică'
    ).lastInsertRowid as number;
    const bCaz = insB.run(
      'PAV-CAZ',
      'Pavilion Cazarmă Compania 1 și 2',
      'Calea Garnizoanei nr. 14, Zona B',
      'P+2',
      'Cpt. Bogdan Stanciu',
      'Spații cazarmare efective, săli pregătire și depozit de companie'
    ).lastInsertRowid as number;
    const bInt = insB.run(
      'MAG-INT',
      'Magazie Intendență și Echipament',
      'Calea Garnizoanei nr. 14, Sector Logistic Vest',
      'P',
      'Plt. adj. șef Nicolae Preda',
      'Depozit echipament individual, uniforme, protecție balistică și ranițe'
    ).lastInsertRowid as number;
    const bCis = insB.run(
      'DEP-CIS',
      'Pavilion Comunicații, Informatică și Tehnic',
      'Calea Garnizoanei nr. 14, Sector Tehnic',
      'P+1',
      'Mr. ing. Alexandru Enache',
      'Echipamente CIS securizate, stații radio, generatoare și atelier mentenanță'
    ).lastInsertRowid as number;
    summary.buildings = 4;

    // 3. Tipuri de gestiuni militare
    const insWT = db.prepare(`
      INSERT INTO warehouse_types (code, name, color_theme, description, sort_order)
      VALUES (?, ?, ?, ?, ?)
    `);
    const wtInt = insWT.run(
      'INTENDENTA',
      'Intendență și Echipament Individual',
      'mint',
      'Echipament individual, protecție balistică, uniforme și ranițe de campanie',
      1
    ).lastInsertRowid as number;
    const wtCis = insWT.run(
      'CIS_IT',
      'Comunicații și Informatică (CIS)',
      'sky',
      'Stații radio tactice, laptopuri securizate, binocluri și infrastructură IT',
      2
    ).lastInsertRowid as number;
    const wtCaz = insWT.run(
      'CAZARMARE',
      'Materiale de Cazarmare și Campanie',
      'peach',
      'Corturi modulare, dotări campanie și materiale de cazarmare',
      3
    ).lastInsertRowid as number;
    const wtTeh = insWT.run(
      'TEHNIC_PSI',
      'Tehnică, Energetic și PSI',
      'lavender',
      'Generatoare electrice, truse mentenanță auto și dotări PSI',
      4
    ).lastInsertRowid as number;
    const wtSm = insWT.run(
      'BIROTICA_SM',
      'Birotică și consumabile Stat Major',
      'slate',
      'Hârtie copiator, dosare, registre și consumabile administrative',
      5
    ).lastInsertRowid as number;
    summary.warehouse_types = 5;

    // 4. Gestiuni militare
    const insWh = db.prepare(`
      INSERT INTO warehouses (code, name, location, building_id, warehouse_type_id, room_location, manager_name, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const wInt = insWh.run(
      'G-INT',
      'Magazie Intendență și Echipare',
      'Magazie Intendență · Coridor Vest, Boxa 1',
      bInt,
      wtInt,
      'Coridor Vest, Boxa 1',
      'Plt. adj. șef Nicolae Preda',
      'Gestiune principală echipament individual, veste tactice, căști balistice și ranițe'
    ).lastInsertRowid as number;
    const wCis = insWh.run(
      'G-CIS',
      'Gestiune Comunicații și IT (CIS)',
      'Pavilion CIS · Etaj 1, Camera 104',
      bCis,
      wtCis,
      'Etaj 1, Camera 104 (Acces controlat)',
      'Mr. ing. Alexandru Enache',
      'Stații radio tactice criptate, stații mobile ruggedized și aparatură optică'
    ).lastInsertRowid as number;
    const wCaz = insWh.run(
      'G-CAZ',
      'Gestiune Cazarmare și Tabără',
      'Pavilion Cazarmă · Parter, Depozit C2',
      bCaz,
      wtCaz,
      'Parter, Depozit C2',
      'Plt. maj. Florin Diaconu',
      'Corturi campanie, dotări de cazarmă și echipament de tabără'
    ).lastInsertRowid as number;
    const wTeh = insWh.run(
      'G-TEH',
      'Atelier Tehnic, Generatoare și PSI',
      'Pavilion Tehnic · Parter, Hala T1',
      bCis,
      wtTeh,
      'Parter, Hala T1',
      'M.m. cl. II Gheorghe Rusu',
      'Generatoare portabile, truse mentenanță, piese și dotări PSI'
    ).lastInsertRowid as number;
    const wSm = insWh.run(
      'G-SM',
      'Birotică și consumabile Comandament',
      'Pavilion Comandament · Parter, Cam. 12',
      bCmd,
      wtSm,
      'Parter, Cam. 12',
      'Plt. maj. Cristina Marin',
      'Consumabile birou, hârtie copiator și materiale de secretariat Stat Major'
    ).lastInsertRowid as number;
    summary.warehouses = 5;

    // 5. Conturi militare de test (fără a afecta contul administratorului curent)
    const findUser = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)');
    const insUser = db.prepare(`
      INSERT INTO users (username, email, full_name, department, password_hash, role, requested_role, status, must_change_password, building_id, warehouse_type_id, approved_by, approved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `);

    const militaryUsers = [
      {
        username: 'gestionar.um',
        email: 'nicolae.preda@um01482.mil.local',
        full_name: 'Plt. adj. șef Nicolae Preda',
        department: 'Biroul Logistică / Intendență',
        pass: 'Logistica#2026!',
        role: 'gestionar',
        status: 'approved',
        building_id: null as number | null,
        warehouse_type_id: wtInt as number | null,
      },
      {
        username: 'verificator.um',
        email: 'dan.tudor@um01482.mil.local',
        full_name: 'Mr. Dan Tudor',
        department: 'Comisia de inventariere U.M. 01482',
        pass: 'Comisie#2026!',
        role: 'verificator',
        status: 'approved',
        building_id: null as number | null,
        warehouse_type_id: null as number | null,
      },
      {
        username: 'verificator2.um',
        email: 'ioana.vasilescu@um01482.mil.local',
        full_name: 'Cpt. Ioana Vasilescu',
        department: 'Comisia de Control Intern',
        pass: 'Control#2026!',
        role: 'verificator',
        status: 'approved',
        building_id: null as number | null,
        warehouse_type_id: null as number | null,
      },
      {
        username: 'admin.cladire.um',
        email: 'marius.oprea@um01482.mil.local',
        full_name: 'Sg. maj. Marius Oprea',
        department: 'Pavilion Comunicații și CIS',
        pass: 'Semnal#2026!',
        role: 'administrator_cladire',
        status: 'approved',
        building_id: bCis as number | null,
        warehouse_type_id: null as number | null,
      },
      {
        username: 'cap.radu',
        email: 'radu.pavel@um01482.mil.local',
        full_name: 'Cap. Radu Pavel',
        department: 'Compania 1 Infanterie',
        pass: 'Compania1#2026!',
        role: 'administrator_cladire',
        status: 'pending',
        building_id: bCaz as number | null,
        warehouse_type_id: null as number | null,
      },
      {
        username: 'contabil.um',
        email: 'elena.dumitrescu@um01482.mil.local',
        full_name: 'Cpt. fin. Elena Dumitrescu',
        department: 'Compartiment Financiar Contabil',
        pass: 'Financiar#2026!',
        role: 'contabil',
        status: 'approved',
        building_id: bCmd as number | null,
        warehouse_type_id: null as number | null,
      },
      {
        username: 'comandant.um',
        email: 'vasile.munteanu@um01482.mil.local',
        full_name: 'Col. ing. Vasile Munteanu',
        department: 'Comandament U.M. 01482',
        pass: 'Comandant#2026!',
        role: 'comandant',
        status: 'approved',
        building_id: bCmd as number | null,
        warehouse_type_id: null as number | null,
      },
    ];

    for (const u of militaryUsers) {
      const exists = findUser.get(u.username, u.email);
      if (!exists) {
        const hash = bcrypt.hashSync(u.pass, 10);
        insUser.run(
          u.username,
          u.email,
          u.full_name,
          u.department,
          hash,
          u.role,
          u.role,
          u.status,
          u.building_id,
          u.warehouse_type_id,
          u.status === 'approved' ? actorAdminId : null,
          u.status === 'approved' ? new Date().toISOString() : null
        );
        summary.users_created++;
      }
    }

    // 6. Opțiuni generale produse (specifice unității militare)
    const insOpt = db.prepare(`
      INSERT INTO global_options (code, name, field_type, options_json, unit, default_value, is_required, show_in_table, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const optCat = insOpt.run(
      'categorie',
      'Categorie logistică',
      'select',
      JSON.stringify([
        'Intendență și Echipament',
        'Comunicații și CIS',
        'Cazarmare și Campanie',
        'Tehnic și Energetic',
        'Protecție și PSI',
        'Birotică Stat Major',
      ]),
      '',
      'Intendență și Echipament',
      1,
      1,
      1
    ).lastInsertRowid as number;
    const optStare = insOpt.run(
      'stare_tehnica',
      'Categoria tehnică / Stare',
      'select',
      JSON.stringify([
        'Categoria I (Nou)',
        'Categoria II (În serviciu)',
        'Categoria III (Necesită mentenanță)',
        'Propus disponibilizare',
      ]),
      '',
      'Categoria I (Nou)',
      1,
      1,
      2
    ).lastInsertRowid as number;
    const optClas = insOpt.run(
      'clasificare_inventar',
      'Clasificare gestiune',
      'select',
      JSON.stringify([
        'Mijloc fix',
        'Obiect de inventar',
        'Material consumabil',
        'Stoc rezervă operativă',
      ]),
      '',
      'Obiect de inventar',
      1,
      1,
      3
    ).lastInsertRowid as number;
    const optProd = insOpt.run(
      'producator',
      'Producător / Furnizor',
      'text',
      '[]',
      '',
      '',
      0,
      1,
      4
    ).lastInsertRowid as number;
    const optGar = insOpt.run(
      'garantie_luni',
      'Garanție / Resursă',
      'number',
      '[]',
      'luni',
      '24',
      0,
      0,
      5
    ).lastInsertRowid as number;
    const optVerif = insOpt.run(
      'verificare_periodica',
      'Verificare periodică obligatorie',
      'boolean',
      '[]',
      '',
      'false',
      0,
      0,
      6
    ).lastInsertRowid as number;
    summary.global_options = 6;

    // 7. Produse specifice unității militare
    const insProd = db.prepare(`
      INSERT INTO products (barcode, barcode_format, sku, name, description, unit, unit_price, currency, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'RON', ?)
    `);
    const insGlobalVal = db.prepare(
      'INSERT INTO product_global_option_values (product_id, option_id, value) VALUES (?, ?, ?)'
    );
    const insCustomOpt = db.prepare(
      'INSERT INTO product_custom_options (product_id, option_key, option_value, option_unit, sort_order) VALUES (?, ?, ?, ?, ?)'
    );
    const insStock = db.prepare(
      'INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity, shelf_location) VALUES (?, ?, ?, ?, ?)'
    );
    const insMove = db.prepare(`
      INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, notes, user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const militaryProducts = [
      {
        barcode: 'UM01482-000001',
        format: 'CODE128',
        sku: 'CIS-RAD-01',
        name: 'Stație Radio Portabilă Tactică VHF/UHF Criptată',
        description: 'Stație radio portabilă multi-bandă cu criptare AES-256 și carcasă MIL-STD-810H.',
        unit: 'buc',
        price: 6850,
        globals: {
          [optCat]: 'Comunicații și CIS',
          [optStare]: 'Categoria I (Nou)',
          [optClas]: 'Mijloc fix',
          [optProd]: 'L3Harris / Elbit',
          [optGar]: '36',
          [optVerif]: 'true',
        },
        customs: [
          { key: 'Bandă frecvență', val: '30 - 512', unit: 'MHz' },
          { key: 'Standard protecție', val: 'IP68 / MIL-STD-810H', unit: '' },
          { key: 'Autonomie acumulator', val: '14', unit: 'ore' },
        ],
        stocks: [{ wh: wCis, qty: 18, min: 6, shelf: 'Seif CIS-01 · Raft 1' }],
      },
      {
        barcode: 'UM01482-000002',
        format: 'CODE128',
        sku: 'CIS-LTP-14',
        name: 'Laptop Securizat Ruggedized 14" (i7 / 16GB / SSD Criptat)',
        description: 'Stație mobilă de lucru rezistentă la șocuri, praf și umiditate pentru aplicații tactice și stat major.',
        unit: 'buc',
        price: 8900,
        globals: {
          [optCat]: 'Comunicații și CIS',
          [optStare]: 'Categoria I (Nou)',
          [optClas]: 'Mijloc fix',
          [optProd]: 'Panasonic Toughbook',
          [optGar]: '36',
          [optVerif]: 'true',
        },
        customs: [
          { key: 'Procesor', val: 'Intel Core i7 vPro', unit: '' },
          { key: 'Stocare criptată', val: '1000', unit: 'GB NVMe' },
          { key: 'Cititor SmartCard', val: 'Integrat PKI', unit: '' },
        ],
        stocks: [{ wh: wCis, qty: 12, min: 4, shelf: 'Seif CIS-02 · Raft 2' }],
      },
      {
        barcode: 'UM01482-000003',
        format: 'CODE128',
        sku: 'INT-CSC-3A',
        name: 'Cască Protecție Balistică Compozit Nivel IIIA',
        description: 'Cască balistică modulară cu șine laterale accesorii și sistem prindere NVG.',
        unit: 'buc',
        price: 1950,
        globals: {
          [optCat]: 'Intendență și Echipament',
          [optStare]: 'Categoria I (Nou)',
          [optClas]: 'Obiect de inventar',
          [optProd]: 'Stimpex',
          [optGar]: '60',
          [optVerif]: 'true',
        },
        customs: [
          { key: 'Nivel protecție', val: 'NIJ IIIA', unit: '' },
          { key: 'Mărime', val: 'M/L reglabil', unit: '' },
          { key: 'Greutate', val: '1.35', unit: 'kg' },
        ],
        stocks: [{ wh: wInt, qty: 45, min: 15, shelf: 'Rastel B1 · Nivel 1' }],
      },
      {
        barcode: 'UM01482-000004',
        format: 'CODE128',
        sku: 'INT-VST-ML',
        name: 'Vestă Tactică Modulară MOLLE (cu suport plăci)',
        description: 'Vestă tactică din Cordura 1000D cu sistem rapid de eliberare și prindere MOLLE.',
        unit: 'buc',
        price: 1240,
        globals: {
          [optCat]: 'Intendență și Echipament',
          [optStare]: 'Categoria I (Nou)',
          [optClas]: 'Obiect de inventar',
          [optProd]: 'Stimpex',
          [optGar]: '36',
          [optVerif]: 'false',
        },
        customs: [
          { key: 'Material', val: 'Cordura 1000D', unit: '' },
          { key: 'Camuflaj', val: 'Mozaic M2017', unit: '' },
        ],
        stocks: [{ wh: wInt, qty: 40, min: 15, shelf: 'Rastel B2 · Nivel 2' }],
      },
      {
        barcode: 'UM01482-000005',
        format: 'CODE128',
        sku: 'INT-RAN-65',
        name: 'Raniță de Campanie 65L Impermeabilă M2017',
        description: 'Raniță militară de marș cu cadru ergonomic din aluminiu și husă impermeabilă.',
        unit: 'buc',
        price: 540,
        globals: {
          [optCat]: 'Intendență și Echipament',
          [optStare]: 'Categoria I (Nou)',
          [optClas]: 'Obiect de inventar',
          [optProd]: 'RomArm Textil',
          [optGar]: '24',
          [optVerif]: 'false',
        },
        customs: [
          { key: 'Volum util', val: '65', unit: 'litri' },
          { key: 'Impermeabilitate', val: 'Husa ploaie inclusă', unit: '' },
        ],
        stocks: [{ wh: wInt, qty: 55, min: 20, shelf: 'Rastel A4 · Nivel 1' }],
      },
      {
        barcode: 'UM01482-000006',
        format: 'CODE128',
        sku: 'CIS-BIN-10',
        name: 'Binoclu Militar 10x42 cu Reticul Telemetric',
        description: 'Binoclu optic etanș umplut cu azot, cu reticul gradat în miimi pentru observare.',
        unit: 'buc',
        price: 2180,
        globals: {
          [optCat]: 'Comunicații și CIS',
          [optStare]: 'Categoria II (În serviciu)',
          [optClas]: 'Mijloc fix',
          [optProd]: 'IOR București',
          [optGar]: '60',
          [optVerif]: 'true',
        },
        customs: [
          { key: 'Grosisment', val: '10x42', unit: '' },
          { key: 'Reticul', val: 'Gradat în miimi', unit: '' },
        ],
        stocks: [{ wh: wCis, qty: 14, min: 5, shelf: 'Dulap Optică O1' }],
      },
      {
        barcode: 'UM01482-000007',
        format: 'CODE128',
        sku: 'TEH-GEN-35',
        name: 'Generator Electric Portabil Inverter 3.5 kW',
        description: 'Grup electrogen silențios pentru punct de comandă mobil și tabără de campanie.',
        unit: 'buc',
        price: 4650,
        globals: {
          [optCat]: 'Tehnic și Energetic',
          [optStare]: 'Categoria I (Nou)',
          [optClas]: 'Mijloc fix',
          [optProd]: 'Honda',
          [optGar]: '24',
          [optVerif]: 'true',
        },
        customs: [
          { key: 'Putere nominală', val: '3.5', unit: 'kW' },
          { key: 'Combustibil', val: 'Benzină fără plumb', unit: '' },
          { key: 'Nivel zgomot', val: '58', unit: 'dB' },
        ],
        stocks: [{ wh: wTeh, qty: 6, min: 3, shelf: 'Hala T1 · Platforma 2' }],
      },
      {
        barcode: 'UM01482-000008',
        format: 'CODE128',
        sku: 'CAZ-CRT-10',
        name: 'Cort de Campanie Modular 10 Persoane',
        description: 'Cort militar cu schelet aluminiu, pânză ignifugată și pregătire sobă campanie.',
        unit: 'buc',
        price: 7400,
        globals: {
          [optCat]: 'Cazarmare și Campanie',
          [optStare]: 'Categoria II (În serviciu)',
          [optClas]: 'Mijloc fix',
          [optProd]: 'LANCO',
          [optGar]: '48',
          [optVerif]: 'true',
        },
        customs: [
          { key: 'Suprafață utilă', val: '28', unit: 'mp' },
          { key: 'Capacitate', val: '10', unit: 'militari' },
        ],
        stocks: [{ wh: wCaz, qty: 8, min: 4, shelf: 'Depozit C2 · Palet 1-4' }],
      },
      {
        barcode: 'UM01482-000009',
        format: 'CODE128',
        sku: 'TEH-TRS-108',
        name: 'Trusă Scule Mentenanță Auto și Tehnică (108 piese)',
        description: 'Trusă profesională oțel crom-vanadiu pentru întreținerea tehnicii auto militare.',
        unit: 'set',
        price: 690,
        globals: {
          [optCat]: 'Tehnic și Energetic',
          [optStare]: 'Categoria I (Nou)',
          [optClas]: 'Obiect de inventar',
          [optProd]: 'Yato Pro',
          [optGar]: '24',
          [optVerif]: 'false',
        },
        customs: [
          { key: 'Număr piese', val: '108', unit: 'buc' },
          { key: 'Material', val: 'Cr-V 50BV30', unit: '' },
        ],
        stocks: [{ wh: wTeh, qty: 10, min: 4, shelf: 'Hala T1 · Raft Scule S3' }],
      },
      {
        barcode: 'UM01482-000010',
        format: 'CODE128',
        sku: 'INT-LNT-12',
        name: 'Lanternă Tactică LED Reîncărcabilă 1200 lm IP68',
        description: 'Lanternă aluminiu aeronautic cu filtru roșu/verde pentru aplicații de noapte.',
        unit: 'buc',
        price: 265,
        globals: {
          [optCat]: 'Intendență și Echipament',
          [optStare]: 'Categoria I (Nou)',
          [optClas]: 'Obiect de inventar',
          [optProd]: 'Fenix Tactical',
          [optGar]: '24',
          [optVerif]: 'false',
        },
        customs: [
          { key: 'Flux luminos', val: '1200', unit: 'lumeni' },
          { key: 'Filtru nocturn', val: 'Roșu / Verde inclus', unit: '' },
        ],
        stocks: [
          { wh: wInt, qty: 32, min: 10, shelf: 'Boxa 1 · Sertar L2' },
          { wh: wCaz, qty: 8, min: 10, shelf: 'Depozit C2 · Dulap A1' },
        ],
      },
      {
        barcode: 'UM01482-000011',
        format: 'CODE128',
        sku: 'SM-PAP-A4',
        name: 'Hârtie Copiator A4 80g/mp (500 coli/top)',
        description: 'Hârtie multifuncțională pentru documente Stat Major și secretariat unitate.',
        unit: 'top',
        price: 24.5,
        globals: {
          [optCat]: 'Birotică Stat Major',
          [optStare]: 'Categoria I (Nou)',
          [optClas]: 'Material consumabil',
          [optProd]: 'Navigator',
          [optGar]: '0',
          [optVerif]: 'false',
        },
        customs: [
          { key: 'Format', val: 'A4', unit: 'mm' },
          { key: 'Gramaj', val: '80', unit: 'g/mp' },
        ],
        stocks: [{ wh: wSm, qty: 60, min: 25, shelf: 'Cam. 12 · Raft P1' }],
      },
      {
        barcode: 'UM01482-000012',
        format: 'CODE128',
        sku: 'TEH-PSI-P6',
        name: 'Stingător Portabil cu Pulbere P6 (Dotare PSI Cazarmă)',
        description: 'Stingător certificat pentru incendii clase A, B, C, cu verificare ISCIR anuală.',
        unit: 'buc',
        price: 175,
        globals: {
          [optCat]: 'Protecție și PSI',
          [optStare]: 'Categoria I (Nou)',
          [optClas]: 'Obiect de inventar',
          [optProd]: 'EuroSting',
          [optGar]: '24',
          [optVerif]: 'true',
        },
        customs: [
          { key: 'Încărcătură', val: '6', unit: 'kg pulbere ABC' },
          { key: 'Periodicitate ISCIR', val: '12', unit: 'luni' },
        ],
        stocks: [
          { wh: wTeh, qty: 22, min: 8, shelf: 'Hala T1 · Zona PSI' },
          { wh: wCaz, qty: 4, min: 6, shelf: 'Hol Parter Cazarmă' },
        ],
      },
    ];

    const prodIdsBySku: Record<string, number> = {};
    let nirIndex = 1;

    for (const p of militaryProducts) {
      const prodId = insProd.run(
        p.barcode,
        p.format,
        p.sku,
        p.name,
        p.description,
        p.unit,
        p.price,
        actorAdminId
      ).lastInsertRowid as number;
      prodIdsBySku[p.sku] = prodId;
      summary.products++;

      for (const [optIdStr, val] of Object.entries(p.globals)) {
        insGlobalVal.run(prodId, Number(optIdStr), val);
      }

      p.customs.forEach((c, idx) => {
        insCustomOpt.run(prodId, c.key, c.val, c.unit, idx);
      });

      for (const s of p.stocks) {
        insStock.run(prodId, s.wh, s.qty, s.min, s.shelf);
        summary.stock_levels++;
        insMove.run(
          'IN',
          prodId,
          null,
          s.wh,
          s.qty,
          0,
          s.qty,
          p.price,
          `NIR-UM-${String(nirIndex++).padStart(3, '0')}`,
          'Recepție inițială dotare U.M. 01482',
          actorAdminId
        );
      }
    }

    // 8. Personal militar & inventare individuale
    const insPerson = db.prepare(`
      INSERT INTO persons (employee_code, full_name, department, job_title, room_location, building_id, phone, email, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insAssign = db.prepare(`
      INSERT INTO person_assignments (person_id, product_id, warehouse_id, quantity, inventory_number, condition_status, document_no, notes, status, assigned_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `);

    const per1 = insPerson.run(
      'MIL-001',
      'Lt.-Col. Sorin Drăgan',
      'Stat Major',
      'Șef Stat Major',
      'Pavilion Comandament · Birou 201',
      bCmd,
      '0232-410-211',
      'sorin.dragan@um01482.mil.local',
      'Fișă de înzestrare individuală Comandament'
    ).lastInsertRowid as number;
    const per2 = insPerson.run(
      'MIL-002',
      'Cpt. Bogdan Stanciu',
      'Compania 1 Infanterie',
      'Comandant Companie',
      'Pavilion Cazarmă · Birou 104',
      bCaz,
      '0232-410-224',
      'bogdan.stanciu@um01482.mil.local',
      'Echipament individual și mijloace observare'
    ).lastInsertRowid as number;
    const per3 = insPerson.run(
      'MIL-003',
      'Mr. ing. Alexandru Enache',
      'Pluton Comunicații și CIS',
      'Șef Comunicații',
      'Pavilion CIS · Camera 104',
      bCis,
      '0232-410-230',
      'alexandru.enache@um01482.mil.local',
      'Echipamente CIS și stații tactice'
    ).lastInsertRowid as number;
    const per4 = insPerson.run(
      'MIL-004',
      'Plt. maj. Florin Diaconu',
      'Biroul Logistică',
      'Subofițer Cazarmare',
      'Pavilion Cazarmă · Parter',
      bCaz,
      '0232-410-235',
      'florin.diaconu@um01482.mil.local',
      'Dotări individuale cazarmare și PSI'
    ).lastInsertRowid as number;
    const per5 = insPerson.run(
      'MIL-005',
      'Sg. maj. Marius Oprea',
      'Pluton Comunicații și CIS',
      'Operator Radio / IT',
      'Pavilion CIS · Camera 106',
      bCis,
      '0232-410-238',
      'marius.oprea@um01482.mil.local',
      'Echipament individual și trusă mentenanță'
    ).lastInsertRowid as number;
    summary.persons = 5;

    const assignments: Array<[number, string, number, number, string, string, string, string]> = [
      [per1, 'CIS-LTP-14', wCis, 1, 'INV-UM-101', 'Nou', 'PV-UM-2026-01', 'Stație lucru securizată Stat Major'],
      [per1, 'CIS-RAD-01', wCis, 1, 'INV-UM-102', 'Nou', 'PV-UM-2026-01', 'Stație radio tactică comandament'],
      [per1, 'INT-CSC-3A', wInt, 1, 'INV-UM-103', 'Nou', 'PV-UM-2026-01', 'Cască protecție individuală'],
      [per2, 'INT-CSC-3A', wInt, 1, 'INV-UM-104', 'Bună', 'PV-UM-2026-02', 'Cască balistică Compania 1'],
      [per2, 'INT-VST-ML', wInt, 1, 'INV-UM-105', 'Bună', 'PV-UM-2026-02', 'Vestă tactică MOLLE'],
      [per2, 'INT-RAN-65', wInt, 1, 'INV-UM-106', 'Nou', 'PV-UM-2026-02', 'Raniță de campanie 65L'],
      [per2, 'CIS-BIN-10', wCis, 1, 'INV-UM-107', 'Bună', 'PV-UM-2026-02', 'Binoclu observare 10x42'],
      [per3, 'CIS-LTP-14', wCis, 1, 'INV-UM-108', 'Nou', 'PV-UM-2026-03', 'Laptop configurare rețele tactice'],
      [per3, 'CIS-RAD-01', wCis, 2, 'INV-UM-109', 'Nou', 'PV-UM-2026-03', 'Set 2 stații radio verificare teren'],
      [per3, 'INT-LNT-12', wInt, 1, '', 'Nou', 'PV-UM-2026-03', 'Lanternă tactică intervenții noapte'],
      [per4, 'INT-RAN-65', wInt, 1, 'INV-UM-110', 'Bună', 'PV-UM-2026-04', 'Raniță campanie logistică'],
      [per4, 'TEH-PSI-P6', wTeh, 1, 'INV-UM-111', 'Nou', 'PV-UM-2026-04', 'Stingător sector depozit C2'],
      [per5, 'CIS-RAD-01', wCis, 1, 'INV-UM-112', 'Nou', 'PV-UM-2026-05', 'Stație radio operator teren'],
      [per5, 'TEH-TRS-108', wTeh, 1, 'INV-UM-113', 'Bună', 'PV-UM-2026-05', 'Trusă scule mentenanță'],
      [per5, 'INT-LNT-12', wInt, 1, '', 'Nou', 'PV-UM-2026-05', 'Lanternă tactică serviciu'],
    ];

    for (const [personId, sku, whId, qty, invNo, cond, docNo, notes] of assignments) {
      const prodId = prodIdsBySku[sku];
      if (prodId) {
        insAssign.run(personId, prodId, whId, qty, invNo, cond, docNo, notes, actorAdminId);
        summary.person_assignments++;
      }
    }

    // 9. Arondări verificatori (Comisia de inventariere U.M. 01482)
    const verif1 = db
      .prepare("SELECT id FROM users WHERE LOWER(username) = 'verificator.um'")
      .get() as { id: number } | undefined;
    const verif2 = db
      .prepare("SELECT id FROM users WHERE LOWER(username) = 'verificator2.um'")
      .get() as { id: number } | undefined;

    const insWhScope = db.prepare(
      'INSERT OR IGNORE INTO verifier_warehouse_scopes (user_id, warehouse_id, assigned_by) VALUES (?, ?, ?)'
    );
    const insPerScope = db.prepare(
      'INSERT OR IGNORE INTO verifier_person_scopes (user_id, person_id, assigned_by) VALUES (?, ?, ?)'
    );

    if (verif1) {
      for (const whId of [wInt, wCis, wCaz]) {
        insWhScope.run(verif1.id, whId, actorAdminId);
        summary.verifier_scopes++;
      }
      for (const pId of [per1, per2, per3]) {
        insPerScope.run(verif1.id, pId, actorAdminId);
        summary.verifier_scopes++;
      }
    }
    if (verif2) {
      for (const whId of [wTeh, wSm]) {
        insWhScope.run(verif2.id, whId, actorAdminId);
        summary.verifier_scopes++;
      }
      for (const pId of [per4, per5]) {
        insPerScope.run(verif2.id, pId, actorAdminId);
        summary.verifier_scopes++;
      }
    }

    // 10. Date de conformitate MApN v1.5.0 (Clase NATO I-V, serii individuale Fi.-12 art. 59,
    //     inventariere oficială OZU, predare-primire & garanții M.25/2012, declasare M.92/2013, dosar M.64/2024)
    const today = new Date();
    const fmtDate = (offsetDays: number) => {
      const d = new Date(today.getTime() + offsetDays * 86400000);
      return d.toISOString().slice(0, 10);
    };

    // Setăm frecvențe inventariere și regim pe gestiuni
    const gestionarUm = db
      .prepare("SELECT id FROM users WHERE LOWER(username) = 'gestionar.um'")
      .get() as { id: number } | undefined;
    db.prepare("UPDATE warehouses SET regime = 'serviciu', inventory_frequency = 'anual', manager_user_id = ? WHERE id = ?").run(
      gestionarUm?.id ?? null,
      wInt
    );
    db.prepare("UPDATE warehouses SET regime = 'serviciu', inventory_frequency = 'semestrial' WHERE id = ?").run(wCis);
    db.prepare("UPDATE warehouses SET regime = 'stoc', inventory_frequency = 'bienal' WHERE id = ?").run(wCaz);
    db.prepare("UPDATE warehouses SET regime = 'serviciu', inventory_frequency = 'anual' WHERE id = ?").run(wTeh);
    db.prepare("UPDATE warehouses SET regime = 'serviciu', inventory_frequency = 'trimestrial' WHERE id = ?").run(wSm);

    // Clasificare MApN / NATO, durate normate M.87/2009, scadențe metrologie / valabilitate pe produsele existente
    const updProdMapn = db.prepare(`
      UPDATE products
      SET nato_class = ?, accounting_category = ?, regime = ?, quality_status = ?,
          is_serialized = ?, norm_lifespan_months = ?, required_qty = ?,
          expiry_date = ?, metrology_due_date = ?,
          classification_code = ?, depreciation_years = ?, commissioning_date = ?
      WHERE id = ?
    `);
    const mapnBySku: Record<
      string,
      [string, string, string, string, number, number, number, string, string, string, number, string]
    > = {
      'CIS-RAD-01': ['CLASA_II', 'mijloc_fix', 'serviciu', 'in_folosinta', 1, 48, 24, '', fmtDate(28), '3.2.2', 4, '2023-03-10'],
      'CIS-LTP-14': ['CLASA_II', 'mijloc_fix', 'serviciu', 'in_folosinta', 1, 36, 16, '', '', '2.2.9', 3, '2024-02-15'],
      'INT-CSC-3A': ['CLASA_II', 'obiect_inventar', 'serviciu', 'nou', 0, 60, 50, '', '', 'M87.1', 5, '2021-01-15'],
      'INT-VST-ML': ['CLASA_II', 'obiect_inventar', 'serviciu', 'nou', 0, 60, 45, '', '', 'M87.1', 5, '2023-05-01'],
      'INT-RAN-65': ['CLASA_II', 'obiect_inventar', 'serviciu', 'nou', 0, 48, 60, '', '', 'M87.2', 4, '2023-06-01'],
      'CIS-BIN-10': ['CLASA_II', 'mijloc_fix', 'serviciu', 'in_folosinta', 1, 96, 18, '', fmtDate(35), '2.2.1.1', 8, '2020-09-01'],
      'TEH-GEN-35': ['CLASA_IV', 'mijloc_fix', 'serviciu', 'in_folosinta', 1, 96, 8, '', fmtDate(18), '2.1.16.6', 8, '2018-04-10'],
      'CAZ-CRT-10': ['CLASA_IV', 'mijloc_fix', 'stoc', 'in_folosinta', 0, 96, 10, '', '', '3.4', 8, '2017-03-01'],
      'TEH-TRS-108': ['CLASA_II', 'obiect_inventar', 'serviciu', 'nou', 0, 36, 12, '', '', '', 0, ''],
      'INT-LNT-12': ['CLASA_II', 'obiect_inventar', 'serviciu', 'nou', 0, 36, 45, '', '', 'M87.4', 3, '2022-09-10'],
      'SM-PAP-A4': ['CLASA_II', 'consumabil', 'serviciu', 'nou', 0, 0, 80, '', '', '', 0, ''],
      'TEH-PSI-P6': ['CLASA_IV', 'obiect_inventar', 'serviciu', 'nou', 0, 36, 30, fmtDate(32), fmtDate(22), '3.3.4', 12, '2022-04-01'],
    };
    for (const [sku, vals] of Object.entries(mapnBySku)) {
      const pid = prodIdsBySku[sku];
      if (pid) updProdMapn.run(...vals, pid);
    }

    // Adăugăm 2 produse suplimentare pentru Clasa I (rații) și Clasa III (carburant/lubrifiant) pentru un raport 31.12 complet
    const pRatii = insProd.run(
      'UM01482-000013',
      'CODE128',
      'INT-RAT-24',
      'Rație individuală de hrană de campanie 24h (MRE)',
      'Pachet rație operațională 3600 kcal pentru aplicații în teren, termen valabilitate controlat.',
      'buc',
      68,
      actorAdminId
    ).lastInsertRowid as number;
    updProdMapn.run('CLASA_I', 'stoc_rezerva', 'stoc', 'nou', 0, 0, 200, fmtDate(42), '', '', 0, '', pRatii);
    insStock.run(pRatii, wCaz, 160, 50, 'Depozit C2 · Zona Rații');
    summary.products++;
    summary.stock_levels++;

    const pUlei = insProd.run(
      'UM01482-000014',
      'CODE128',
      'TEH-CL-10W40',
      'Ulei motor sintetic 10W-40 pentru generatoare și tehnică (bidon 20L)',
      'Lubrifiant conform specificațiilor tehnice MApN pentru grupuri electrogene și autocamioane.',
      'bidon',
      420,
      actorAdminId
    ).lastInsertRowid as number;
    updProdMapn.run('CLASA_III', 'consumabil', 'serviciu', 'nou', 0, 0, 15, fmtDate(55), '', '', 0, '', pUlei);
    insStock.run(pUlei, wTeh, 12, 4, 'Hala T1 · Raft CL');
    summary.products++;
    summary.stock_levels++;

    // 1 militar plecat în misiune externă > 60 zile (Fi.-12 art. 32 - listă separată)
    db.prepare(
      "UPDATE persons SET mission_status = 'misiune_externa', mission_details = 'Misiune NATO eFP Polonia (180 zile, OZU 112/2026)' WHERE id = ?"
    ).run(per2);

    // Evidență nominală pe serii individuale (Fi.-12 art. 59)
    const insSerial = db.prepare(`
      INSERT INTO product_serial_units
      (product_id, serial_number, inventory_number, unit_barcode, warehouse_id, person_id, quality_status, regime, put_in_use_date, metrology_due_date, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const serialData: Array<[number | undefined, string, string, string, number | null, number | null, string, string, string, string, string]> = [
      [prodIdsBySku['CIS-RAD-01'], 'SN-RF-7800-001', 'INV-UM-102', 'SER-UM01482-001', wCis, per1, 'in_folosinta', 'serviciu', '2025-03-10', fmtDate(28), 'În folosință Stat Major'],
      [prodIdsBySku['CIS-RAD-01'], 'SN-RF-7800-002', 'INV-UM-109A', 'SER-UM01482-002', wCis, per3, 'in_folosinta', 'serviciu', '2025-03-10', fmtDate(120), 'Pluton Comunicații'],
      [prodIdsBySku['CIS-RAD-01'], 'SN-RF-7800-003', 'INV-UM-112', 'SER-UM01482-003', wCis, per5, 'in_folosinta', 'serviciu', '2023-04-01', fmtDate(150), 'Operator teren (expiră în 2027)'],
      [prodIdsBySku['CIS-RAD-01'], 'SN-RF-7800-004', 'INV-UM-118', 'SER-UM01482-004', wCis, null, 'necesita_reparatii', 'serviciu', '2021-06-15', fmtDate(-12), 'Modul antenă defect, durată 3.2.2 depășită'],
      [prodIdsBySku['CIS-LTP-14'], 'SN-TB-CF54-101', 'INV-UM-101', 'SER-UM01482-005', wCis, per1, 'in_folosinta', 'serviciu', '2025-02-15', '', 'Stat Major'],
      [prodIdsBySku['CIS-LTP-14'], 'SN-TB-CF54-102', 'INV-UM-108', 'SER-UM01482-006', wCis, per3, 'in_folosinta', 'serviciu', '2024-02-15', '', 'Configurare rețele (expiră în 2027)'],
      [prodIdsBySku['CIS-LTP-14'], 'SN-TB-CF54-099', 'INV-UM-099', 'SER-UM01482-009', wCis, null, 'necesita_reparatii', 'serviciu', '2021-04-10', '', 'Placă de bază uzată, amortizare 2.2.9 integrală'],
      [prodIdsBySku['CIS-BIN-10'], 'SN-IOR-1042-09', 'INV-UM-107', 'SER-UM01482-007', wCis, per2, 'in_folosinta', 'serviciu', '2024-09-01', fmtDate(35), 'Militar în misiune externă'],
      [prodIdsBySku['CIS-BIN-10'], 'SN-IOR-1042-02', 'INV-UM-052', 'SER-UM01482-010', wCis, null, 'in_folosinta', 'serviciu', '2017-08-20', fmtDate(-45), 'Optică decolimată, durată normală 2.2.1.1 depășită'],
      [prodIdsBySku['TEH-GEN-35'], 'SN-HND-3500-04', 'INV-UM-204', 'SER-UM01482-008', wTeh, null, 'propus_declasare', 'serviciu', '2017-05-20', fmtDate(-30), 'Resursă motoare epuizată, propus declasare M.92/2013'],
    ];
    let sGenId: number | null = null;
    let serialCount = 0;
    for (const s of serialData) {
      if (s[0]) {
        const rid = insSerial.run(s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[9], s[10]).lastInsertRowid as number;
        if (s[1] === 'SN-HND-3500-04') sGenId = rid;
        serialCount++;
      }
    }
    summary.serial_units = serialCount;

    // Inventariere oficială anuală Fi.-12 (OZU emis)
    const invId = db
      .prepare(
        `INSERT INTO official_inventories
         (ozu_number, ozu_date, title, inventory_type, warehouse_id, period_start, period_end, status, freeze_movements, created_by)
         VALUES (?, ?, ?, 'anuala', ?, ?, ?, 'declaratie_luata', 0, ?)`
      )
      .run(
        'OZU nr. 198',
        fmtDate(-18),
        'Inventarierea anuală a patrimoniului G-INT (Magazie Intendență)',
        wInt,
        fmtDate(-2),
        fmtDate(12),
        actorAdminId
      ).lastInsertRowid as number;

    db.prepare(
      `UPDATE official_inventories SET manager_declaration_json = ?, manager_declaration_at = datetime('now') WHERE id = ?`
    ).run(
      JSON.stringify({
        manager_name: 'Plt. adj. șef Nicolae Preda',
        other_storage_places: 'Nu dețin valori materiale în alte locuri de depozitare.',
        third_party_goods: 'Nu dețin bunuri aparținând terților.',
        known_discrepancies: 'Nu am cunoștință de plusuri sau lipsuri în gestiune.',
        undocumented_ops: 'Nu am primit și nu am eliberat bunuri fără documente legale.',
        unreceived_or_undispatched: 'Nu există bunuri nerecepționate sau neexpediate.',
        cash_or_valuables: 'Nu dețin numerar din valorificări.',
        unregistered_docs: 'Toate documentele de intrare și ieșire sunt înregistrate la zi.',
        last_in_doc: 'NIR-UM-005',
        last_out_doc: 'PV-UM-2026-05',
        signed_date: fmtDate(-2),
      }),
      invId
    );

    const insMem = db.prepare(
      `INSERT INTO official_inventory_members (inventory_id, user_id, full_name, rank_title, member_role) VALUES (?, ?, ?, ?, ?)`
    );
    insMem.run(invId, verif1?.id ?? null, 'Mr. Dan Tudor', 'Președinte comisie (OZU 198)', 'presedinte');
    insMem.run(invId, verif2?.id ?? null, 'Cpt. Ioana Vasilescu', 'Membru comisie', 'membru');
    insMem.run(invId, null, 'M.m. cl. I Ionuț Albu', 'Specialist tehnic intendență', 'specialist_tehnic');

    // Predare-primire gestiune conform M.25/2012 (termen 30 zile)
    db.prepare(
      `INSERT INTO warehouse_handovers
       (warehouse_id, ozu_number, ozu_date, order_ref, handover_type, from_manager_name, to_manager_name,
        start_date, deadline_date, inventory_id, seals_applied, discrepancies_notes, status, created_by)
       VALUES (?, 'OZU nr. 204', ?, 'Ordin numire B-412', 'predare_primire', ?, ?, ?, ?, ?, 1, '', 'in_derulare', ?)`
    ).run(
      wCaz,
      fmtDate(-10),
      'Plt. maj. Florin Diaconu',
      'Plt. Andrei Bălan',
      fmtDate(-8),
      fmtDate(22),
      invId,
      actorAdminId
    );

    // Suplinire temporară M.25/2012 (49 zile scurse din limita maximă de 60 zile -> alertă vizibilă)
    db.prepare(
      `INSERT INTO warehouse_handovers
       (warehouse_id, ozu_number, ozu_date, order_ref, handover_type, from_manager_name, to_manager_name,
        start_date, deadline_date, inventory_id, seals_applied, discrepancies_notes, status, created_by)
       VALUES (?, 'OZU nr. 162', ?, 'Ordin delegare S-109', 'suplinire_temporara', ?, ?, ?, ?, NULL, 0, 'Concediu medical gestionar titular; monitorizare prag 60 zile M.25/2012.', 'in_derulare', ?)`
    ).run(
      wSm,
      fmtDate(-50),
      'Plt. maj. Cristina Marin',
      'Sg. maj. Vlad Ionescu',
      fmtDate(-49),
      fmtDate(11),
      actorAdminId
    );

    // Barare oficială Fișă de magazie la inventariere (Fi.-12 art. 20)
    if (prodIdsBySku['INT-CSC-3A']) {
      db.prepare(
        `INSERT INTO warehouse_card_bars
         (warehouse_id, product_id, inventory_id, ozu_number, barred_qty, barred_by_name, notes, created_by)
         VALUES (?, ?, ?, 'OZU nr. 198', 45, 'Mr. Dan Tudor (Președinte comisie)', 'Fișa barată și vizată cu cerneală roșie înainte de începerea numărării faptice (Fi.-12 art. 20).', ?)`
      ).run(wInt, prodIdsBySku['INT-CSC-3A'], invId, actorAdminId);
    }

    // Registrul garanțiilor gestionarilor (M.25/2012 Anexa 1)
    const insGuar = db.prepare(`
      INSERT INTO manager_guarantees
      (user_id, full_name, role_category, function_title, warehouse_id, contract_no, contract_date,
       base_salary_net, guarantee_multiplier, required_amount, retained_amount, bank_name, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insGuar.run(
      gestionarUm?.id ?? null,
      'Plt. adj. șef Nicolae Preda',
      'anexa_1_gestionar',
      'Gestionar șef depozit intendență',
      wInt,
      'CG-2024-014',
      '2024-02-01',
      6200,
      1.5,
      9300,
      9300,
      'CEC Bank Iași',
      'constituita',
      'Garanție integral constituită în cont consemnare MApN'
    );
    insGuar.run(
      null,
      'Plt. maj. Florin Diaconu',
      'anexa_1_gestionar',
      'Gestionar materiale cazarmare',
      wCaz,
      'CG-2025-008',
      '2025-01-15',
      5400,
      1,
      5400,
      3780,
      'CEC Bank Iași',
      'in_constituire',
      'Reținere lunară 1/10 din solda netă (M.25/2012)'
    );

    // Propunere declasare / casare (M.92/2013 & M.207/2021)
    if (prodIdsBySku['TEH-GEN-35']) {
      db.prepare(
        `INSERT INTO disposal_proposals
         (proposal_no, proposal_type, product_id, serial_unit_id, warehouse_id, quantity, unit_price, reason,
          inventory_id, inventory_approved_date, proposal_deadline, approval_level, legal_opinion_no, cfp_visa_no, status, created_by)
         VALUES ('PROP-2026-01', 'scoatere_functiune', ?, ?, ?, 1, 4650, ?, ?, ?, ?, 'comandant_um', 'AV-JUR-19/2026', 'CFP-88/2026', 'avizat_cfp_juridic', ?)`
      ).run(
        prodIdsBySku['TEH-GEN-35'],
        sGenId,
        wTeh,
        'Durată normală de funcționare depășită (9 ani), bloc motor fisurat, reparație neeconomică (>70% valoarea de înlocuire).',
        invId,
        fmtDate(-5),
        fmtDate(14),
        actorAdminId
      );
    }

    // Dosar diferență / degradare (O.G. 121/1998 & M.64/2024)
    if (prodIdsBySku['INT-LNT-12']) {
      const sampleOffers = JSON.stringify([
        { supplier: 'TacticalGear România SRL', price: 285, date: fmtDate(-3), ref: 'OF-2026-411' },
        { supplier: 'Militaria Equip Iași', price: 290, date: fmtDate(-3), ref: 'OF-2026-118' },
        { supplier: 'Armory Pro Distribution', price: 295, date: fmtDate(-2), ref: 'OF-2026-892' },
      ]);
      db.prepare(
        `INSERT INTO damage_cases
         (case_no, inventory_id, warehouse_id, product_id, discrepancy_type, quantity, accounting_value,
          replacement_value, market_offers_json, responsible_name, manager_explanation, commission_notes, status, created_by)
         VALUES ('DOS-RM-2026-01', ?, ?, ?, 'degradare', 1, 265, 290, ?, 'Sg. maj. Marius Oprea', ?, ?, 'cercetare_administrativa', ?)`
      ).run(
        invId,
        wInt,
        prodIdsBySku['INT-LNT-12'],
        sampleOffers,
        'Lanternă deteriorată în timpul exercițiului nocturn din poligon; solicit evaluarea comisiei.',
        'Comisia de cercetare administrativă verifică împrejurările conform M.64/2024.',
        actorAdminId
      );
    }

    summary.compliance_records = 6;
  })();

  // 11. Înregistrări inițiale de audit pe toate cele 6 niveluri (cu lanț SHA-256 valid)
  const adminRow = db
    .prepare('SELECT id, username, full_name, role FROM users WHERE id = ?')
    .get(actorAdminId) as { id: number; username: string; full_name: string; role: string } | undefined;
  const cmdRow = db
    .prepare("SELECT id, username, full_name, role FROM users WHERE LOWER(username) = 'comandant.um'")
    .get() as { id: number; username: string; full_name: string; role: string } | undefined;
  const contRow = db
    .prepare("SELECT id, username, full_name, role FROM users WHERE LOWER(username) = 'contabil.um'")
    .get() as { id: number; username: string; full_name: string; role: string } | undefined;
  const gestRow = db
    .prepare("SELECT id, username, full_name, role FROM users WHERE LOWER(username) = 'gestionar.um'")
    .get() as { id: number; username: string; full_name: string; role: string } | undefined;
  const verifRow = db
    .prepare("SELECT id, username, full_name, role FROM users WHERE LOWER(username) = 'verificator.um'")
    .get() as { id: number; username: string; full_name: string; role: string } | undefined;

  const seedAuditEvents = [
    {
      level: 'administrare' as const,
      severity: 'info' as const,
      action: 'PLATFORM_CONFIG_INITIALIZED',
      entity_type: 'settings',
      entity_id: 'UM01482',
      entity_label: 'U.M. 01482 Iași',
      summary: 'Inițializare configurație instituțională, pavilioane și antete oficiale M.256/2024 pentru U.M. 01482 Iași.',
      user: adminRow || null,
      details: { buildings: summary.buildings, warehouses: summary.warehouses },
    },
    {
      level: 'securitate' as const,
      severity: 'warning' as const,
      action: 'USER_ROLES_PROVISIONED',
      entity_type: 'user',
      entity_id: String(summary.users_created),
      entity_label: 'Conturi U.M. 01482',
      summary: `Creare și aprobare a ${summary.users_created} conturi nominale cu separare strictă a atribuțiilor (Comandant, Contabil, Gestionar, Verificatori).`,
      user: adminRow || null,
      details: { roles: ['comandant', 'contabil', 'gestionar', 'verificator'] },
    },
    {
      level: 'catalog' as const,
      severity: 'info' as const,
      action: 'CATALOG_PRODUCTS_SEEDED',
      entity_type: 'products',
      entity_id: String(summary.products),
      entity_label: `${summary.products} repere militare`,
      summary: `Înregistrare catalog inițial cu ${summary.products} repere și coduri de bare incrementale UM01482-000001..${String(summary.products).padStart(6, '0')}.`,
      user: gestRow || adminRow || null,
      details: { products_count: summary.products, global_options: summary.global_options },
    },
    {
      level: 'operatii' as const,
      severity: 'info' as const,
      action: 'DOCUMENT_NIR_RECEPTIE',
      entity_type: 'document',
      entity_id: 'NIR-UM01482-2026-001',
      entity_label: 'NIR-UM01482-2026-001',
      summary: 'Recepție inițială și încărcare solduri scriptice în cele 5 gestiuni ale unității (Fișe magazie cod 14-3-8).',
      user: gestRow || adminRow || null,
      details: { stock_levels: summary.stock_levels },
    },
    {
      level: 'gestiune_persoane' as const,
      severity: 'info' as const,
      action: 'NOMINAL_EQUIPMENT_ASSIGNED',
      entity_type: 'persons',
      entity_id: String(summary.persons),
      entity_label: `${summary.persons} cadre militare`,
      summary: `Predare echipamente pe fișe individuale către ${summary.persons} cadre militare (${summary.person_assignments} poziții atribuite) și arondare comisii de verificare.`,
      user: verifRow || adminRow || null,
      details: { persons: summary.persons, assignments: summary.person_assignments, scopes: summary.verifier_scopes },
    },
    {
      level: 'conformitate' as const,
      severity: 'warning' as const,
      action: 'COMPLIANCE_INVENTORY_OZU_198',
      entity_type: 'official_inventory',
      entity_id: 'OZU-198',
      entity_label: 'OZU nr. 198',
      summary: 'Deschidere inventariere anuală prin OZU nr. 198, barare Fișă de magazie și deschidere dosar cercetare administrativă DOS-RM-2026-01 (M.64/2024).',
      user: contRow || adminRow || null,
      details: { ozu: 'OZU nr. 198', disposal_proposal: 'PROP-2026-01', damage_case: 'DOS-RM-2026-01' },
    },
    {
      level: 'conformitate' as const,
      severity: 'critical' as const,
      action: 'DISPOSAL_PROPOSAL_AVIZED',
      entity_type: 'disposal_proposal',
      entity_id: 'PROP-2026-01',
      entity_label: 'PROP-2026-01',
      summary: 'Avizare juridică și CFP pentru propunerea de scoatere din funcțiune PROP-2026-01 (Generator Electric 3.5 kW, amortizat integral conform HG 2139/2004).',
      user: cmdRow || adminRow || null,
      details: { legal_opinion: 'AV-JUR-19/2026', cfp_visa: 'CFP-88/2026' },
    },
  ];

  for (const ev of seedAuditEvents) {
    logAuditEvent({
      ...ev,
      status_code: 200,
    });
  }

  return summary;
}
