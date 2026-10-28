import { describe, expect, it } from 'vitest';
import {
  RETAILERS,
  runRetailerLookups,
  type CatalogRetailer,
  type CatalogRetailerHit,
} from './retailer';

function fake(
  key: string,
  impl: (barcode: string, signal: AbortSignal) => Promise<CatalogRetailerHit | null>,
): CatalogRetailer {
  return {
    key,
    attribution: `Data from ${key}`,
    lookup: impl,
  };
}

describe('runRetailerLookups', () => {
  it('ships an empty registry', () => {
    expect(RETAILERS).toEqual([]);
  });

  it('returns null when every adapter misses', async () => {
    const retailers = [
      fake('a', async () => null),
      fake('b', async () => null),
    ];
    await expect(runRetailerLookups(retailers, '5901234123457')).resolves.toBeNull();
  });

  it('returns the first hit and skips earlier misses', async () => {
    const retailers = [
      fake('miss', async () => null),
      fake('hit', async () => ({ name: 'Test milk 1 l', brand: 'Test' })),
      fake('later', async () => ({ name: 'Should not win' })),
    ];
    const result = await runRetailerLookups(retailers, '5901234123457');
    expect(result).toEqual({
      retailer: retailers[1],
      hit: { name: 'Test milk 1 l', brand: 'Test' },
    });
  });

  it('skips adapters that throw and continues', async () => {
    const retailers = [
      fake('boom', async () => {
        throw new Error('network');
      }),
      fake('ok', async () => ({ name: 'After error' })),
    ];
    const result = await runRetailerLookups(retailers, '5901234123457');
    expect(result?.hit.name).toBe('After error');
    expect(result?.retailer.key).toBe('ok');
  });

  it('aborts a hung adapter with the shared budget', async () => {
    const retailers = [
      fake(
        'hang',
        (_barcode, signal) =>
          new Promise((_resolve, reject) => {
            const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
            if (signal.aborted) {
              onAbort();
              return;
            }
            signal.addEventListener('abort', onAbort, { once: true });
          }),
      ),
      fake('never', async () => ({ name: 'Too late' })),
    ];
    const started = Date.now();
    // per-adapter limit is longer than the budget so the shared signal fires first
    // and the next adapter is never tried.
    const result = await runRetailerLookups(retailers, '5901234123457', {
      perAdapterMs: 500,
      budgetMs: 80,
    });
    expect(result).toBeNull();
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('ignores hits without a name', async () => {
    const retailers = [
      fake('empty', async () => ({ name: '' }) as CatalogRetailerHit),
      fake('ok', async () => ({ name: 'Named' })),
    ];
    const result = await runRetailerLookups(retailers, '5901234123457');
    expect(result?.hit.name).toBe('Named');
  });
});
