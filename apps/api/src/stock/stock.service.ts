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
      /** Omit = product default; null = unplaced. */
      containerId?: string | null;
      expiresOn?: string;
      openedOn?: string;
      marketId?: string;
      priceCents?: number;
    },
  ) {
    const quantity = input.quantity ?? 1;
    const client = getClient();
    const session = client.startSession();

    // Resolve catalog before opening a Mongo transaction (remote I/O).
    let prefetchedCatalog: Awaited<ReturnType<CatalogService['lookup']>> | null = null;
    const barcodeForLookup = input.productId
      ? null
      : input.barcode
        ? normalizeBarcode(input.barcode) ?? coerceBarcode(input.barcode)
        : null;
    if (!input.productId && input.barcode && !barcodeForLookup) conflict('Invalid barcode');
    if (barcodeForLookup) {
      const existingBefore = await this.c().products.findOne({
        householdId: scope.householdId,
        barcode: barcodeForLookup,
      });
      if (!existingBefore) {
        prefetchedCatalog = await this.catalog.lookup(barcodeForLookup, false, input.name);
      }
    }

    try {
      let result: unknown;
      // Object box so TS tracks mutation inside the transaction callback.
      const pendingCover: {
        value: { productId: ObjectId; storageKey: string } | null;
      } = { value: null };
      await session.withTransaction(async () => {
        let productId: ObjectId;
        let unit: StockUnit = input.unit ?? 'piece';

        if (input.productId) {
          const p = await this.c().products.findOne(
            { _id: new ObjectId(input.productId), householdId: scope.householdId },
            { session },
          );
          if (!p) notFound('Product');
          productId = p!._id;
          if (input.unit === undefined) unit = p!.unit;
        } else {
          const barcode = barcodeForLookup;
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
            if (prefetchedCatalog) {
              catalogProductId = prefetchedCatalog._id;
              catalogImageKey = prefetchedCatalog.imageStorageKey;
              const nameIsBarcode =
                !!name &&
                name.replace(/\D/g, '') === (barcode ?? '').replace(/\D/g, '');
              name = !name || nameIsBarcode ? prefetchedCatalog.name : name;
              brand = prefetchedCatalog.brand;
              description = prefetchedCatalog.description;
              ingredientsText = prefetchedCatalog.ingredientsText;
              quantityLabel = prefetchedCatalog.quantityLabel;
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
            if (input.unit === undefined) unit = existing.unit;
          }
        }

        const product = await this.c().products.findOne(
          { _id: productId, householdId: scope.householdId },
          { session },
        );

        let containerId: ObjectId | null = null;
        if (input.containerId === null) {
          // Explicit unplaced — do not fall through to the product default.
          containerId = null;
        } else if (input.containerId) {
          const container = await this.c().containers.findOne(
            { _id: new ObjectId(input.containerId), householdId: scope.householdId },
            { session },
          );
          if (!container) notFound('Container');
          containerId = container!._id;
        } else if (product?.defaultContainerId) {
          const container = await this.c().containers.findOne(
            { _id: product.defaultContainerId, householdId: scope.householdId },
            { session },
          );
          containerId = container?._id ?? null;
        }

        // Prefer merging into an existing open lot with same expiry/container/unit
        const match: Record<string, unknown> = {
          householdId: scope.householdId,
          productId,
          containerId,
          expiresOn: input.expiresOn ?? null,
        };
        let lot = await this.c().stockLots.findOne(match, { session });
        const now = new Date();
        if (lot) {
          if (lot.unit !== unit) {
            conflict(`Cannot add ${unit} to an existing ${lot.unit} lot`);
          }
          await this.c().stockLots.updateOne(
            { _id: lot._id },
            {
              $inc: {
                quantity,
                baseQuantity: toBase(quantity, lot.unit),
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
    const household = await this.c().households.findOne({ _id: scope.householdId });
    const tz = household?.timezone ?? 'Europe/Bratislava';
    const date = openedOn ?? new Date().toLocaleDateString('en-CA', { timeZone: tz });
    const res = await this.c().stockLots.findOneAndUpdate(
      { _id: lotId, householdId: scope.householdId },
      { $set: { openedOn: date, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!res) notFound('Lot');
    return res;
  }

  /**
   * Correct a lot's expiry and/or place. When another open lot already matches
   * the new product/container/expiry/unit key, merge quantity into that lot.
   */
  async updateLot(
    scope: HouseholdScope,
    lotId: ObjectId,
    input: { expiresOn?: string | null; containerId?: string | null },
  ) {
    const client = getClient();
    const session = client.startSession();
    try {
      let result: unknown;
      await session.withTransaction(async () => {
        const lot = await this.c().stockLots.findOne(
          { _id: lotId, householdId: scope.householdId, quantity: { $gt: 0 } },
          { session },
        );
        if (!lot) notFound('Lot');

        let nextExpiresOn =
          input.expiresOn !== undefined ? input.expiresOn : (lot!.expiresOn ?? null);
        let nextContainerId: ObjectId | null =
          lot!.containerId ?? null;

        if (input.containerId !== undefined) {
          if (input.containerId === null) {
            nextContainerId = null;
          } else {
            const container = await this.c().containers.findOne(
              { _id: new ObjectId(input.containerId), householdId: scope.householdId },
              { session },
            );
            if (!container) notFound('Container');
            nextContainerId = container!._id;
          }
        }

        const sameExpires =
          (nextExpiresOn ?? null) === (lot!.expiresOn ?? null);
        const sameContainer =
          (nextContainerId?.toHexString() ?? null) ===
          (lot!.containerId?.toHexString() ?? null);
        if (sameExpires && sameContainer) {
          result = lot;
          return;
        }

        const match: Record<string, unknown> = {
          householdId: scope.householdId,
          productId: lot!.productId,
          containerId: nextContainerId,
          expiresOn: nextExpiresOn,
          unit: lot!.unit,
          quantity: { $gt: 0 },
          _id: { $ne: lotId },
        };
        const other = await this.c().stockLots.findOne(match, { session });
        const now = new Date();

        if (other) {
          await this.c().stockLots.updateOne(
            { _id: other._id },
            {
              $inc: {
                quantity: lot!.quantity,
                baseQuantity: lot!.baseQuantity,
              },
              $set: { updatedAt: now },
            },
            { session },
          );
          await this.c().stockLots.updateOne(
            { _id: lotId },
            {
              $set: {
                quantity: 0,
                baseQuantity: 0,
                expiresOn: nextExpiresOn,
                containerId: nextContainerId,
                updatedAt: now,
              },
            },
            { session },
          );
          result = await this.c().stockLots.findOne({ _id: other._id }, { session });
        } else {
          await this.c().stockLots.updateOne(
            { _id: lotId },
            {
              $set: {
                expiresOn: nextExpiresOn,
                containerId: nextContainerId,
                updatedAt: now,
              },
            },
            { session },
          );
          result = await this.c().stockLots.findOne({ _id: lotId }, { session });
        }
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  /** Convert baseQuantity (g/ml for kg/l) back into the product's display unit. */
  private fromBase(baseQuantity: number, unit: StockUnit): number {
    if (unit === 'kg' || unit === 'l') return baseQuantity / 1000;
    return baseQuantity;
  }

  async inbox(scope: HouseholdScope, days = 7) {
    const household = await this.c().households.findOne({ _id: scope.householdId });
    const tz = household?.timezone ?? 'Europe/Bratislava';
    const today = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    // Build the end date from a timezone-aware calendar day, not the server clock alone.
    const [y, m, d] = today.split('-').map(Number);
    const untilDate = new Date(Date.UTC(y!, m! - 1, d! + days));
    const untilStr = untilDate.toISOString().slice(0, 10);

    const [expired, expiring] = await Promise.all([
      this.c()
        .stockLots.find({
          householdId: scope.householdId,
          quantity: { $gt: 0 },
          expiresOn: { $lt: today, $ne: null },
        })
        .sort({ expiresOn: 1 })
        .toArray(),
      this.c()
        .stockLots.find({
          householdId: scope.householdId,
          quantity: { $gt: 0 },
          expiresOn: { $gte: today, $lte: untilStr },
        })
        .sort({ expiresOn: 1 })
        .toArray(),
    ]);

    const products = await this.c().products.find({ householdId: scope.householdId }).toArray();
    const lotsAll = await this.c()
      .stockLots.find({ householdId: scope.householdId, quantity: { $gt: 0 } })
      .toArray();

    const containers = await this.c()
      .containers.find({ householdId: scope.householdId })
      .project({ name: 1, roomId: 1, ancestorIds: 1 })
      .toArray();
    const rooms = await this.c()
      .rooms.find({ householdId: scope.householdId })
      .project({ name: 1 })
      .toArray();
    const roomName = new Map(rooms.map((r) => [r._id.toHexString(), r.name]));
    const containerById = new Map(containers.map((c) => [c._id.toHexString(), c]));
    const placeFor = (containerId?: ObjectId | null) => {
      if (!containerId) return { containerName: null as string | null, roomName: null as string | null };
      const c = containerById.get(containerId.toHexString());
      if (!c) return { containerName: null, roomName: null };
      let room: string | null = c.roomId ? roomName.get(c.roomId.toHexString()) ?? null : null;
      if (!room) {
        for (const aid of c.ancestorIds ?? []) {
          const a = containerById.get(aid.toHexString());
          if (a?.roomId) {
            room = roomName.get(a.roomId.toHexString()) ?? null;
            if (room) break;
          }
        }
      }
      return { containerName: c.name, roomName: room };
    };

    const totals = new Map<string, number>();
    for (const lot of lotsAll) {
      const key = lot.productId.toHexString();
      totals.set(key, (totals.get(key) ?? 0) + lot.baseQuantity);
    }
    // minQuantity > 0 enables home-screen low-stock notify when onHand <= threshold.
    const lowStock = products
      .filter((p) => {
        if (!p.minQuantity || p.minQuantity <= 0) return false;
        const totalBase = totals.get(p._id.toHexString()) ?? 0;
        const onHand = this.fromBase(totalBase, p.unit);
        return onHand <= p.minQuantity;
      })
      .map((p) => {
        const totalBase = totals.get(p._id.toHexString()) ?? 0;
        const onHand = this.fromBase(totalBase, p.unit);
        return { ...p, onHand, shortfall: Math.max(0, p.minQuantity - onHand) };
      });

    const nameById = new Map(products.map((p) => [p._id.toHexString(), p.name]));
    const enrich = (lot: (typeof expiring)[number]) => {
      const place = placeFor(lot.containerId);
      return {
        ...lot,
        productName: nameById.get(lot.productId.toHexString()) ?? null,
        roomName: place.roomName,
        containerName: place.containerName,
      };
    };

    return {
      expired: expired.map(enrich),
      expiring: expiring.map(enrich),
      lowStock,
      today,
    };
  }

  async listMovements(scope: HouseholdScope, productId: ObjectId, limit = 8) {
    const product = await this.c().products.findOne({
      _id: productId,
      householdId: scope.householdId,
    });
    if (!product) notFound('Product');
    return this.c()
      .stockMovements.find({ householdId: scope.householdId, productId })
      .sort({ createdAt: -1 })
      .limit(Math.min(Math.max(limit, 1), 50))
      .toArray();
  }

  async listLots(
    scope: HouseholdScope,
    opts?: { productId?: ObjectId; containerId?: ObjectId },
  ) {
    const filter: Record<string, unknown> = {
      householdId: scope.householdId,
      quantity: { $gt: 0 },
    };
    if (opts?.productId) filter.productId = opts.productId;
    if (opts?.containerId) filter.containerId = opts.containerId;
    const lots = await this.c().stockLots.find(filter).sort({ expiresOn: 1 }).toArray();
    const productIds = [
      ...new Set(lots.map((l) => l.productId.toHexString())),
    ].map((hex) => new ObjectId(hex));
    const products = productIds.length
      ? await this.c()
          .products.find({ householdId: scope.householdId, _id: { $in: productIds } })
          .project({ name: 1 })
          .toArray()
      : [];
    const nameById = new Map(products.map((p) => [p._id.toHexString(), p.name]));
    return lots.map((lot) => ({
      ...lot,
      productName: nameById.get(lot.productId.toHexString()) ?? null,
    }));
  }
}
