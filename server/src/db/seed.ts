import bcrypt from 'bcryptjs';
import { db } from './database';
import { config } from '../config';

export function seedInitialData(): void {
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
        'Administrator Sistem',
        'Serviciul IT & Administrare',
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
        'utilizator',
        'utilizator',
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
        'utilizator',
        'gestionar',
        'pending',
        null
      );
    });
    txUsers();
  }

  if (!config.seedDemoData) return;

  const warehouseCount = (db.prepare('SELECT COUNT(*) as c FROM warehouses').get() as { c: number }).c;
  if (warehouseCount > 0) return;

  const adminUser = db.prepare("SELECT id FROM users WHERE username = 'admin'").get() as { id: number } | undefined;
  const adminId = adminUser?.id ?? 1;

  const tx = db.transaction(() => {
    // 1. Gestiuni instituționale
    const insertWarehouse = db.prepare(`
      INSERT INTO warehouses (code, name, location, manager_name, description)
      VALUES (?, ?, ?, ?, ?)
    `);

    const wCentral = insertWarehouse.run(
      'G-01',
      'Magazie Centrală',
      'Corp A — Subsol, Camera S04',
      'Andrei Popescu',
      'Gestiunea principală pentru recepția și stocarea materialelor instituției'
    ).lastInsertRowid as number;

    const wIT = insertWarehouse.run(
      'G-02',
      'Gestiune IT & Echipamente',
      'Corp B — Etaj 1, Camera 108',
      'Mihai Georgescu',
      'Stații de lucru, imprimante, tonere, periferice și echipamente de rețea'
    ).lastInsertRowid as number;

    const wBirotica = insertWarehouse.run(
      'G-03',
      'Birotică & Papetărie',
      'Corp A — Parter, Camera P12',
      'Ioana Marinescu',
      'Consumabile de birou, hârtie xerox, dosare, registre și articole papetărie'
    ).lastInsertRowid as number;

    const wTehnic = insertWarehouse.run(
      'G-04',
      'Întreținere & Tehnic',
      'Anexa Tehnică — Depozit D2',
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
          { wh: wCentral, qty: 120, min: 30, shelf: 'Raft A1 — Nivel 1' },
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
          { wh: wCentral, qty: 8, min: 4, shelf: 'Raft C2 — Nivel 2' },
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
          { wh: wIT, qty: 6, min: 2, shelf: 'Seif IT — Raft S1' },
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
          { wh: wCentral, qty: 85, min: 25, shelf: 'Raft A3 — Nivel 3' },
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
          { wh: wTehnic, qty: 10, min: 5, shelf: 'Zona PSI — Zona 1' },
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
          { wh: wTehnic, qty: 42, min: 15, shelf: 'Raft E2 — Electrice' },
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
