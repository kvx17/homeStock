import { Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { MARKET_KINDS, SCHEMA_VERSION } from '@homestock/shared';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { notFound } from '../common/errors';
import type { HouseholdScope, MarketKind } from '../database/types';

const BUILTIN = new Set<string>(MARKET_KINDS);
/** Accept legacy grocery as supermarket alias in kind lists. */
const LEGACY_ALIASES: Record<string, string> = { grocery: 'supermarket' };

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

  /** Built-in + household custom kinds for the Markets UI dropdown. */
  async listKinds(scope: HouseholdScope): Promise<string[]> {
    const household = await this.c().households.findOne({ _id: scope.householdId });
    const custom = (household?.customMarketKinds ?? [])
      .map((k) => LEGACY_ALIASES[k] ?? k)
      .filter(Boolean);
    const fromMarkets = await this.c()
      .markets.find({ householdId: scope.householdId })
      .project({ kind: 1 })
      .toArray();
    const used = fromMarkets.map((m) => LEGACY_ALIASES[m.kind] ?? m.kind);
    const ordered = [
      ...MARKET_KINDS,
      ...[...new Set([...custom, ...used])].filter((k) => !BUILTIN.has(k) && k !== 'grocery'),
    ];
    return [...new Set(ordered)];
  }

  private normalizeKind(kind: string): string {
    const k = kind.trim().toLowerCase();
    return LEGACY_ALIASES[k] ?? k;
  }

  private async rememberCustomKind(scope: HouseholdScope, kind: string) {
    const normalized = this.normalizeKind(kind);
    if (BUILTIN.has(normalized) || normalized === 'grocery') return;
    await this.c().households.updateOne(
      { _id: scope.householdId },
      {
        $addToSet: { customMarketKinds: normalized },
        $set: { updatedAt: new Date() },
      },
    );
  }

  async create(
    scope: HouseholdScope,
    input: { name: string; kind: MarketKind; presetKey?: string; active?: boolean },
  ) {
    const kind = this.normalizeKind(input.kind);
    await this.rememberCustomKind(scope, kind);
    const now = new Date();
    const doc = {
      _id: new ObjectId(),
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      name: input.name,
      kind,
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
    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.active !== undefined) set.active = input.active;
    if (input.kind !== undefined) {
      const kind = this.normalizeKind(input.kind);
      await this.rememberCustomKind(scope, kind);
      set.kind = kind;
    }
    const res = await this.c().markets.findOneAndUpdate(
      { _id: id, householdId: scope.householdId },
      { $set: set },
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
