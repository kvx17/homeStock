import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { SCHEMA_VERSION, buildSearchText, normalizeBarcode } from '@homestock/shared';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { conflict, notFound } from '../common/errors';
import type {
  CatalogProductDoc,
  HouseholdScope,
  ProductDoc,
  StockUnit,
} from '../database/types';
import { CatalogService } from '../catalog/catalog.service';

@Injectable()
export class ProductsService {
  constructor(@Inject(CatalogService) private readonly catalog: CatalogService) {}

  private c() {
    return cols(getDb());
  }

  async list(scope: HouseholdScope) {
    return this.c()
      .products.find({ householdId: scope.householdId })
      .sort({ name: 1 })
      .toArray();
  }

  async get(scope: HouseholdScope, id: ObjectId) {
    const doc = await this.c().products.findOne({ _id: id, householdId: scope.householdId });
    if (!doc) notFound('Product');
    let catalog = null;
    if (doc!.catalogProductId) {
      catalog = await this.c().catalogProducts.findOne({ _id: doc!.catalogProductId });
    } else if (doc!.barcode) {
      catalog = await this.c().catalogProducts.findOne({ barcode: doc!.barcode });
    }
    const offers = await this.c()
      .productOffers.find({ householdId: scope.householdId, productId: id })
      .toArray();
    const lots = await this.c()
      .stockLots.find({ householdId: scope.householdId, productId: id, quantity: { $gt: 0 } })
      .toArray();
    return { product: doc, catalog, offers, lots };
  }

  async lookupBarcode(
    scope: HouseholdScope,
    barcodeRaw: string,
    refresh = false,
    titleQuery?: string,
  ) {
    const barcode = normalizeBarcode(barcodeRaw ?? '');
    if (!barcode) return { barcode: null, product: null, catalog: null };

    const product = await this.c().products.findOne({
      householdId: scope.householdId,
      barcode,
    });
    const catalog = await this.catalog.lookup(barcode, refresh, titleQuery);
    return { barcode, product, catalog };
  }

  async create(
    scope: HouseholdScope,
    input: {
      barcode?: string;
      name: string;
      brand?: string;
      description?: string;
      minQuantity?: number;
      unit?: StockUnit;
      defaultContainerId?: string;
    },
  ) {
    const barcode = input.barcode ? normalizeBarcode(input.barcode) : null;
    if (input.barcode && !barcode) conflict('Invalid barcode');
    if (barcode) {
      const existing = await this.c().products.findOne({
        householdId: scope.householdId,
        barcode,
      });
      if (existing) conflict('Product with this barcode already exists');
    }

    let catalog: CatalogProductDoc | null = null;
    if (barcode) {
      catalog = await this.catalog.lookup(barcode, false, input.name);
    }

    const filled = this.mergeProductFields(
      {
        name: input.name,
        brand: input.brand,
        description: input.description,
      },
      catalog,
    );

    const now = new Date();
    const doc: ProductDoc = {
      _id: new ObjectId(),
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      catalogProductId: catalog?._id ?? null,
      barcode,
      name: filled.name,
      brand: filled.brand,
      description: filled.description,
      ingredientsText: filled.ingredientsText,
      quantityLabel: filled.quantityLabel,
      minQuantity: input.minQuantity ?? 0,
      unit: input.unit ?? 'piece',
      defaultContainerId: input.defaultContainerId
        ? new ObjectId(input.defaultContainerId)
        : null,
      coverMediaId: null,
      searchText: buildSearchText(
        filled.name,
        filled.brand,
        barcode ?? undefined,
        filled.description,
      ),
    };
    await this.c().products.insertOne(doc);
    return doc;
  }

  async update(
    scope: HouseholdScope,
    id: ObjectId,
    input: {
      name?: string;
      brand?: string | null;
      quantityLabel?: string | null;
      description?: string | null;
      ingredientsText?: string | null;
      barcode?: string | null;
      minQuantity?: number;
      unit?: StockUnit;
      defaultContainerId?: string | null;
      coverMediaId?: string | null;
    },
  ) {
    const current = await this.c().products.findOne({ _id: id, householdId: scope.householdId });
    if (!current) notFound('Product');
    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) conflict('Name required');
      set.name = name;
    }
    if (input.brand !== undefined) set.brand = blankToNull(input.brand);
    if (input.quantityLabel !== undefined) set.quantityLabel = blankToNull(input.quantityLabel);
    if (input.description !== undefined) set.description = blankToNull(input.description);
    if (input.ingredientsText !== undefined) set.ingredientsText = blankToNull(input.ingredientsText);
    if (input.barcode !== undefined) {
      if (input.barcode == null || !input.barcode.trim()) {
        set.barcode = null;
      } else {
        const barcode = normalizeBarcode(input.barcode);
        if (!barcode) conflict('Invalid barcode');
        const existing = await this.c().products.findOne({
          householdId: scope.householdId,
          barcode,
          _id: { $ne: id },
        });
        if (existing) conflict('Product with this barcode already exists');
        set.barcode = barcode;
      }
    }
    if (input.minQuantity !== undefined) set.minQuantity = input.minQuantity;
    if (input.unit !== undefined) set.unit = input.unit;
    if (input.defaultContainerId !== undefined) {
      set.defaultContainerId = input.defaultContainerId
        ? new ObjectId(input.defaultContainerId)
        : null;
    }
    if (input.coverMediaId !== undefined) {
      set.coverMediaId = input.coverMediaId ? new ObjectId(input.coverMediaId) : null;
    }
    const name = (set.name as string) ?? current!.name;
    const brand = (input.brand !== undefined ? set.brand : current!.brand) as string | null | undefined;
    const barcode = (input.barcode !== undefined ? set.barcode : current!.barcode) as
      | string
      | null
      | undefined;
    const description = (
      input.description !== undefined ? set.description : current!.description
    ) as string | null | undefined;
    const quantityLabel = (
      input.quantityLabel !== undefined ? set.quantityLabel : current!.quantityLabel
    ) as string | null | undefined;
    set.searchText = buildSearchText(name, brand, barcode, description, quantityLabel);
    return this.c().products.findOneAndUpdate(
      { _id: id, householdId: scope.householdId },
      { $set: set },
      { returnDocument: 'after' },
    );
  }

  /**
   * Manually push a catalog re-query for this product.
   * Uses barcode + optional custom query (or product name) across all free APIs,
   * then fills any missing household product fields from the merged catalog.
   */
  async queryCatalog(
    scope: HouseholdScope,
    id: ObjectId,
    input: { query?: string } = {},
  ) {
    const product = await this.c().products.findOne({
      _id: id,
      householdId: scope.householdId,
    });
    if (!product) notFound('Product');
    if (!product!.barcode) conflict('Product has no barcode to query');

    const titleQuery = input.query?.trim() || product!.name;
    const catalog = await this.catalog.queryEnrich(product!.barcode, titleQuery);
    if (!catalog) {
      return { product, catalog: null, updated: false };
    }

    const filled = this.mergeProductFields(
      {
        name: product!.name,
        brand: product!.brand,
        description: product!.description,
        ingredientsText: product!.ingredientsText,
        quantityLabel: product!.quantityLabel,
      },
      catalog,
    );

    const now = new Date();
    const updated = await this.c().products.findOneAndUpdate(
      { _id: id, householdId: scope.householdId },
      {
        $set: {
          catalogProductId: catalog._id,
          name: filled.name,
          brand: filled.brand,
          description: filled.description,
          ingredientsText: filled.ingredientsText,
          quantityLabel: filled.quantityLabel,
          searchText: buildSearchText(
            filled.name,
            filled.brand,
            product!.barcode ?? undefined,
            filled.description,
          ),
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );

    return { product: updated, catalog, updated: true };
  }

  async observePrice(
    scope: HouseholdScope,
    input: { productId: string; marketId: string; priceCents: number; seenAt?: string },
  ) {
    const productId = new ObjectId(input.productId);
    const marketId = new ObjectId(input.marketId);
    const product = await this.c().products.findOne({
      _id: productId,
      householdId: scope.householdId,
    });
    if (!product) notFound('Product');
    const market = await this.c().markets.findOne({
      _id: marketId,
      householdId: scope.householdId,
    });
    if (!market) notFound('Market');
    const seenAt = input.seenAt ? new Date(input.seenAt) : new Date();
    const now = new Date();
    await this.c().priceObservations.insertOne({
      _id: new ObjectId(),
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      productId,
      marketId,
      priceCents: input.priceCents,
      seenAt,
    });
    await this.c().productOffers.updateOne(
      { householdId: scope.householdId, productId, marketId },
      {
        $set: {
          lastPriceCents: input.priceCents,
          lastSeenAt: seenAt,
          updatedAt: now,
        },
        $setOnInsert: {
          _id: new ObjectId(),
          householdId: scope.householdId,
          schemaVersion: SCHEMA_VERSION,
          createdAt: now,
          createdBy: scope.userId,
          productId,
          marketId,
        },
      },
      { upsert: true },
    );
    return { ok: true };
  }

  async priceHistory(scope: HouseholdScope, productId: ObjectId) {
    return this.c()
      .priceObservations.find({ householdId: scope.householdId, productId })
      .sort({ seenAt: -1 })
      .limit(100)
      .toArray();
  }

  /** Prefer existing product values; fill blanks from catalog. */
  mergeProductFields(
    current: {
      name: string;
      brand?: string | null;
      description?: string | null;
      ingredientsText?: string | null;
      quantityLabel?: string | null;
    },
    catalog: CatalogProductDoc | null,
  ) {
    if (!catalog) {
      return {
        name: current.name,
        brand: current.brand,
        description: current.description,
        ingredientsText: current.ingredientsText,
        quantityLabel: current.quantityLabel,
      };
    }
    const nameIsBarcode =
      current.name &&
      catalog.barcode &&
      current.name.replace(/\D/g, '') === catalog.barcode.replace(/\D/g, '');
    return {
      name: !current.name || nameIsBarcode ? catalog.name : current.name,
      brand: keepEdited(current.brand, catalog.brand),
      description: keepEdited(current.description, catalog.description),
      ingredientsText: keepEdited(current.ingredientsText, catalog.ingredientsText),
      quantityLabel: keepEdited(current.quantityLabel, catalog.quantityLabel),
    };
  }
}

/** null means the user cleared the field; do not refill it from a catalog. */
function keepEdited(
  current: string | null | undefined,
  incoming?: string,
): string | null | undefined {
  if (current === null) return null;
  if (typeof current === 'string' && current.trim()) return current;
  return incoming;
}

function blankToNull(value: string | null): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}
