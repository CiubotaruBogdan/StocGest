import { db, getSetting } from '../db/database';

export type BarcodeFormat = 'CODE128' | 'EAN13' | 'CODE39' | 'QR';

export function computeEan13CheckDigit(first12Digits: string): string {
  const digits = first12Digits.replace(/\D/g, '').slice(0, 12).padStart(12, '0');
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const n = parseInt(digits[i], 10);
    sum += i % 2 === 0 ? n : n * 3;
  }
  const mod = sum % 10;
  return String(mod === 0 ? 0 : 10 - mod);
}

export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  return computeEan13CheckDigit(code.slice(0, 12)) === code[12];
}

function formatSequentialBarcode(
  seq: number,
  format: BarcodeFormat,
  prefix: string,
  eanPrefix: string
): string {
  if (format === 'EAN13') {
    const seq9 = String(seq).padStart(9, '0').slice(-9);
    const base12 = `${eanPrefix}${seq9}`;
    return `${base12}${computeEan13CheckDigit(base12)}`;
  }
  const seq6 = String(seq).padStart(6, '0');
  if (format === 'QR') {
    return `${prefix}-QR-${seq6}`;
  }
  // Both CODE128 and CODE39 use clean incremental institutional codes: INST-000001, INST-000002...
  return `${prefix}-${seq6}`;
}

function getCleanPrefixes(customPrefix?: string): { prefix: string; eanPrefix: string } {
  const prefix =
    (customPrefix || getSetting('barcode_prefix', 'INST'))
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8) || 'INST';
  const eanPrefix = (
    getSetting('ean13_prefix', '200')
      .replace(/\D/g, '')
      .slice(0, 3) || '200'
  ).padEnd(3, '0');
  return { prefix, eanPrefix };
}

function getCurrentSequence(): number {
  const raw = parseInt(getSetting('barcode_next_sequence', '1'), 10);
  return Number.isFinite(raw) && raw >= 1 ? raw : 1;
}

function setNextSequence(nextSeq: number): void {
  db.prepare(
    `INSERT INTO institution_settings (key, value)
     VALUES ('barcode_next_sequence', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(String(Math.max(1, Math.floor(nextSeq))));
}

/**
 * Preview the next incremental barcode without consuming/advancing the counter.
 */
export function peekNextBarcode(
  format: BarcodeFormat = 'CODE128',
  customPrefix?: string
): { barcode: string; sequence: number } {
  const { prefix, eanPrefix } = getCleanPrefixes(customPrefix);
  const checkStmt = db.prepare('SELECT id FROM products WHERE barcode = ?');
  let seq = getCurrentSequence();

  for (let i = 0; i < 10000; i++) {
    const candidate = formatSequentialBarcode(seq, format, prefix, eanPrefix);
    if (!checkStmt.get(candidate)) {
      return { barcode: candidate, sequence: seq };
    }
    seq++;
  }
  return { barcode: formatSequentialBarcode(seq, format, prefix, eanPrefix), sequence: seq };
}

/**
 * Atomically generate the next incremental barcode and persist the incremented counter in SQLite.
 */
export function generateUniqueBarcode(
  format: BarcodeFormat = 'CODE128',
  customPrefix?: string
): { barcode: string; sequence: number } {
  const tx = db.transaction(() => {
    const { barcode, sequence } = peekNextBarcode(format, customPrefix);
    setNextSequence(sequence + 1);
    return { barcode, sequence };
  });
  return tx();
}

/**
 * If a product is saved manually with a sequential barcode >= current sequence,
 * bump barcode_next_sequence past it so subsequent generated codes stay strictly incremental.
 */
export function syncSequenceFromBarcode(barcode: string, format: BarcodeFormat): void {
  const current = getCurrentSequence();
  let extracted: number | null = null;

  if (format === 'EAN13' && /^\d{13}$/.test(barcode)) {
    const eanPrefix = getCleanPrefixes().eanPrefix;
    if (barcode.startsWith(eanPrefix)) {
      extracted = parseInt(barcode.slice(3, 12), 10);
    }
  } else {
    const match = barcode.match(/-(\d{1,9})$/);
    if (match) {
      extracted = parseInt(match[1], 10);
    }
  }

  if (extracted !== null && Number.isFinite(extracted) && extracted >= current) {
    setNextSequence(extracted + 1);
  }
}
