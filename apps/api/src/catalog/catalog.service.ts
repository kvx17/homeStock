import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { normalizeBarcode } from '@homestock/shared';
import { env } from '../config/env';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import type { CatalogProductDoc, CatalogSource } from '../database/types';
import { MediaService } from '../media/media.service';
import { logger } from '../common/logger';

const SOURCES: Array<{ source: CatalogSource; base: string }> = [
  { source: 'openfoodfacts', base: 'https://world.openfoodfacts.org' },
  { source: 'openbeautyfacts', base: 'https://world.openbeautyfacts.org' },
  { source: 'openproductsfacts', base: 'https://world.openproductsfacts.org' },
];

@Injectable()
export class CatalogService {
  constructor(@Inject(MediaService) private readonly media: MediaService) {}

  private c() {
    return cols(getDb());
  }

  async lookup(barcodeRaw: string, forceRefresh = false): Promise<CatalogProductDoc | null> {
    const barcode = normalizeBarcode(barcodeRaw);
    if (!barcode) return null;

    if (!forceRefresh) {
      const cached = await this.c().catalogProducts.findOne({ barcode });
      if (cached) return cached;
    }

    for (const src of SOURCES) {
      const fetched = await this.fetchFromOff(src.base, barcode, src.source);
      if (fetched) {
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
        const doc: CatalogProductDoc = {
          _id: id,
          barcode,
          name: fetched.name,
          brand: fetched.brand,
          quantityLabel: fetched.quantityLabel,
          categories: fetched.categories,
          allergens: fetched.allergens,
          nutriments: fetched.nutriments,
          nutriScore: fetched.nutriScore,
          imageStorageKey,
          source: src.source,
          attribution: `Data from ${src.source.replace('open', 'Open ').replace('facts', ' Facts')}`,
          fetchedAt: now,
          createdAt: now,
          updatedAt: now,
        };
        await this.c().catalogProducts.updateOne(
          { barcode },
          { $set: doc, $setOnInsert: { _id: id } },
          { upsert: true },
        );
        return (await this.c().catalogProducts.findOne({ barcode }))!;
      }
    }
    return null;
  }

  private async fetchFromOff(
    base: string,
    barcode: string,
    source: CatalogSource,
  ): Promise<{
    name: string;
    brand?: string;
    quantityLabel?: string;
    categories: string[];
    allergens: string[];
    nutriments?: Record<string, number>;
    nutriScore?: string;
    imageUrl?: string;
  } | null> {
    const url = `${base}/api/v3/product/${barcode}?lc=sk&fields=product_name,product_name_sk,product_name_en,brands,quantity,categories_tags,allergens_tags,nutriments,nutriscore_grade,selected_images,code`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': `HomeStock/${env.appVersion} (self-hosted)` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        status?: string | number;
        product?: Record<string, unknown>;
      };
      const product = data.product;
      if (!product) return null;
      const name =
        (product.product_name_sk as string) ||
        (product.product_name as string) ||
        (product.product_name_en as string);
      if (!name) return null;

      const nutrimentsRaw = (product.nutriments ?? {}) as Record<string, number>;
      const nutriments: Record<string, number> = {};
      for (const key of [
        'energy-kcal_100g',
        'fat_100g',
        'saturated-fat_100g',
        'carbohydrates_100g',
        'sugars_100g',
        'proteins_100g',
        'salt_100g',
      ]) {
        if (typeof nutrimentsRaw[key] === 'number') nutriments[key] = nutrimentsRaw[key]!;
      }

      const selected = product.selected_images as
        | { front?: { display?: { sk?: string; en?: string } } }
        | undefined;
      const imageUrl =
        selected?.front?.display?.sk ||
        selected?.front?.display?.en ||
        undefined;

      return {
        name,
        brand: (product.brands as string) || undefined,
        quantityLabel: (product.quantity as string) || undefined,
        categories: ((product.categories_tags as string[]) ?? []).slice(0, 20),
        allergens: ((product.allergens_tags as string[]) ?? []).slice(0, 20),
        nutriments: Object.keys(nutriments).length ? nutriments : undefined,
        nutriScore: (product.nutriscore_grade as string) || undefined,
        imageUrl,
      };
    } catch (err) {
      logger.warn({ err, source, barcode }, 'Catalog fetch failed');
      return null;
    }
  }
}
