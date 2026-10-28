/** One barcode in; product fields for catalogProducts. No crawling. */
export type CatalogRetailerHit = {
  name: string;
  brand?: string;
  quantityLabel?: string;
  categories?: string[];
  imageUrl?: string;
};

export type CatalogRetailer = {
  /** Stable id; add the same value to CATALOG_SOURCES before registering. */
  key: string;
  attribution: string;
  lookup(barcode: string, signal: AbortSignal): Promise<CatalogRetailerHit | null>;
};

export const RETAILER_ADAPTER_MS = 4000;
export const RETAILER_BUDGET_MS = 8000;

/** Empty until a portal is allowed (no key, no login, robots permit). */
export const RETAILERS: CatalogRetailer[] = [];

export type RetailerLookupResult = {
  retailer: CatalogRetailer;
  hit: CatalogRetailerHit;
};

/**
 * First adapter that returns a name wins. Per-adapter and shared budget aborts
 * skip to the next; thrown errors are ignored. No retries.
 */
export async function runRetailerLookups(
  retailers: CatalogRetailer[],
  barcode: string,
  opts?: { perAdapterMs?: number; budgetMs?: number },
): Promise<RetailerLookupResult | null> {
  if (!retailers.length) return null;

  const perAdapterMs = opts?.perAdapterMs ?? RETAILER_ADAPTER_MS;
  const budgetMs = opts?.budgetMs ?? RETAILER_BUDGET_MS;
  const budget = AbortSignal.timeout(budgetMs);

  for (const retailer of retailers) {
    if (budget.aborted) return null;
    try {
      const signal = AbortSignal.any([budget, AbortSignal.timeout(perAdapterMs)]);
      const hit = await retailer.lookup(barcode, signal);
      if (hit?.name) return { retailer, hit };
    } catch {
      /* timeout / network / parse — try next */
    }
  }
  return null;
}
