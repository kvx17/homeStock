import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { SCHEMA_VERSION } from '@homestock/shared';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { notFound } from '../common/errors';
import type { HouseholdScope, StockUnit } from '../database/types';
import { StockService } from '../stock/stock.service';

@Injectable()
export class ShoppingService {
  constructor(@Inject(StockService) private readonly stock: StockService) {}

  private c() {
    return cols(getDb());
  }

  async list(scope: HouseholdScope) {
    const items = await this.c()
      .shoppingItems.find({ householdId: scope.householdId })
      .sort({ checkedAt: 1, sortOrder: 1 })
      .toArray();
    const productIds = [
      ...new Set(
        items
          .map((i) => i.productId)
          .filter((id): id is ObjectId => Boolean(id))
          .map((id) => id.toHexString()),
      ),
    ].map((hex) => new ObjectId(hex));
    const products = productIds.length
      ? await this.c()
          .products.find({ householdId: scope.householdId, _id: { $in: productIds } })
          .project({ name: 1, unit: 1 })
          .toArray()
      : [];
    const productById = new Map(products.map((p) => [p._id.toHexString(), p]));

    const lots = productIds.length
      ? await this.c()
          .stockLots.find({
            householdId: scope.householdId,
            productId: { $in: productIds },
            quantity: { $gt: 0 },
          })
          .project({ productId: 1, containerId: 1 })
          .toArray()
      : [];
    const containerIds = [
      ...new Set(
        lots
          .map((l) => l.containerId)
          .filter((c): c is ObjectId => Boolean(c))
          .map((c) => c.toHexString()),
      ),
    ].map((hex) => new ObjectId(hex));
    const containers = containerIds.length
      ? await this.c()
          .containers.find({ householdId: scope.householdId, _id: { $in: containerIds } })
          .project({ roomId: 1, ancestorIds: 1 })
          .toArray()
      : [];
    const containerById = new Map(containers.map((c) => [c._id.toHexString(), c]));
    const ancestorIds = containers.flatMap((c) => c.ancestorIds ?? []);
    if (ancestorIds.length) {
      const ancestors = await this.c()
        .containers.find({ householdId: scope.householdId, _id: { $in: ancestorIds } })
        .project({ roomId: 1, ancestorIds: 1 })
        .toArray();
      for (const a of ancestors) containerById.set(a._id.toHexString(), a);
    }
    const roomIds = [
      ...new Set(
        [...containerById.values()]
          .map((c) => c.roomId)
          .filter((r): r is ObjectId => Boolean(r))
          .map((r) => r.toHexString()),
      ),
    ].map((hex) => new ObjectId(hex));
    const rooms = roomIds.length
      ? await this.c()
          .rooms.find({ householdId: scope.householdId, _id: { $in: roomIds } })
          .project({ name: 1 })
          .toArray()
      : [];
    const roomName = new Map(rooms.map((r) => [r._id.toHexString(), r.name]));

    const roomForContainer = (containerId: ObjectId | null | undefined) => {
      if (!containerId) return null;
      const cur = containerById.get(containerId.toHexString());
      if (!cur) return null;
      if (cur.roomId) return roomName.get(cur.roomId.toHexString()) ?? null;
      for (const aid of cur.ancestorIds ?? []) {
        const a = containerById.get(aid.toHexString());
        if (a?.roomId) return roomName.get(a.roomId.toHexString()) ?? null;
      }
      return null;
    };

    const roomsByProduct = new Map<string, Set<string>>();
    for (const lot of lots) {
      const key = lot.productId.toHexString();
      const room = roomForContainer(lot.containerId);
      if (!room) continue;
      let set = roomsByProduct.get(key);
      if (!set) {
        set = new Set();
        roomsByProduct.set(key, set);
      }
      set.add(room);
    }

    return items.map((item) => {
      const product = item.productId
        ? productById.get(item.productId.toHexString())
        : undefined;
      const roomsList = item.productId
        ? [...(roomsByProduct.get(item.productId.toHexString()) ?? [])]
        : [];
      return {
        ...item,
        productName: product?.name ?? null,
        rooms: roomsList,
      };
    });
  }

  async create(
    scope: HouseholdScope,
    input: {
      productId?: string;
      label?: string;
      quantity?: number;
      unit?: StockUnit;
      marketId?: string;
    },
  ) {
    const now = new Date();
    const doc = {
      _id: new ObjectId(),
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      productId: input.productId ? new ObjectId(input.productId) : null,
      label: input.label,
      quantity: input.quantity ?? 1,
      unit: input.unit ?? 'piece',
      marketId: input.marketId ? new ObjectId(input.marketId) : null,
      checkedAt: null,
      sortOrder: Date.now(),
    };
    await this.c().shoppingItems.insertOne(doc);
    return doc;
  }

  async toggleCheck(scope: HouseholdScope, id: ObjectId, checked: boolean) {
    const res = await this.c().shoppingItems.findOneAndUpdate(
      { _id: id, householdId: scope.householdId },
      { $set: { checkedAt: checked ? new Date() : null, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!res) notFound('Shopping item');
    return res;
  }

  async update(
    scope: HouseholdScope,
    id: ObjectId,
    input: { quantity?: number; marketId?: string | null; label?: string },
  ) {
    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.quantity !== undefined) set.quantity = input.quantity;
    if (input.label !== undefined) set.label = input.label;
    if (input.marketId !== undefined) {
      set.marketId = input.marketId ? new ObjectId(input.marketId) : null;
    }
    const res = await this.c().shoppingItems.findOneAndUpdate(
      { _id: id, householdId: scope.householdId },
      { $set: set },
      { returnDocument: 'after' },
    );
    if (!res) notFound('Shopping item');
    return res;
  }

  async remove(scope: HouseholdScope, id: ObjectId) {
    const res = await this.c().shoppingItems.deleteOne({
      _id: id,
      householdId: scope.householdId,
    });
    if (!res.deletedCount) notFound('Shopping item');
    return { ok: true };
  }

  async markBought(
    scope: HouseholdScope,
    id: ObjectId,
    input: {
      quantity?: number;
      containerId?: string | null;
      expiresOn?: string;
      marketId?: string;
      priceCents?: number;
    },
  ) {
    const item = await this.c().shoppingItems.findOne({
      _id: id,
      householdId: scope.householdId,
    });
    if (!item) notFound('Shopping item');

    let productId = item!.productId?.toHexString();
    if (!productId && item!.label) {
      const created = await this.stock.add(scope, {
        name: item!.label,
        quantity: input.quantity ?? item!.quantity,
        unit: item!.unit,
        containerId: input.containerId,
        expiresOn: input.expiresOn,
        marketId: input.marketId ?? item!.marketId?.toHexString(),
        priceCents: input.priceCents,
      });
      await this.c().shoppingItems.deleteOne({ _id: id });
      return created;
    }

    const result = await this.stock.add(scope, {
      productId: productId!,
      quantity: input.quantity ?? item!.quantity,
      unit: item!.unit,
      containerId: input.containerId,
      expiresOn: input.expiresOn,
      marketId: input.marketId ?? item!.marketId?.toHexString(),
      priceCents: input.priceCents,
    });
    await this.c().shoppingItems.deleteOne({ _id: id });
    return result;
  }

  async addShortages(scope: HouseholdScope) {
    const inbox = await this.stock.inbox(scope);
    const created = [];
    for (const p of inbox.lowStock) {
      const existing = await this.c().shoppingItems.findOne({
        householdId: scope.householdId,
        productId: p._id,
        checkedAt: null,
      });
      if (existing) continue;
      const shortfall =
        typeof (p as { shortfall?: number }).shortfall === 'number'
          ? (p as { shortfall: number }).shortfall
          : Math.max(0, p.minQuantity - ((p as { onHand?: number }).onHand ?? 0));
      const quantity = Math.max(shortfall > 0 ? shortfall : 1, 0.01);
      created.push(
        await this.create(scope, {
          productId: p._id.toHexString(),
          quantity,
          unit: p.unit,
        }),
      );
    }
    return { created: created.length, items: created };
  }
}
