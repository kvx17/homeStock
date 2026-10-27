import { Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { SCHEMA_VERSION } from '@homestock/shared';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { notFound } from '../common/errors';
import type { HouseholdScope, MarketKind } from '../database/types';

@Injectable()
export class MarketsService {
  private c() {
    return cols(getDb());
  }

  async list(scope: HouseholdScope) {
    return this.c()
      .markets.find({ householdId: scope.householdId })
      .sort({ name: 1 })
      .toArray();
  }

  async create(
    scope: HouseholdScope,
    input: { name: string; kind: MarketKind; presetKey?: string; active?: boolean },
  ) {
    const now = new Date();
    const doc = {
      _id: new ObjectId(),
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      name: input.name,
      kind: input.kind,
      presetKey: input.presetKey,
      active: input.active ?? true,
    };
    await this.c().markets.insertOne(doc);
    return doc;
  }

  async update(
    scope: HouseholdScope,
    id: ObjectId,
    input: Partial<{ name: string; kind: MarketKind; active: boolean }>,
  ) {
    const res = await this.c().markets.findOneAndUpdate(
      { _id: id, householdId: scope.householdId },
      { $set: { ...input, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!res) notFound('Market');
    return res;
  }

  async remove(scope: HouseholdScope, id: ObjectId) {
    const res = await this.c().markets.deleteOne({ _id: id, householdId: scope.householdId });
    if (!res.deletedCount) notFound('Market');
    return { ok: true };
  }
}
