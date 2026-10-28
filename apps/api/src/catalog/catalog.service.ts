import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { normalizeBarcode } from '@homestock/shared';
import { env } from '../config/env';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import type { CatalogProductDoc, CatalogSource } from '../database/types';
import { MediaService } from '../media/media.service';
import { logger } from '../common/logger';
import { RETAILERS, runRetailerLookups, type CatalogRetailerHit } from './retailer';
import {
  catalogAttribution,
  mapOffV2Response,
  mapUpcItemDbResponse,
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

const UPCITEMDB_URL = 'https://api.upcitemdb.com/prod/trial/lookup';
const FETCH_MS = 8000;

/** Skip UPCitemdb until this time after a 429 / daily-cap response. */
let upcitemdbCooldownUntil = 0;

@Injectable()
export class CatalogService {
  constructor(@Inject(MediaService) private readonly media: MediaService) {}

  private c() {
    return cols(getDb());
  }

  private userAgent() {
    return `HomeStock/${env.appVersion} (self-hosted)`;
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

  async lookup(barcodeRaw: string, forceRefresh = false): Promise<CatalogProductDoc | null> {
    const barcode = normalizeBarcode(barcodeRaw);
    if (!barcode) return null;

    if (!forceRefresh) {
      const cached = await this.c().catalogProducts.findOne({ barcode });
      if (cached) return cached;
    }

    for (const src of OFF_SOURCES) {
      const fetched = await this.fetchFromOff(src.base, barcode, src.source);
      if (fetched) {
        return this.persist(barcode, fetched, src.source, catalogAttribution(src.source));
      }
    }

    const upc = await this.fetchFromUpcItemDb(barcode);
    if (upc) {
      return this.persist(barcode, upc, 'upcitemdb', catalogAttribution('upcitemdb'));
    }

    const retailerHit = await runRetailerLookups(RETAILERS, barcode);
    if (retailerHit) {
      return this.persist(
        barcode,
        retailerHitToFetch(retailerHit.hit),
        retailerHit.retailer.key as CatalogSource,
        retailerHit.retailer.attribution,
      );
    }

    return null;
  }

  private async persist(
    barcode: string,
    fetched: CatalogFetch,
    source: CatalogSource,
    attribution: string,
  ): Promise<CatalogProductDoc> {
    const now = new Date();
    const id = new ObjectId();
    let imageStorageKey: string | undefined;
    if (fetched.imageUrl) {
      imageStorageKey = await this.media.saveRemoteImage(
        new ObjectId('000000000000000000000000'),
        id,
        fetched.imageUrl,
      );
    }
    // Never $set _id — Mongo rejects conflict with $setOnInsert._id on upsert.
    const fields: Omit<CatalogProductDoc, '_id'> = {
      barcode,
      name: fetched.name,
      brand: fetched.brand,
      quantityLabel: fetched.quantityLabel,
      categories: fetched.categories,
      allergens: fetched.allergens,
      nutriments: fetched.nutriments,
      nutriScore: fetched.nutriScore,
      imageStorageKey,
      source,
      attribution,
      fetchedAt: now,
      createdAt: now,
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

  private async fetchFromUpcItemDb(barcode: string): Promise<CatalogFetch | null> {
    if (Date.now() < upcitemdbCooldownUntil) return null;
    const url = `${UPCITEMDB_URL}?upc=${encodeURIComponent(barcode)}`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': this.userAgent() },
        signal: AbortSignal.timeout(FETCH_MS),
      });
      if (res.status === 429) {
        // Trial tier daily/rate limit — skip for the rest of the UTC day.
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
