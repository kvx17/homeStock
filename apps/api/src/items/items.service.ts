import { promises as fs } from 'node:fs';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { SCHEMA_VERSION, buildSearchText, generatePublicCode } from '@homestock/shared';
import { env } from '../config/env';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { notFound } from '../common/errors';
import type { FieldType, HouseholdScope } from '../database/types';

@Injectable()
export class ItemsService {
  private c() {
    return cols(getDb());
  }

  async listFieldDefinitions(scope: HouseholdScope) {
    return this.c()
      .fieldDefinitions.find({ householdId: scope.householdId })
      .sort({ label: 1 })
      .toArray();
  }

  async createFieldDefinition(
    scope: HouseholdScope,
    input: {
      key: string;
      label: string;
      type: FieldType;
      options?: string[];
      unit?: string;
      showInTable?: boolean;
      appliesTo?: {
        mode: 'all' | 'container' | 'tag';
        containerId?: string;
        tag?: string;
      };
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
      key: input.key,
      label: input.label,
      type: input.type,
      options: input.options,
      unit: input.unit,
      showInTable: input.showInTable ?? true,
      appliesTo: {
        mode: input.appliesTo?.mode ?? 'all',
        containerId: input.appliesTo?.containerId
          ? new ObjectId(input.appliesTo.containerId)
          : undefined,
        tag: input.appliesTo?.tag,
      },
    };
    await this.c().fieldDefinitions.insertOne(doc);
    return doc;
  }

  async updateFieldDefinition(
    scope: HouseholdScope,
    id: ObjectId,
    input: {
      label?: string;
      type?: FieldType;
      options?: string[] | null;
      unit?: string | null;
      showInTable?: boolean;
      appliesTo?: {
        mode: 'all' | 'container' | 'tag';
        containerId?: string;
        tag?: string;
      };
    },
  ) {
    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.label !== undefined) set.label = input.label;
    if (input.type !== undefined) set.type = input.type;
    if (input.options !== undefined) set.options = input.options ?? undefined;
    if (input.unit !== undefined) set.unit = input.unit || undefined;
    if (input.showInTable !== undefined) set.showInTable = input.showInTable;
    if (input.appliesTo !== undefined) {
      set.appliesTo = {
        mode: input.appliesTo.mode,
        containerId: input.appliesTo.containerId
          ? new ObjectId(input.appliesTo.containerId)
          : undefined,
        tag: input.appliesTo.tag,
      };
    }
    const res = await this.c().fieldDefinitions.findOneAndUpdate(
      { _id: id, householdId: scope.householdId },
      { $set: set },
      { returnDocument: 'after' },
    );
    if (!res) notFound('Field');
    return res;
  }

  async deleteFieldDefinition(scope: HouseholdScope, id: ObjectId) {
    const res = await this.c().fieldDefinitions.deleteOne({
      _id: id,
      householdId: scope.householdId,
    });
    if (!res.deletedCount) notFound('Field');
    return { ok: true };
  }

  async listItems(scope: HouseholdScope, containerId?: ObjectId) {
    const filter: Record<string, unknown> = { householdId: scope.householdId };
    if (containerId) filter.containerId = containerId;
    return this.c().items.find(filter).sort({ name: 1 }).toArray();
  }

  async getItem(scope: HouseholdScope, id: ObjectId) {
    const doc = await this.c().items.findOne({ _id: id, householdId: scope.householdId });
    if (!doc) notFound('Item');
    return doc;
  }

  async createItem(
    scope: HouseholdScope,
    input: {
      containerId: string;
      name: string;
      tags?: string[];
      notes?: string;
      attributes?: Record<string, unknown>;
    },
  ) {
    const container = await this.c().containers.findOne({
      _id: new ObjectId(input.containerId),
      householdId: scope.householdId,
    });
    if (!container) notFound('Container');
    const now = new Date();
    const doc = {
      _id: new ObjectId(),
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      containerId: container!._id,
      name: input.name,
      tags: input.tags ?? [],
      notes: input.notes,
      attributes: input.attributes ?? {},
      coverMediaId: null,
      publicCode: generatePublicCode(),
      searchText: buildSearchText(input.name, ...(input.tags ?? []), input.notes),
    };
    await this.c().items.insertOne(doc);
    return doc;
  }

  async updateItem(
    scope: HouseholdScope,
    id: ObjectId,
    input: {
      name?: string;
      tags?: string[];
      notes?: string | null;
      attributes?: Record<string, unknown>;
      containerId?: string;
      coverMediaId?: string | null;
    },
  ) {
    const current = await this.getItem(scope, id);
    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.tags !== undefined) set.tags = input.tags;
    if (input.notes !== undefined) set.notes = input.notes;
    if (input.attributes !== undefined) set.attributes = input.attributes;
    if (input.containerId !== undefined) {
      const container = await this.c().containers.findOne({
        _id: new ObjectId(input.containerId),
        householdId: scope.householdId,
      });
      if (!container) notFound('Container');
      set.containerId = container!._id;
    }
    if (input.coverMediaId !== undefined) {
      set.coverMediaId = input.coverMediaId ? new ObjectId(input.coverMediaId) : null;
    }
    const name = (set.name as string) ?? current.name;
    const tags = (set.tags as string[]) ?? current.tags;
    const notes = (set.notes as string | null | undefined) ?? current.notes;
    set.searchText = buildSearchText(name, ...tags, notes ?? undefined);

    const res = await this.c().items.findOneAndUpdate(
      { _id: id, householdId: scope.householdId },
      { $set: set },
      { returnDocument: 'after' },
    );
    return res;
  }

  async deleteItem(scope: HouseholdScope, id: ObjectId) {
    const media = await this.c()
      .media.find({
        householdId: scope.householdId,
        ownerType: 'item',
        ownerId: id,
      })
      .toArray();
    for (const m of media) {
      if (/^[a-f0-9]+$/i.test(m.storageKey)) {
        for (const variant of ['original', 'card', 'thumb'] as const) {
          await fs.unlink(path.join(env.uploadDir, variant, `${m.storageKey}.jpg`)).catch(() => {});
        }
      }
    }
    if (media.length) {
      await this.c().media.deleteMany({
        householdId: scope.householdId,
        ownerType: 'item',
        ownerId: id,
      });
    }
    const res = await this.c().items.deleteOne({ _id: id, householdId: scope.householdId });
    if (!res.deletedCount) notFound('Item');
    return { ok: true };
  }

  async saveTableLayout(
    scope: HouseholdScope,
    containerId: ObjectId,
    columns: string[],
    hidden: string[],
  ) {
    const now = new Date();
    await this.c().tableLayouts.updateOne(
      {
        householdId: scope.householdId,
        userId: scope.userId,
        containerId,
      },
      {
        $set: {
          columns,
          hidden,
          updatedAt: now,
        },
        $setOnInsert: {
          _id: new ObjectId(),
          householdId: scope.householdId,
          userId: scope.userId,
          containerId,
          schemaVersion: SCHEMA_VERSION,
          createdAt: now,
          createdBy: scope.userId,
        },
      },
      { upsert: true },
    );
    return { ok: true };
  }

  async getTableLayout(scope: HouseholdScope, containerId: ObjectId) {
    return this.c().tableLayouts.findOne({
      householdId: scope.householdId,
      userId: scope.userId,
      containerId,
    });
  }
}
