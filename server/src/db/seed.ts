import bcrypt from 'bcryptjs';
import { db } from './database';
import { config } from '../config';

export function seedInitialData(): void {
  // When SEED_DEMO_DATA=false (fresh production install), leave database clean so the Platform Installer Walkthrough runs automatically
  if (!config.seedDemoData) return;

  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;

  if (userCount === 0) {
    const adminHash = bcrypt.hashSync('admin123', 10);
    const gestHash = bcrypt.hashSync('gest123', 10);
    const userHash = bcrypt.hashSync('user123', 10);
    const pendingHash = bcrypt.hashSync('parola123', 10);

    const insertUser = db.prepare(`
      INSERT INTO users (username, email, full_name, department, password_hash, role, requested_role, status, approved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const txUsers = db.transaction(() => {
      insertUser.run(
        'admin',
        'admin@institutie.local',
        'Administrator sistem',
        'Serviciul IT și administrare',
        adminHash,
        'administrator',
        'administrator',
        'approved',
        new Date().toISOString()
      );
      insertUser.run(
        'gestionar',
        'gestionar@institutie.local',
        'Andrei Popescu',
        'Serviciul Aprovizionare & Gestiune',
        gestHash,
        'gestionar',
        'gestionar',
        'approved',
        new Date().toISOString()
      );
      insertUser.run(
        'utilizator',
        'utilizator@institutie.local',
        'Elena Dumitrescu',
        'Secretariat General',
        userHash,
        'administrator_cladire',
        'administrator_cladire',
        'approved',
        new Date().toISOString()
      );
      // Sample pending registration so the Admin immediately sees the approval workflow
      insertUser.run(
        'maria.ionescu',
        'maria.ionescu@institutie.local',
        'Maria Ionescu',
        'Direcția Economică',
        pendingHash,
        'administrator_cladire',
        'gestionar',
        'pending',
        null
      );
    });
    txUsers();
  }

  // Ensure demo buildings (Pavilioane) & warehouse types (Tipuri de gestiuni) exist
  const buildingCount = (db.prepare('SELECT COUNT(*) as c FROM buildings').get() as { c: number }).c;
  if (buildingCount === 0) {
    const insB = db.prepare(`
      INSERT INTO buildings (code, name, address, floors, manager_name, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    db.transaction(() => {
      insB.run('CORP-A', 'Pavilion A · Administrativ & Birouri', 'Str. Administrației nr. 1, Sector 1, București', 'S+P+2', 'Andrei Popescu', 'Sediu principal, secretariat, birotică și magazie centrală');
      insB.run('CORP-B', 'Pavilion B · IT & Laboratoare', 'Str. Administrației nr. 1, Curtea interioară', 'P+2', 'Mihai Georgescu', 'Servere, infrastructură IT, laboratoare și servicii tehnice');
      insB.run('ANEXA-T', 'Anexa Tehnică & Depozite', 'Str. Administrației nr. 3 (Acces auto)', 'P', 'Vasile Stoica', 'Depozit materiale întreținere, piese și echipamente PSI');
    })();
  }

  const wtCount = (db.prepare('SELECT COUNT(*) as c FROM warehouse_types').get() as { c: number }).c;
  if (wtCount === 0) {
    const insWT = db.prepare(`
      INSERT INTO warehouse_types (code, name, color_theme, description, sort_order)
      VALUES (?, ?, ?, ?, ?)
    `);
    db.transaction(() => {
      insWT.run('MAGAZIE', 'Magazie centrală & materiale', 'mint', 'Recepție generală, stocuri de bază și materiale curente', 1);
      insWT.run('IT_ECHIP', 'IT, Echipamente & Mijloace fixe', 'sky', 'Laptopuri, stații de lucru, imprimante, rețelistică și tonere', 2);
      insWT.run('CONSUMABILE', 'Birotică & Consumabile', 'lavender', 'Papetărie, hârtie xerox, dosare, registre și articole birou', 3);
      insWT.run('TEHNIC_PSI', 'Întreținere, Tehnic & PSI', 'peach', 'Piese de schimb, electrice, sanitare și dotări PSI', 4);
    })();
  }

  const bA = (db.prepare("SELECT id FROM buildings WHERE code = 'CORP-A'").get() as { id: number } | undefined)?.id ?? null;
  const bB = (db.prepare("SELECT id FROM buildings WHERE code = 'CORP-B'").get() as { id: number } | undefined)?.id ?? null;
  const bAnexa = (db.prepare("SELECT id FROM buildings WHERE code = 'ANEXA-T'").get() as { id: number } | undefined)?.id ?? null;
  const wtMag = (db.prepare("SELECT id FROM warehouse_types WHERE code = 'MAGAZIE'").get() as { id: number } | undefined)?.id ?? null;
  const wtIT = (db.prepare("SELECT id FROM warehouse_types WHERE code = 'IT_ECHIP'").get() as { id: number } | undefined)?.id ?? null;
  const wtCons = (db.prepare("SELECT id FROM warehouse_types WHERE code = 'CONSUMABILE'").get() as { id: number } | undefined)?.id ?? null;
  const wtTeh = (db.prepare("SELECT id FROM warehouse_types WHERE code = 'TEHNIC_PSI'").get() as { id: number } | undefined)?.id ?? null;

  const warehouseCount = (db.prepare('SELECT COUNT(*) as c FROM warehouses').get() as { c: number }).c;
  const adminUser = db.prepare("SELECT id FROM users WHERE username = 'admin'").get() as { id: number } | undefined;
  const adminId = adminUser?.id ?? 1;

  if (warehouseCount === 0) {
  const tx = db.transaction(() => {
    // 1. Gestiuni instituționale
    const insertWarehouse = db.prepare(`
      INSERT INTO warehouses (code, name, location, building_id, warehouse_type_id, room_location, manager_name, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const wCentral = insertWarehouse.run(
      'G-01',
      'Magazie Centrală',
      'Corp A · Subsol, Camera S04',
      bA,
      wtMag,
      'Subsol, Camera S04',
      'Andrei Popescu',
      'Gestiunea principală pentru recepția și stocarea materialelor instituției'
    ).lastInsertRowid as number;

    const wIT = insertWarehouse.run(
      'G-02',
      'Gestiune IT & Echipamente',
      'Corp B · Etaj 1, Camera 108',
      bB,
      wtIT,
      'Etaj 1, Camera 108',
      'Mihai Georgescu',
      'Stații de lucru, imprimante, tonere, periferice și echipamente de rețea'
    ).lastInsertRowid as number;

    const wBirotica = insertWarehouse.run(
      'G-03',
      'Birotică & Papetărie',
      'Corp A · Parter, Camera P12',
      bA,
      wtCons,
      'Parter, Camera P12',
      'Ioana Marinescu',
      'Consumabile de birou, hârtie xerox, dosare, registre și articole papetărie'
    ).lastInsertRowid as number;

    const wTehnic = insertWarehouse.run(
      'G-04',
      'Întreținere & Tehnic',
      'Anexa Tehnică · Depozit D2',
      bAnexa,
      wtTeh,
      'Depozit D2',
      'Vasile Stoica',
      'Piese de schimb, materiale electrice, sanitare și echipamente PSI'
    ).lastInsertRowid as number;

    // 2. Opțiuni Generale Customizabile (aplicabile produselor)
    const insertOption = db.prepare(`
      INSERT INTO global_options (code, name, field_type, options_json, unit, default_value, is_required, show_in_table, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const optCategorie = insertOption.run(
      'categorie',
      'Categorie',
      'select',
      JSON.stringify(['IT & Echipamente', 'Birotică & Papetărie', 'Consumabile imprimare', 'Întreținere & PSI', 'Mobilier & Inventar']),
      '',
      'Birotică & Papetărie',
      1,
      1,
      1
    ).lastInsertRowid as number;

    const optProducator = insertOption.run(
      'producator',
      'Producător / Marcă',
      'text',
      '[]',
      '',
      '',
      0,
      1,
      2
    ).lastInsertRowid as number;

    const optStare = insertOption.run(
      'stare_bun',
      'Stare bun',
      'select',
      JSON.stringify(['Nou', 'Bună (Uzură redusă)', 'Necesită verificare', 'Propus casare']),
      '',
      'Nou',
      1,
      1,
      3
    ).lastInsertRowid as number;

    const optFinantare = insertOption.run(
      'sursa_finantare',
      'Sursă finanțare',
      'select',
      JSON.stringify(['Buget local / stat', 'Venituri proprii', 'Fonduri europene', 'Donație / Sponsorizare']),
      '',
      'Buget local / stat',
      0,
      0,
      4
    ).lastInsertRowid as number;

    const optGarantie = insertOption.run(
      'garantie_luni',
      'Garanție',
      'number',
      '[]',
      'luni',
      '12',
      0,
      0,
      5
    ).lastInsertRowid as number;

    const optRevizie = insertOption.run(
      'necesita_revizie',
      'Necesită verificare periodică',
      'boolean',
      '[]',
      '',
      'false',
      0,
      0,
      6
    ).lastInsertRowid as number;

    // 3. Produse cu coduri de bare + opțiuni globale + opțiuni custom / produs
    const insertProduct = db.prepare(`
      INSERT INTO products (barcode, barcode_format, sku, name, description, unit, unit_price, currency, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'RON', ?)
    `);
    const insertGlobalVal = db.prepare(`
      INSERT INTO product_global_option_values (product_id, option_id, value) VALUES (?, ?, ?)
    `);
    const insertCustomOpt = db.prepare(`
      INSERT INTO product_custom_options (product_id, option_key, option_value, option_unit, sort_order) VALUES (?, ?, ?, ?, ?)
    `);
    const insertStock = db.prepare(`
      INSERT INTO stock_levels (product_id, warehouse_id, quantity, min_quantity, shelf_location) VALUES (?, ?, ?, ?, ?)
    `);
    const insertMove = db.prepare(`
      INSERT INTO stock_movements (movement_type, product_id, from_warehouse_id, to_warehouse_id, quantity, previous_quantity, new_quantity, unit_price, document_no, notes, user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const demoProducts = [
      {
        barcode: '2001000000018',
        format: 'EAN13',
        sku: 'PAP-A4-80',
        name: 'Hârtie Copier A4 80g/mp (500 coli/top)',
        description: 'Hârtie albă multifuncțională pentru imprimante laser și copiatoare, clasa A.',
        unit: 'top',
        price: 24.5,
        globals: {
          [optCategorie]: 'Birotică & Papetărie',
          [optProducator]: 'Navigator',
          [optStare]: 'Nou',
          [optFinantare]: 'Buget local / stat',
          [optGarantie]: '0',
          [optRevizie]: 'false',
        },
        customs: [
          { key: 'Format', val: 'A4 (210x297)', unit: 'mm' },
          { key: 'Gramaj', val: '80', unit: 'g/mp' },
          { key: 'Ambalare bax', val: '5', unit: 'topuri/cutie' },
        ],
        stocks: [
          { wh: wCentral, qty: 120, min: 30, shelf: 'Raft A1 · Nivel 1' },
          { wh: wBirotica, qty: 35, min: 15, shelf: 'Dulap B2' },
        ],
      },
      {
        barcode: 'INST-IT-000101',
        format: 'CODE128',
        sku: 'IT-TNR-59A',
        name: 'Toner LaserJet Negru CF259A',
        description: 'Cartuș toner original negru, capacitate standard 3.000 pagini.',
        unit: 'buc',
        price: 420.0,
        globals: {
          [optCategorie]: 'Consumabile imprimare',
          [optProducator]: 'HP',
          [optStare]: 'Nou',
          [optFinantare]: 'Buget local / stat',
          [optGarantie]: '12',
          [optRevizie]: 'false',
        },
        customs: [
          { key: 'Compatibilitate imprimante', val: 'HP LaserJet Pro M404 / M428', unit: '' },
          { key: 'Capacitate estimată', val: '3000', unit: 'pagini' },
          { key: 'Culoare', val: 'Negru (Black)', unit: '' },
        ],
        stocks: [
          { wh: wIT, qty: 4, min: 6, shelf: 'Raft IT-03' },
          { wh: wCentral, qty: 8, min: 4, shelf: 'Raft C2 · Nivel 2' },
        ],
      },
      {
        barcode: 'INST-IT-000205',
        format: 'CODE128',
        sku: 'IT-LTP-15',
        name: 'Laptop Business 15.6" i5 / 16GB / 512GB SSD',
        description: 'Stație mobilă de lucru pentru activități administrative și teren.',
        unit: 'buc',
        price: 3450.0,
        globals: {
          [optCategorie]: 'IT & Echipamente',
          [optProducator]: 'Lenovo',
          [optStare]: 'Nou',
          [optFinantare]: 'Fonduri europene',
          [optGarantie]: '36',
          [optRevizie]: 'true',
        },
        customs: [
          { key: 'Procesor', val: 'Intel Core i5-1335U', unit: '' },
          { key: 'Memorie RAM', val: '16', unit: 'GB DDR4' },
          { key: 'Stocare', val: '512', unit: 'GB NVMe SSD' },
          { key: 'Sistem operare', val: 'Windows 11 Pro', unit: '' },
        ],
        stocks: [
          { wh: wIT, qty: 6, min: 2, shelf: 'Seif IT · Raft S1' },
        ],
      },
      {
        barcode: '2001000000049',
        format: 'EAN13',
        sku: 'PAP-BIB-75',
        name: 'Biblioraft PVC A4 cotor 75mm Albastru',
        description: 'Biblioraft rezistent cu mecanism metalic și buzunar etichetă pe cotor.',
        unit: 'buc',
        price: 11.8,
        globals: {
          [optCategorie]: 'Birotică & Papetărie',
          [optProducator]: 'Esselte',
          [optStare]: 'Nou',
          [optFinantare]: 'Buget local / stat',
          [optGarantie]: '0',
          [optRevizie]: 'false',
        },
        customs: [
          { key: 'Lățime cotor', val: '75', unit: 'mm' },
          { key: 'Culoare', val: 'Albastru instituțional', unit: '' },
        ],
        stocks: [
          { wh: wBirotica, qty: 14, min: 20, shelf: 'Raft P4' },
          { wh: wCentral, qty: 85, min: 25, shelf: 'Raft A3 · Nivel 3' },
        ],
      },
      {
        barcode: 'INST-PSI-00012',
        format: 'CODE128',
        sku: 'PSI-STG-P6',
        name: 'Stingător Portabil cu Pulbere P6 (6 kg)',
        description: 'Stingător certificat CE pentru incendii clasele A, B, C, dotare obligatorie PSI.',
        unit: 'buc',
        price: 165.0,
        globals: {
          [optCategorie]: 'Întreținere & PSI',
          [optProducator]: 'EuroSting',
          [optStare]: 'Nou',
          [optFinantare]: 'Venituri proprii',
          [optGarantie]: '24',
          [optRevizie]: 'true',
        },
        customs: [
          { key: 'Agent stingere', val: 'Pulbere ABC 40%', unit: '' },
          { key: 'Greutate încărcătură', val: '6', unit: 'kg' },
          { key: 'Interval verificare ISCIR', val: '12', unit: 'luni' },
        ],
        stocks: [
          { wh: wTehnic, qty: 10, min: 5, shelf: 'Zona PSI · Zona 1' },
          { wh: wCentral, qty: 3, min: 4, shelf: 'Hol Acces S04' },
        ],
      },
      {
        barcode: 'INST-TEH-00410',
        format: 'CODE39',
        sku: 'TEH-LED-18W',
        name: 'Tub LED T8 120cm 18W Lumină Neutră 4000K',
        description: 'Corp iluminat LED economic pentru birouri și holuri instituționale.',
        unit: 'buc',
        price: 19.9,
        globals: {
          [optCategorie]: 'Întreținere & PSI',
          [optProducator]: 'Philips',
          [optStare]: 'Nou',
          [optFinantare]: 'Buget local / stat',
          [optGarantie]: '24',
          [optRevizie]: 'false',
        },
        customs: [
          { key: 'Putere nominală', val: '18', unit: 'W' },
          { key: 'Flux luminos', val: '1800', unit: 'lm' },
          { key: 'Temperatură culoare', val: '4000', unit: 'K' },
        ],
        stocks: [
          { wh: wTehnic, qty: 42, min: 15, shelf: 'Raft E2 · Electrice' },
        ],
      },
    ];

    let docIndex = 1;
    for (const p of demoProducts) {
      const prodId = insertProduct.run(
        p.barcode,
        p.format,
        p.sku,
        p.name,
        p.description,
        p.unit,
        p.price,
        adminId
      ).lastInsertRowid as number;

      for (const [optIdStr, val] of Object.entries(p.globals)) {
        insertGlobalVal.run(prodId, Number(optIdStr), val);
      }

      p.customs.forEach((c, idx) => {
        insertCustomOpt.run(prodId, c.key, c.val, c.unit, idx);
      });

      for (const s of p.stocks) {
        insertStock.run(prodId, s.wh, s.qty, s.min, s.shelf);
        insertMove.run(
          'IN',
          prodId,
          null,
          s.wh,
          s.qty,
          0,
          s.qty,
          p.price,
          `NIR-2026-${String(docIndex++).padStart(3, '0')}`,
          'Recepție inițială în gestiune',
          adminId
        );
      }
    }
  });

  tx();
  }

  // 4. Persoane și bunuri demonstrative în gestiune personală (inventar pe persoană)
  const personCount = (db.prepare('SELECT COUNT(*) as c FROM persons').get() as { c: number }).c;
  if (personCount === 0) {
    const pLaptop = db.prepare("SELECT id FROM products WHERE sku = 'IT-LTP-15'").get() as { id: number } | undefined;
    const pHartie = db.prepare("SELECT id FROM products WHERE sku = 'PAP-A4-80'").get() as { id: number } | undefined;
    const pBib = db.prepare("SELECT id FROM products WHERE sku = 'PAP-BIB-75'").get() as { id: number } | undefined;
    const pSting = db.prepare("SELECT id FROM products WHERE sku = 'PSI-STG-P6'").get() as { id: number } | undefined;
    const pToner = db.prepare("SELECT id FROM products WHERE sku = 'IT-TNR-59A'").get() as { id: number } | undefined;

    const wIT = db.prepare("SELECT id FROM warehouses WHERE code = 'G-02'").get() as { id: number } | undefined;
    const wBirotica = db.prepare("SELECT id FROM warehouses WHERE code = 'G-03'").get() as { id: number } | undefined;
    const wTehnic = db.prepare("SELECT id FROM warehouses WHERE code = 'G-04'").get() as { id: number } | undefined;

    const txPersons = db.transaction(() => {
      const insertPerson = db.prepare(`
        INSERT INTO persons (employee_code, full_name, department, job_title, room_location, phone, email, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertAssign = db.prepare(`
        INSERT INTO person_assignments (person_id, product_id, warehouse_id, quantity, inventory_number, condition_status, document_no, notes, status, assigned_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
      `);

      const per1 = insertPerson.run(
        'ANG-001',
        'Andrei Popescu',
        'Serviciul Aprovizionare & Gestiune',
        'Șef Serviciu / Gestionar',
        'Corp A · Parter, Cam. P08',
        '021-310-1101',
        'andrei.popescu@institutie.local',
        'Responsabil inventar logistic și recepții'
      ).lastInsertRowid as number;

      const per2 = insertPerson.run(
        'ANG-002',
        'Elena Dumitrescu',
        'Secretariat General',
        'Consilier Principal',
        'Corp A · Etaj 1, Cam. 102',
        '021-310-1102',
        'elena.dumitrescu@institutie.local',
        'Dotare birou secretariat și arhivare'
      ).lastInsertRowid as number;

      const per3 = insertPerson.run(
        'ANG-003',
        'Mihai Georgescu',
        'Serviciul IT & Digitalizare',
        'Inginer Sistem',
        'Corp B · Etaj 1, Cam. 108',
        '021-310-1108',
        'mihai.georgescu@institutie.local',
        'Echipamente administrare infrastructură'
      ).lastInsertRowid as number;

      if (pLaptop && wIT) {
        insertAssign.run(per1, pLaptop.id, wIT.id, 1, 'INV-IT-001', 'Nou', 'PV-2026-001', 'Laptop serviciu cu încărcător și geantă', adminId);
        insertAssign.run(per3, pLaptop.id, wIT.id, 1, 'INV-IT-002', 'Bună', 'PV-2026-003', 'Stație mobilă administrare servere', adminId);
      }
      if (pSting && wTehnic) {
        insertAssign.run(per1, pSting.id, wTehnic.id, 1, 'INV-PSI-014', 'Nou', 'PV-2026-001', 'Dotare PSI birou P08', adminId);
      }
      if (pBib && wBirotica) {
        insertAssign.run(per1, pBib.id, wBirotica.id, 2, '', 'Nou', 'PV-2026-001', 'Dosare inventar anual', adminId);
        insertAssign.run(per2, pBib.id, wBirotica.id, 3, '', 'Nou', 'PV-2026-002', 'Arhivare corespondență secretariat', adminId);
      }
      if (pHartie && wBirotica) {
        insertAssign.run(per2, pHartie.id, wBirotica.id, 2, '', 'Nou', 'PV-2026-002', 'Consum curent registratură', adminId);
      }
      if (pToner && wIT) {
        insertAssign.run(per2, pToner.id, wIT.id, 1, '', 'Nou', 'PV-2026-002', 'Rezervă imprimantă Secretariat', adminId);
        insertAssign.run(per3, pToner.id, wIT.id, 1, '', 'Nou', 'PV-2026-003', 'Testare imprimante rețea', adminId);
      }
    });
    txPersons();
  }

  // 5. Cont demo Verificator (Comisie inventariere) + arondări inițiale
  const verifierExists = db
    .prepare("SELECT id FROM users WHERE username = 'verificator'")
    .get() as { id: number } | undefined;

  let verifierId = verifierExists?.id;
  if (!verifierId) {
    const verifHash = bcrypt.hashSync('verif123', 10);
    const info = db
      .prepare(
        `INSERT INTO users (username, email, full_name, department, password_hash, role, requested_role, status, approved_by, approved_at)
         VALUES ('verificator', 'verificator@institutie.local', 'Radu Ionescu', 'Comisia de inventariere', ?, 'verificator', 'verificator', 'approved', ?, datetime('now'))`
      )
      .run(verifHash, adminId);
    verifierId = info.lastInsertRowid as number;
  }

  const scopeCount = (
    db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM verifier_person_scopes WHERE user_id = ?) +
          (SELECT COUNT(*) FROM verifier_warehouse_scopes WHERE user_id = ?) as c`
      )
      .get(verifierId, verifierId) as { c: number }
  ).c;

  if (scopeCount === 0 && verifierId) {
    const wIT = db.prepare("SELECT id FROM warehouses WHERE code = 'G-02'").get() as { id: number } | undefined;
    const wBirotica = db.prepare("SELECT id FROM warehouses WHERE code = 'G-03'").get() as { id: number } | undefined;
    const p1 = db.prepare("SELECT id FROM persons WHERE employee_code = 'ANG-001'").get() as { id: number } | undefined;
    const p2 = db.prepare("SELECT id FROM persons WHERE employee_code = 'ANG-002'").get() as { id: number } | undefined;

    if (wIT) {
      db.prepare('INSERT OR IGNORE INTO verifier_warehouse_scopes (user_id, warehouse_id, assigned_by) VALUES (?, ?, ?)').run(verifierId, wIT.id, adminId);
    }
    if (wBirotica) {
      db.prepare('INSERT OR IGNORE INTO verifier_warehouse_scopes (user_id, warehouse_id, assigned_by) VALUES (?, ?, ?)').run(verifierId, wBirotica.id, adminId);
    }
    if (p1) {
      db.prepare('INSERT OR IGNORE INTO verifier_person_scopes (user_id, person_id, assigned_by) VALUES (?, ?, ?)').run(verifierId, p1.id, adminId);
    }
    if (p2) {
      db.prepare('INSERT OR IGNORE INTO verifier_person_scopes (user_id, person_id, assigned_by) VALUES (?, ?, ?)').run(verifierId, p2.id, adminId);
    }
  }

  // Mark demo environment as initialized (Admin can still launch the Installer Walkthrough anytime from Administrare)
  db.prepare(
    "INSERT INTO institution_settings (key, value) VALUES ('setup_completed', 'true') ON CONFLICT(key) DO UPDATE SET value = 'true'"
  ).run();
}
