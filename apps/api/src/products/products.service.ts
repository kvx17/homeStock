import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { SCHEMA_VERSION, buildSearchText, normalizeBarcode } from '@homestock/shared';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { conflict, notFound } from '../common/errors';
import type { HouseholdScope, StockUnit } from '../database/types';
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
    }
    const offers = await this.c()
      .productOffers.find({ householdId: scope.householdId, productId: id })
      .toArray();
    const lots = await this.c()
      .stockLots.find({ householdId: scope.householdId, productId: id, quantity: { $gt: 0 } })
      .toArray();
    return { product: doc, catalog, offers, lots };
  }

  async lookupBarcode(scope: HouseholdScope, barcodeRaw: string, refresh = false) {
    const barcode = normalizeBarcode(barcodeRaw ?? '');
    if (!barcode) return { barcode: null, product: null, catalog: null };

    const product = await this.c().products.findOne({
      householdId: scope.householdId,
      barcode,
    });
    const catalog = await this.catalog.lookup(barcode, refresh);
    return { barcode, product, catalog };
  }

  async create(
    scope: HouseholdScope,
    input: {
      barcode?: string;
      name: string;
      brand?: string;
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

    let catalogProductId: ObjectId | null = null;
    let brand = input.brand;
    let name = input.name;
    if (barcode) {
      const catalog = await this.catalog.lookup(barcode);
      if (catalog) {
        catalogProductId = catalog._id;
        if (!brand) brand = catalog.brand;
        if (!name || name === barcode) name = catalog.name;
      }
    }

    const now = new Date();
    const doc = {
      _id: new ObjectId(),
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      catalogProductId,
      barcode,
      name,
      brand,
      minQuantity: input.minQuantity ?? 0,
      unit: input.unit ?? 'piece',
      defaultContainerId: input.defaultContainerId
        ? new ObjectId(input.defaultContainerId)
        : null,
      coverMediaId: null,
      searchText: buildSearchText(name, brand, barcode ?? undefined),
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
      minQuantity?: number;
      unit?: StockUnit;
      defaultContainerId?: string | null;
      coverMediaId?: string | null;
    },
  ) {
    const current = await this.c().products.findOne({ _id: id, householdId: scope.householdId });
    if (!current) notFound('Product');
    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.brand !== undefined) set.brand = input.brand;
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
    set.searchText = buildSearchText(
      (set.name as string) ?? current!.name,
      ((set.brand as string | null) ?? current!.brand) || undefined,
      current!.barcode ?? undefined,
    );
    return this.c().products.findOneAndUpdate(
      { _id: id, householdId: scope.householdId },
      { $set: set },
      { returnDocument: 'after' },
    );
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
}
