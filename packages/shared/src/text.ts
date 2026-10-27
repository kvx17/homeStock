/** Diacritic-fold + lowercase for searchText fields. */

const COMBINING = /[\u0300-\u036f]/g;

export function foldDiacritics(input: string): string {
  return input.normalize('NFD').replace(COMBINING, '').toLowerCase().trim();
}

export function buildSearchText(...parts: Array<string | null | undefined>): string {
  return foldDiacritics(parts.filter(Boolean).join(' '));
}

export function generatePublicCode(length = 10): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}
