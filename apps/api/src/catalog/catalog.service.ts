import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { coerceBarcode, normalizeBarcode } from '@homestock/shared';
import { env } from '../config/env';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import type { CatalogProductDoc, CatalogSource } from '../database/types';
import { MediaService } from '../media/media.service';
import { logger } from '../common/logger';
import { RETAILERS, runRetailerLookups, type CatalogRetailerHit } from './retailer';
import {
  catalogAttribution,
  fillMissingCatalogFetch,
  mapOffV2Response,
  mapOpenGtinDbText,
  mapUpcItemDbResponse,
  mergeCatalogFetches,
  type CatalogFetch,
} from './catalog.mappers';

/** Open *Facts family — order: food → products → beauty → pet. */
const OFF_SOURCES: Array<{ source: CatalogSource; base: string }> = [
  { source: 'openfoodfacts', base: 'https://world.openfoodfacts.org' },
  { source: 'openproductsfacts', base: 'https://world.openproductsfacts.org' },
  { source: 'openbeautyfacts', base: 'https://world.openbeautyfacts.org' },
  { source: 'openpetfoodfacts', base: 'https://world.openpetfoodfacts.org' },
];

/** Lightweight hit from Open Food Facts text search (not persisted until lookup/add). */
export type CatalogSearchHit = {
  barcode: string;
  name: string;
  brand?: string;
  quantityLabel?: string;
  nutriScore?: string;
  imageUrl?: string;
  source: 'openfoodfacts';
  attribution: string;
};

const OFF_SEARCH_URL = 'https://search.openfoodfacts.org/search';
const OFF_SEARCH_FIELDS = [
  'code',
  'product_name',
  'product_name_sk',
  'product_name_en',
  'brands',
  'quantity',
  'image_front_small_url',
  'image_front_url',
  'nutriscore_grade',
].join(',');

const UPCITEMDB_LOOKUP = 'https://api.upcitemdb.com/prod/trial/lookup';
const UPCITEMDB_SEARCH = 'https://api.upcitemdb.com/prod/trial/search';
const OPENGTINDB_URL = 'https://opengtindb.org/';
const FETCH_MS = 8000;

/** Skip UPCitemdb until this time after a 429 / daily-cap response. */
let upcitemdbCooldownUntil = 0;

type SourcedFetch = { source: string; fetch: CatalogFetch };

@Injectable()
export class CatalogService {
  constructor(@Inject(MediaService) private readonly media: MediaService) {}

  private c() {
    return cols(getDb());
  }

  private userAgent() {
    return `HomeStock/${env.appVersion} (self-hosted; contact local admin)`;
  }

  /** Full-text food search via Open Food Facts Search-a-licious. */
  async searchFood(query: string, limit = 12): Promise<CatalogSearchHit[]> {
    const q = query.trim();
    if (!q) return [];
    const pageSize = Math.min(Math.max(limit, 1), 24);
    const url =
      `${OFF_SEARCH_URL}?q=${encodeURIComponent(q)}` +
      `&page_size=${pageSize}&page=1&langs=sk,en&fields=${OFF_SEARCH_FIELDS}`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': this.userAgent() },
        signal: AbortSignal.timeout(FETCH_MS),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { hits?: Record<string, unknown>[] };
      const hits: CatalogSearchHit[] = [];
      for (const row of data.hits ?? []) {
        const barcode = normalizeBarcode(String(row.code ?? ''));
        const name =
          (row.product_name_sk as string) ||
          (row.product_name as string) ||
          (row.product_name_en as string);
        if (!barcode || !name) continue;
        const brands = row.brands;
        const brand = Array.isArray(brands)
          ? brands.filter((b) => typeof b === 'string').join(', ') || undefined
          : typeof brands === 'string'
            ? brands
            : undefined;
        const nutri =
          typeof row.nutriscore_grade === 'string' && row.nutriscore_grade !== 'unknown'
            ? row.nutriscore_grade
            : undefined;
        hits.push({
          barcode,
          name,
          brand,
          quantityLabel: typeof row.quantity === 'string' ? row.quantity : undefined,
          nutriScore: nutri,
          imageUrl:
            (row.image_front_small_url as string) ||
            (row.image_front_url as string) ||
            undefined,
          source: 'openfoodfacts',
          attribution: catalogAttribution('openfoodfacts'),
        });
      }
      return hits;
    } catch (err) {
      logger.warn({ err, query: q }, 'Open Food Facts search failed');
      return [];
    }
  }

  /**
   * Lookup by barcode. Queries every free source and merges fields.
   * After a title is known, runs text-search fallbacks to fill gaps.
   * Optional `titleQuery` overrides the search string for fallbacks (manual push).
   */
  async lookup(
    barcodeRaw: string,
    forceRefresh = false,
    titleQuery?: string,
  ): Promise<CatalogProductDoc | null> {
    const barcode = normalizeBarcode(barcodeRaw) ?? coerceBarcode(barcodeRaw);
    if (!barcode) return null;

    const cached = await this.c().catalogProducts.findOne({ barcode });
    if (!forceRefresh && cached) return cached;

    const hits: SourcedFetch[] = [];

    for (const src of OFF_SOURCES) {
      const fetched = await this.fetchFromOff(src.base, barcode, src.source);
      if (fetched) hits.push({ source: src.source, fetch: fetched });
    }

    const upc = await this.fetchFromUpcItemDb(barcode);
    if (upc) hits.push({ source: 'upcitemdb', fetch: upc });

    const gtin = await this.fetchFromOpenGtinDb(barcode);
    if (gtin) hits.push({ source: 'opengtindb', fetch: gtin });

    const retailerHit = await runRetailerLookups(RETAILERS, barcode);
    if (retailerHit) {
      hits.push({
        source: retailerHit.retailer.key,
        fetch: retailerHitToFetch(retailerHit.hit),
      });
    }

    let merged = mergeCatalogFetches(hits);

    // Keep prior cache as a base when remotes miss or only partially fill.
    if (cached) {
      const fromCache: CatalogFetch = {
        name: cached.name,
        brand: cached.brand,
        quantityLabel: cached.quantityLabel,
        description: cached.description,
        ingredientsText: cached.ingredientsText,
        categories: cached.categories ?? [],
        allergens: cached.allergens ?? [],
        nutriments: cached.nutriments,
        nutriScore: cached.nutriScore,
      };
      if (merged) {
        merged = {
          merged: fillMissingCatalogFetch(merged.merged, fromCache),
          sources: [...new Set([...merged.sources, ...(cached.sources ?? [cached.source])])],
          attribution: '',
        };
        merged.attribution = merged.sources.map(catalogAttribution).join(' · ');
      } else {
        merged = {
          merged: fromCache,
          sources: [...new Set(cached.sources ?? [cached.source])],
          attribution: cached.attribution || catalogAttribution(cached.source),
        };
      }
    }

    if (!merged) return null;

    const searchTerm = (titleQuery?.trim() || merged.merged.name || '').trim();
    if (searchTerm) {
      const enriched = await this.enrichFromTitleSearch(merged.merged, searchTerm);
      const sources = [...new Set([...merged.sources, ...enriched.sources])];
      merged = {
        merged: enriched.fetch,
        sources,
        attribution: sources.map(catalogAttribution).join(' · '),
      };
    }

    return this.persist(barcode, merged.merged, merged.sources, merged.attribution);
  }

  /**
   * Re-query all sources for a barcode (and optional title) and merge into cache.
   * Always force-refreshes remote data.
   */
  async queryEnrich(
    barcodeRaw: string,
    titleQuery?: string,
  ): Promise<CatalogProductDoc | null> {
    return this.lookup(barcodeRaw, true, titleQuery);
  }

  private async enrichFromTitleSearch(
    base: CatalogFetch,
    title: string,
  ): Promise<{ fetch: CatalogFetch; sources: string[] }> {
    let current = base;
    const sources: string[] = [];

    // Prefer OFF search hits that match this title closely for missing fields.
    const offHits = await this.searchFood(title, 5);
    for (const hit of offHits) {
      // Same barcode is ideal; otherwise use name match to fill description-ish fields.
      const asFetch: CatalogFetch = {
        name: hit.name,
        brand: hit.brand,
        quantityLabel: hit.quantityLabel,
        categories: [],
        allergens: [],
        nutriScore: hit.nutriScore,
        imageUrl: hit.imageUrl,
      };
      const before = JSON.stringify(current);
      current = fillMissingCatalogFetch(current, asFetch);
      if (JSON.stringify(current) !== before) sources.push('openfoodfacts');
    }

    // OFF CGI search (structured) — useful when Search-a-licious is down.
    const cgi = await this.fetchOffCgiSearch(title);
    if (cgi) {
      const before = JSON.stringify(current);
      current = fillMissingCatalogFetch(current, cgi);
      if (JSON.stringify(current) !== before) sources.push('openfoodfacts');
    }

    const upcSearch = await this.fetchUpcItemDbSearch(title);
    if (upcSearch) {
      const before = JSON.stringify(current);
      current = fillMissingCatalogFetch(current, upcSearch);
      if (JSON.stringify(current) !== before) sources.push('upcitemdb');
    }

    return { fetch: current, sources: [...new Set(sources)] };
  }

  private async persist(
    barcode: string,
    fetched: CatalogFetch,
    sources: string[],
    attribution: string,
  ): Promise<CatalogProductDoc> {
    const now = new Date();
    const existing = await this.c().catalogProducts.findOne({ barcode });
    const id = existing?._id ?? new ObjectId();
    let imageStorageKey = existing?.imageStorageKey;
    if (fetched.imageUrl && !imageStorageKey) {
      imageStorageKey = await this.media.saveRemoteImage(
        new ObjectId('000000000000000000000000'),
        id,
        fetched.imageUrl,
      );
    }

    const primarySource = (sources[0] ?? 'manual_global') as CatalogSource;
    const fields: Omit<CatalogProductDoc, '_id'> = {
      barcode,
      name: fetched.name,
      brand: fetched.brand ?? existing?.brand,
      quantityLabel: fetched.quantityLabel ?? existing?.quantityLabel,
      description: fetched.description ?? existing?.description,
      ingredientsText: fetched.ingredientsText ?? existing?.ingredientsText,
      categories: [
        ...new Set([...(fetched.categories ?? []), ...(existing?.categories ?? [])]),
      ].slice(0, 40),
      allergens: [
        ...new Set([...(fetched.allergens ?? []), ...(existing?.allergens ?? [])]),
      ].slice(0, 40),
      nutriments: fetched.nutriments ?? existing?.nutriments,
      nutriScore: fetched.nutriScore ?? existing?.nutriScore,
      imageStorageKey,
      source: primarySource,
      sources: [...new Set([...(existing?.sources ?? []), ...sources])],
      attribution,
      fetchedAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await this.c().catalogProducts.updateOne(
      { barcode },
      { $set: fields, $setOnInsert: { _id: id } },
      { upsert: true },
    );
    return (await this.c().catalogProducts.findOne({ barcode }))!;
  }

  private async fetchFromOff(
    base: string,
    barcode: string,
    source: CatalogSource,
  ): Promise<CatalogFetch | null> {
    const url = `${base}/api/v2/product/${barcode}.json`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': this.userAgent() },
        signal: AbortSignal.timeout(FETCH_MS),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        status?: string | number;
        product?: Record<string, unknown>;
      };
      return mapOffV2Response(data);
    } catch (err) {
      logger.warn({ err, source, barcode }, 'Catalog fetch failed');
      return null;
    }
  }

  private async fetchOffCgiSearch(query: string): Promise<CatalogFetch | null> {
    const url =
      `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}` +
      `&search_simple=1&action=process&json=1&page_size=1` +
      `&tagtype_0=countries&tag_contains_0=contains&tag_0=slovakia`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': this.userAgent() },
        signal: AbortSignal.timeout(FETCH_MS),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { products?: Record<string, unknown>[] };
      const product = data.products?.[0];
      if (!product) return null;
      return mapOffV2Response({ status: 1, product });
    } catch (err) {
      logger.warn({ err, query }, 'OFF CGI search failed');
      return null;
    }
  }

  private async fetchFromUpcItemDb(barcode: string): Promise<CatalogFetch | null> {
    if (Date.now() < upcitemdbCooldownUntil) return null;
    const url = `${UPCITEMDB_LOOKUP}?upc=${encodeURIComponent(barcode)}`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': this.userAgent() },
        signal: AbortSignal.timeout(FETCH_MS),
      });
      if (res.status === 429) {
        const endOfDay = new Date();
        endOfDay.setUTCHours(24, 0, 0, 0);
        upcitemdbCooldownUntil = endOfDay.getTime();
        logger.warn({ barcode }, 'UPCitemdb rate limited; cooling down');
        return null;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as {
        code?: string;
        total?: number;
        items?: Array<{
          title?: string;
          brand?: string;
          description?: string;
          size?: string;
          category?: string;
          images?: string[];
        }>;
      };
      return mapUpcItemDbResponse(data);
    } catch (err) {
      logger.warn({ err, barcode }, 'UPCitemdb fetch failed');
      return null;
    }
  }

  private async fetchUpcItemDbSearch(query: string): Promise<CatalogFetch | null> {
    if (Date.now() < upcitemdbCooldownUntil) return null;
    const url = `${UPCITEMDB_SEARCH}?s=${encodeURIComponent(query)}&type=product`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': this.userAgent() },
        signal: AbortSignal.timeout(FETCH_MS),
      });
      if (res.status === 429) {
        const endOfDay = new Date();
        endOfDay.setUTCHours(24, 0, 0, 0);
        upcitemdbCooldownUntil = endOfDay.getTime();
        return null;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as {
        items?: Array<{
          title?: string;
          brand?: string;
          description?: string;
          size?: string;
          category?: string;
          images?: string[];
        }>;
      };
      return mapUpcItemDbResponse({ items: data.items });
    } catch (err) {
      logger.warn({ err, query }, 'UPCitemdb search failed');
      return null;
    }
  }

  private async fetchFromOpenGtinDb(barcode: string): Promise<CatalogFetch | null> {
    const userid = env.openGtinDbUserId;
    if (!userid) return null;
    const url = `${OPENGTINDB_URL}?ean=${encodeURIComponent(barcode)}&cmd=query&queryid=${encodeURIComponent(userid)}`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': this.userAgent() },
        signal: AbortSignal.timeout(FETCH_MS),
      });
      if (!res.ok) return null;
      const text = await res.text();
      return mapOpenGtinDbText(text);
    } catch (err) {
      logger.warn({ err, barcode }, 'OpenGTINDB fetch failed');
      return null;
    }
  }
}

function retailerHitToFetch(hit: CatalogRetailerHit): CatalogFetch {
  return {
    name: hit.name,
    brand: hit.brand,
    quantityLabel: hit.quantityLabel,
    categories: (hit.categories ?? []).slice(0, 20),
    allergens: [],
    imageUrl: hit.imageUrl,
  };
}

/** Test helper: reset in-process UPCitemdb cooldown. */
export function resetUpcItemDbCooldownForTests() {
  upcitemdbCooldownUntil = 0;
}
