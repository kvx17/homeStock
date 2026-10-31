import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { SCHEMA_VERSION, buildSearchText, coerceBarcode, normalizeBarcode } from '@homestock/shared';
import { cols } from '../database/collections';
import { getClient, getDb } from '../database/mongo';
import { conflict, notFound } from '../common/errors';
import type { HouseholdScope, StockUnit } from '../database/types';
import { CatalogService } from '../catalog/catalog.service';
import { ProductsService } from '../products/products.service';
import { MediaService } from '../media/media.service';

function toBase(quantity: number, unit: StockUnit): number {
  if (unit === 'kg') return quantity * 1000;
  if (unit === 'l') return quantity * 1000;
  return quantity;
}

@Injectable()
export class StockService {
  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(MediaService) private readonly media: MediaService,
  ) {}

  private c() {
    return cols(getDb());
  }

  async add(
    scope: HouseholdScope,
    input: {
      productId?: string;
      barcode?: string;
      name?: string;
      quantity?: number;
      unit?: StockUnit;
      containerId?: string;
      expiresOn?: string;
      openedOn?: string;
      marketId?: string;
      priceCents?: number;
    },
  ) {
    const quantity = input.quantity ?? 1;
    const unit = input.unit ?? 'piece';
    const client = getClient();
    const session = client.startSession();

    try {
      let result: unknown;
      // Object box so TS tracks mutation inside the transaction callback.
      const pendingCover: {
        value: { productId: ObjectId; storageKey: string } | null;
      } = { value: null };
      await session.withTransaction(async () => {
        let productId: ObjectId;

        if (input.productId) {
          const p = await this.c().products.findOne(
            { _id: new ObjectId(input.productId), householdId: scope.householdId },
            { session },
          );
          if (!p) notFound('Product');
          productId = p!._id;
        } else {
          const barcode = input.barcode
            ? normalizeBarcode(input.barcode) ?? coerceBarcode(input.barcode)
            : null;
          if (input.barcode && !barcode) conflict('Invalid barcode');
          let existing = barcode
            ? await this.c().products.findOne(
                { householdId: scope.householdId, barcode },
                { session },
              )
            : null;
          if (!existing) {
            let name = input.name;
            let brand: string | undefined;
            let description: string | undefined;
            let ingredientsText: string | undefined;
            let quantityLabel: string | undefined;
            let catalogProductId: ObjectId | null = null;
            let catalogImageKey: string | undefined;
            if (barcode) {
              const catalog = await this.catalog.lookup(barcode, false, name);
              if (catalog) {
                catalogProductId = catalog._id;
                catalogImageKey = catalog.imageStorageKey;
                const nameIsBarcode =
                  !!name &&
                  name.replace(/\D/g, '') === barcode.replace(/\D/g, '');
                name = !name || nameIsBarcode ? catalog.name : name;
                brand = catalog.brand;
                description = catalog.description;
                ingredientsText = catalog.ingredientsText;
                quantityLabel = catalog.quantityLabel;
              }
            }
            if (!name) conflict('Name required for new product');
            const now = new Date();
            productId = new ObjectId();
            await this.c().products.insertOne(
              {
                _id: productId,
                householdId: scope.householdId,
                schemaVersion: SCHEMA_VERSION,
                createdAt: now,
                updatedAt: now,
                createdBy: scope.userId,
                catalogProductId,
                barcode,
                name: name!,
                brand,
                description,
                ingredientsText,
                quantityLabel,
                minQuantity: 0,
                unit,
                defaultContainerId: input.containerId
                  ? new ObjectId(input.containerId)
                  : null,
                coverMediaId: null,
                searchText: buildSearchText(
                  name!,
                  brand,
                  barcode ?? undefined,
                  description,
                ),
              },
              { session },
            );
            if (catalogImageKey) {
              pendingCover.value = { productId, storageKey: catalogImageKey };
            }
          } else {
            productId = existing._id;
          }
        }

        const product = await this.c().products.findOne(
          { _id: productId, householdId: scope.householdId },
          { session },
        );
        const containerId = input.containerId
          ? new ObjectId(input.containerId)
          : product?.defaultContainerId ?? null;

        // Prefer merging into an existing open lot with same expiry/container
        const match: Record<string, unknown> = {
          householdId: scope.householdId,
          productId,
          containerId,
          expiresOn: input.expiresOn ?? null,
        };
        let lot = await this.c().stockLots.findOne(match, { session });
        const now = new Date();
        if (lot) {
          await this.c().stockLots.updateOne(
            { _id: lot._id },
            {
              $inc: {
                quantity,
                baseQuantity: toBase(quantity, unit),
              },
              $set: {
                updatedAt: now,
                ...(input.openedOn ? { openedOn: input.openedOn } : {}),
                ...(input.marketId ? { marketId: new ObjectId(input.marketId) } : {}),
                ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
              },
            },
            { session },
          );
          lot = await this.c().stockLots.findOne({ _id: lot._id }, { session });
        } else {
          const lotId = new ObjectId();
          lot = {
            _id: lotId,
            householdId: scope.householdId,
            schemaVersion: SCHEMA_VERSION,
            createdAt: now,
            updatedAt: now,
            createdBy: scope.userId,
            productId,
            containerId,
            quantity,
            unit,
            baseQuantity: toBase(quantity, unit),
            expiresOn: input.expiresOn ?? null,
            openedOn: input.openedOn ?? null,
            marketId: input.marketId ? new ObjectId(input.marketId) : null,
            priceCents: input.priceCents ?? null,
          };
          await this.c().stockLots.insertOne(lot, { session });
        }

        await this.c().stockMovements.insertOne(
          {
            _id: new ObjectId(),
            householdId: scope.householdId,
            schemaVersion: SCHEMA_VERSION,
            createdAt: now,
            updatedAt: now,
            createdBy: scope.userId,
            productId,
            lotId: lot!._id,
            type: 'add',
            delta: quantity,
            unit,
            actorId: scope.userId,
          },
          { session },
        );

        if (input.marketId && input.priceCents !== undefined) {
          await this.products.observePrice(scope, {
            productId: productId.toHexString(),
            marketId: input.marketId,
            priceCents: input.priceCents,
          });
        }

        result = { productId: productId.toHexString(), lot };
      });
      if (pendingCover.value) {
        await this.media.attachStorageKeyAsCover(
          scope,
          'product',
          pendingCover.value.productId,
          pendingCover.value.storageKey,
        );
      }
      return result;
    } finally {
      await session.endSession();
    }
  }

  async consume(
    scope: HouseholdScope,
    lotId: ObjectId,
    input: { quantity?: number; reason?: 'consume' | 'waste'; note?: string },
  ) {
    const quantity = input.quantity ?? 1;
    const reason = input.reason ?? 'consume';
    const client = getClient();
    const session = client.startSession();
    try {
      let result: unknown;
      await session.withTransaction(async () => {
        const lot = await this.c().stockLots.findOne(
          { _id: lotId, householdId: scope.householdId },
          { session },
        );
        if (!lot) notFound('Lot');
        if (lot!.quantity < quantity) conflict('Not enough quantity');
        const now = new Date();
        await this.c().stockLots.updateOne(
          { _id: lotId },
          {
            $inc: {
              quantity: -quantity,
              baseQuantity: -toBase(quantity, lot!.unit),
            },
            $set: { updatedAt: now },
          },
          { session },
        );
        await this.c().stockMovements.insertOne(
          {
            _id: new ObjectId(),
            householdId: scope.householdId,
            schemaVersion: SCHEMA_VERSION,
            createdAt: now,
            updatedAt: now,
            createdBy: scope.userId,
            productId: lot!.productId,
            lotId,
            type: reason,
            delta: -quantity,
            unit: lot!.unit,
            note: input.note,
            actorId: scope.userId,
          },
          { session },
        );
        result = await this.c().stockLots.findOne({ _id: lotId }, { session });
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  async open(scope: HouseholdScope, lotId: ObjectId, openedOn?: string) {
    const date =
      openedOn ??
      new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Bratislava' });
    const res = await this.c().stockLots.findOneAndUpdate(
      { _id: lotId, householdId: scope.householdId },
      { $set: { openedOn: date, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!res) notFound('Lot');
    return res;
  }

  async inbox(scope: HouseholdScope, days = 7) {
    const household = await this.c().households.findOne({ _id: scope.householdId });
    const tz = household?.timezone ?? 'Europe/Bratislava';
    const today = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    const until = new Date();
    until.setDate(until.getDate() + days);
    const untilStr = until.toLocaleDateString('en-CA', { timeZone: tz });

    const expiring = await this.c()
      .stockLots.find({
        householdId: scope.householdId,
        quantity: { $gt: 0 },
        expiresOn: { $gte: today, $lte: untilStr },
      })
      .sort({ expiresOn: 1 })
      .toArray();

    const products = await this.c().products.find({ householdId: scope.householdId }).toArray();
    const lotsAll = await this.c()
      .stockLots.find({ householdId: scope.householdId, quantity: { $gt: 0 } })
      .toArray();
    const totals = new Map<string, number>();
    for (const lot of lotsAll) {
      const key = lot.productId.toHexString();
      totals.set(key, (totals.get(key) ?? 0) + lot.baseQuantity);
    }
    const lowStock = products.filter((p) => {
      if (!p.minQuantity) return false;
      const total = totals.get(p._id.toHexString()) ?? 0;
      return total < p.minQuantity;
    });

    const nameById = new Map(products.map((p) => [p._id.toHexString(), p.name]));
    const expiringNamed = expiring.map((lot) => ({
      ...lot,
      productName: nameById.get(lot.productId.toHexString()) ?? null,
    }));

    return { expiring: expiringNamed, lowStock, today };
  }

  async listLots(scope: HouseholdScope, productId?: ObjectId) {
    const filter: Record<string, unknown> = {
      householdId: scope.householdId,
      quantity: { $gt: 0 },
    };
    if (productId) filter.productId = productId;
    return this.c().stockLots.find(filter).sort({ expiresOn: 1 }).toArray();
  }
}
