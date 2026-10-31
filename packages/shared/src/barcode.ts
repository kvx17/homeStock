/** Normalize and validate retail barcodes (EAN-8/13, UPC-A). */

export function normalizeBarcode(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[\s-]/g, '').replace(/[^0-9]/g, '');
  if (!digits) return null;
  let code = digits;
  if (code.length === 12) code = `0${code}`;
  if (code.length === 8 || code.length === 13) {
    return isValidEanChecksum(code) ? code : null;
  }
  if (code.length >= 8 && code.length <= 14) {
    return code;
  }
  return null;
}

/**
 * Digits-only barcode for remote catalog lookup.
 * Skips checksum so typed codes still query APIs when the check digit is wrong/missing.
 */
export function coerceBarcode(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[\s-]/g, '').replace(/[^0-9]/g, '');
  if (!digits) return null;
  let code = digits;
  if (code.length === 12) code = `0${code}`;
  if (code.length >= 8 && code.length <= 14) return code;
  return null;
}

export function isValidEanChecksum(code: string): boolean {
  if (!/^\d+$/.test(code) || (code.length !== 8 && code.length !== 13)) {
    return false;
  }
  const digits = code.split('').map(Number);
  const check = digits.pop()!;
  let sum = 0;
  const rev = [...digits].reverse();
  for (let i = 0; i < rev.length; i++) {
    sum += rev[i]! * (i % 2 === 0 ? 3 : 1);
  }
  const expected = (10 - (sum % 10)) % 10;
  return expected === check;
}

export function looksLikeBarcode(q: string): boolean {
  const digits = q.replace(/[\s-]/g, '');
  return /^\d{8,14}$/.test(digits);
}
