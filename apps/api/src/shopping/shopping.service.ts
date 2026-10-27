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
    return items;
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
      containerId?: string;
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
      created.push(
        await this.create(scope, {
          productId: p._id.toHexString(),
          quantity: Math.max(1, p.minQuantity),
          unit: p.unit,
        }),
      );
    }
    return created;
  }
}
