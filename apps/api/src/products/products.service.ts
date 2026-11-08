import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import {
  SCHEMA_VERSION,
  buildSearchText,
  coerceBarcode,
  foldDiacritics,
  normalizeBarcode,
} from '@homestock/shared';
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
import { MediaService } from '../media/media.service';

@Injectable()
export class ProductsService {
  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(MediaService) private readonly media: MediaService,
  ) {}

  private c() {
    return cols(getDb());
  }

  async list(scope: HouseholdScope) {
    const [products, lots, shopping, containers, rooms] = await Promise.all([
      this.c().products.find({ householdId: scope.householdId }).sort({ name: 1 }).toArray(),
      this.c()
        .stockLots.find({ householdId: scope.householdId, quantity: { $gt: 0 } })
        .project({
          productId: 1,
          containerId: 1,
          quantity: 1,
          unit: 1,
          expiresOn: 1,
          createdAt: 1,
        })
        .toArray(),
      this.c()
        .shoppingItems.find({
          householdId: scope.householdId,
          productId: { $ne: null },
          checkedAt: null,
        })
        .project({ productId: 1 })
        .toArray(),
      this.c()
        .containers.find({ householdId: scope.householdId })
        .project({ roomId: 1, ancestorIds: 1 })
        .toArray(),
      this.c().rooms.find({ householdId: scope.householdId }).project({ name: 1 }).toArray(),
    ]);

    const roomName = new Map(rooms.map((r) => [r._id.toHexString(), r.name]));
    const containerById = new Map(containers.map((c) => [c._id.toHexString(), c]));

    const roomForContainer = (containerId: ObjectId | null | undefined) => {
      if (!containerId) return null;
      const cur = containerById.get(containerId.toHexString());
      if (!cur) return null;
      if (cur.roomId) return roomName.get(cur.roomId.toHexString()) ?? null;
      // ancestorIds are root → parent; root usually holds roomId
      for (const aid of cur.ancestorIds ?? []) {
        const a = containerById.get(aid.toHexString());
        if (a?.roomId) return roomName.get(a.roomId.toHexString()) ?? null;
      }
      return null;
    };

    type SoonestLot = {
      id: string;
      quantity: number;
      unit: StockUnit;
      expiresOn: string | null;
      containerId: string | null;
      createdAt: Date;
    };
    type StockAgg = {
      onHand: number;
      nextExpiresOn: string | null;
      rooms: Set<string>;
      soonestLot: SoonestLot | null;
    };
    const byProduct = new Map<string, StockAgg>();
    for (const lot of lots) {
      const key = lot.productId.toHexString();
      let agg = byProduct.get(key);
      if (!agg) {
        agg = { onHand: 0, nextExpiresOn: null, rooms: new Set(), soonestLot: null };
        byProduct.set(key, agg);
      }
      agg.onHand += lot.quantity;
      if (lot.expiresOn && (!agg.nextExpiresOn || lot.expiresOn < agg.nextExpiresOn)) {
        agg.nextExpiresOn = lot.expiresOn;
      }
      const room = roomForContainer(lot.containerId);
      if (room) agg.rooms.add(room);

      const candidate: SoonestLot = {
        id: lot._id.toHexString(),
        quantity: lot.quantity,
        unit: lot.unit,
        expiresOn: lot.expiresOn ?? null,
        containerId: lot.containerId ? lot.containerId.toHexString() : null,
        createdAt: lot.createdAt,
      };
      const cur = agg.soonestLot;
      if (!cur) {
        agg.soonestLot = candidate;
      } else if (candidate.expiresOn && cur.expiresOn) {
        if (candidate.expiresOn < cur.expiresOn) agg.soonestLot = candidate;
      } else if (candidate.expiresOn && !cur.expiresOn) {
        agg.soonestLot = candidate;
      } else if (!candidate.expiresOn && !cur.expiresOn) {
        if (candidate.createdAt < cur.createdAt) agg.soonestLot = candidate;
      }
    }

    const shoppingByProduct = new Map<string, ObjectId>();
    for (const item of shopping) {
      if (!item.productId) continue;
      shoppingByProduct.set(item.productId.toHexString(), item._id);
    }

    return products.map((p) => {
      const key = p._id.toHexString();
      const agg = byProduct.get(key);
      const soonest = agg?.soonestLot;
      return {
        ...p,
        marketIds: p.marketIds ?? [],
        onHand: agg?.onHand ?? 0,
        nextExpiresOn: agg?.nextExpiresOn ?? null,
        rooms: agg ? [...agg.rooms] : [],
        shoppingItemId: shoppingByProduct.get(key)?.toHexString() ?? null,
        soonestLot: soonest
          ? {
              id: soonest.id,
              quantity: soonest.quantity,
              unit: soonest.unit,
              expiresOn: soonest.expiresOn,
              containerId: soonest.containerId,
            }
          : null,
      };
    });
  }

  async get(scope: HouseholdScope, id: ObjectId) {
    const doc = await this.c().products.findOne({ _id: id, householdId: scope.householdId });
    if (!doc) notFound('Product');
    let catalog = null;
    if (!doc!.suppressCatalog) {
      if (doc!.catalogProductId) {
        catalog = await this.c().catalogProducts.findOne({ _id: doc!.catalogProductId });
      } else if (doc!.barcode) {
        catalog = await this.c().catalogProducts.findOne({ barcode: doc!.barcode });
      }
    }
    const offers = await this.c()
      .productOffers.find({ householdId: scope.householdId, productId: id })
      .toArray();
    const lots = await this.c()
      .stockLots.find({ householdId: scope.householdId, productId: id, quantity: { $gt: 0 } })
      .toArray();

    const lotContainerIds = [
      ...new Set(
        lots
          .map((l) => l.containerId)
          .filter((c): c is ObjectId => Boolean(c))
          .map((c) => c.toHexString()),
      ),
    ].map((hex) => new ObjectId(hex));
    const containers = lotContainerIds.length
      ? await this.c()
          .containers.find({ householdId: scope.householdId, _id: { $in: lotContainerIds } })
          .toArray()
      : [];
    const containerById = new Map(containers.map((c) => [c._id.toHexString(), c]));
    const ancestorIds = containers.flatMap((c) => c.ancestorIds ?? []);
    if (ancestorIds.length) {
      const ancestors = await this.c()
        .containers.find({ householdId: scope.householdId, _id: { $in: ancestorIds } })
        .toArray();
      for (const a of ancestors) containerById.set(a._id.toHexString(), a);
    }
    const allRoomIds = [
      ...new Set(
        [...containerById.values()]
          .map((c) => c.roomId)
          .filter((r): r is ObjectId => Boolean(r))
          .map((r) => r.toHexString()),
      ),
    ].map((hex) => new ObjectId(hex));
    const rooms = allRoomIds.length
      ? await this.c()
          .rooms.find({ householdId: scope.householdId, _id: { $in: allRoomIds } })
          .toArray()
      : [];
    const roomNameById = new Map(rooms.map((r) => [r._id.toHexString(), r.name]));

    const placeFor = (containerId?: ObjectId | null) => {
      if (!containerId) {
        return { containerName: null as string | null, roomName: null as string | null };
      }
      const c = containerById.get(containerId.toHexString());
      if (!c) return { containerName: null, roomName: null };
      let room: string | null = c.roomId
        ? roomNameById.get(c.roomId.toHexString()) ?? null
        : null;
      if (!room) {
        for (const aid of c.ancestorIds ?? []) {
          const a = containerById.get(aid.toHexString());
          if (a?.roomId) {
            room = roomNameById.get(a.roomId.toHexString()) ?? null;
            if (room) break;
          }
        }
      }
      return { containerName: c.name, roomName: room };
    };

    const shopping = await this.c().shoppingItems.findOne({
      householdId: scope.householdId,
      productId: id,
      checkedAt: null,
    });

    const lotsWithPlace = lots.map((lot) => {
      const place = placeFor(lot.containerId);
      return {
        ...lot,
        containerName: place.containerName,
        roomName: place.roomName,
      };
    });

    return {
      product: { ...doc!, marketIds: doc!.marketIds ?? [] },
      catalog,
      offers,
      lots: lotsWithPlace,
      shoppingItemId: shopping?._id.toHexString() ?? null,
    };
  }

  async lookupBarcode(
    scope: HouseholdScope,
    barcodeRaw: string,
    refresh = false,
    titleQuery?: string,
  ) {
    // Prefer checksum-valid codes; still query APIs for typed digits that fail checksum.
    const barcode = normalizeBarcode(barcodeRaw ?? '') ?? coerceBarcode(barcodeRaw ?? '');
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
      marketIds?: string[];
      /** When true (default), name-only creates search Open Food Facts and enrich. */
      enrichFromCatalog?: boolean;
    },
  ) {
    let barcode = input.barcode ? normalizeBarcode(input.barcode) : null;
    if (input.barcode && !barcode) {
      barcode = coerceBarcode(input.barcode);
    }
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
    } else if (input.enrichFromCatalog !== false && input.name.trim()) {
      const hits = await this.catalog.searchFood(input.name.trim(), 8);
      const hit = hits[0];
      if (hit?.barcode) {
        const existing = await this.c().products.findOne({
          householdId: scope.householdId,
          barcode: hit.barcode,
        });
        if (!existing) {
          barcode = hit.barcode;
          catalog = await this.catalog.lookup(hit.barcode, false, input.name);
        }
      }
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
      marketIds: this.mergeMarketIds(
        await this.resolveMarketIds(scope, input.marketIds),
        await this.marketsMatchingBrand(scope, filled.brand),
      ),
      searchText: buildSearchText(
        filled.name,
        filled.brand,
        barcode ?? undefined,
        filled.description,
      ),
    };
    await this.c().products.insertOne(doc);
    if (catalog?.imageStorageKey) {
      const coverId = await this.media.attachStorageKeyAsCover(
        scope,
        'product',
        doc._id,
        catalog.imageStorageKey,
      );
      if (coverId) doc.coverMediaId = coverId;
    }
    return doc;
  }

  private async resolveMarketIds(scope: HouseholdScope, ids?: string[]): Promise<ObjectId[]> {
    if (!ids?.length) return [];
    const unique = [...new Set(ids)];
    const objectIds = unique.map((id) => new ObjectId(id));
    const found = await this.c()
      .markets.find({
        householdId: scope.householdId,
        _id: { $in: objectIds },
      })
      .project({ _id: 1 })
      .toArray();
    if (found.length !== objectIds.length) notFound('Market');
    return objectIds;
  }

  /** When brand equals a market name (diacritic-insensitive), return that market id. */
  private async marketsMatchingBrand(
    scope: HouseholdScope,
    brand: string | null | undefined,
  ): Promise<ObjectId[]> {
    const needle = foldDiacritics((brand ?? '').trim()).toLowerCase();
    if (!needle) return [];
    const markets = await this.c()
      .markets.find({ householdId: scope.householdId, active: true })
      .project({ _id: 1, name: 1 })
      .toArray();
    return markets
      .filter((m) => foldDiacritics(m.name).toLowerCase() === needle)
      .map((m) => m._id);
  }

  private mergeMarketIds(existing: ObjectId[], extra: ObjectId[]): ObjectId[] {
    const seen = new Set(existing.map((id) => id.toHexString()));
    const out = [...existing];
    for (const id of extra) {
      const hex = id.toHexString();
      if (!seen.has(hex)) {
        seen.add(hex);
        out.push(id);
      }
    }
    return out;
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
      marketIds?: string[];
      suppressCatalog?: boolean;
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
        let barcode = normalizeBarcode(input.barcode);
        if (!barcode) barcode = coerceBarcode(input.barcode);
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
      if (input.defaultContainerId) {
        const container = await this.c().containers.findOne({
          _id: new ObjectId(input.defaultContainerId),
          householdId: scope.householdId,
        });
        if (!container) notFound('Container');
        set.defaultContainerId = container!._id;
      } else {
        set.defaultContainerId = null;
      }
    }
    if (input.coverMediaId !== undefined) {
      set.coverMediaId = input.coverMediaId ? new ObjectId(input.coverMediaId) : null;
    }
    if (input.marketIds !== undefined) {
      set.marketIds = await this.resolveMarketIds(scope, input.marketIds);
    }
    if (input.suppressCatalog !== undefined) {
      set.suppressCatalog = input.suppressCatalog;
      if (input.suppressCatalog) {
        set.catalogProductId = null;
      }
    }
    const name = (set.name as string) ?? current!.name;
    const brand = (input.brand !== undefined ? set.brand : current!.brand) as string | null | undefined;
    // Brand matching a market name → auto-assign that market (unless marketIds was set explicitly).
    if (input.brand !== undefined && input.marketIds === undefined) {
      const matched = await this.marketsMatchingBrand(scope, brand);
      if (matched.length) {
        set.marketIds = this.mergeMarketIds(current!.marketIds ?? [], matched);
      }
    }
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
    const set: Record<string, unknown> = {
      catalogProductId: catalog._id,
      suppressCatalog: false,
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
    };

    if (!product!.coverMediaId && catalog.imageStorageKey) {
      const coverId = await this.media.attachStorageKeyAsCover(
        scope,
        'product',
        id,
        catalog.imageStorageKey,
      );
      if (coverId) set.coverMediaId = coverId;
    }

    const updated = await this.c().products.findOneAndUpdate(
      { _id: id, householdId: scope.householdId },
      { $set: set },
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
