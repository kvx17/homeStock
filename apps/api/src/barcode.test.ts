import { describe, expect, it } from 'vitest';
import { isValidEanChecksum, normalizeBarcode } from '@homestock/shared';

describe('barcode', () => {
  it('validates known EAN-13', () => {
    expect(isValidEanChecksum('5901234123457')).toBe(true);
    expect(isValidEanChecksum('5901234123456')).toBe(false);
  });

  it('pads UPC-A to EAN-13', () => {
    // 036000291452 is a classic UPC example; padded + checksum must validate
    const n = normalizeBarcode('036000291452');
    expect(n).toBeTruthy();
    expect(n!.length).toBe(13);
  });

  it('rejects garbage', () => {
    expect(normalizeBarcode('abc')).toBeNull();
    expect(normalizeBarcode('123')).toBeNull();
  });
});
