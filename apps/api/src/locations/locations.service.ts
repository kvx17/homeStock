import { HttpStatus, Injectable } from '@nestjs/common';
import { ClientSession, ObjectId } from 'mongodb';
import {
  MAX_CONTAINER_DEPTH,
  SCHEMA_VERSION,
  buildSearchText,
  generatePublicCode,
} from '@homestock/shared';
import { cols } from '../database/collections';
import { getClient, getDb } from '../database/mongo';
import { AppError, conflict, notFound } from '../common/errors';
import type { ContainerKind, HouseholdScope } from '../database/types';

@Injectable()
export class LocationsService {
  private c() {
    return cols(getDb());
  }

  private scopeFilter(scope: HouseholdScope) {
    return { householdId: scope.householdId };
  }

  // —— Rooms ——
  async listRooms(scope: HouseholdScope) {
    return this.c()
      .rooms.find(this.scopeFilter(scope))
      .sort({ sortOrder: 1, name: 1 })
      .toArray();
  }

  async createRoom(scope: HouseholdScope, input: { name: string; sortOrder?: number }) {
    const now = new Date();
    const doc = {
      _id: new ObjectId(),
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      name: input.name,
      sortOrder: input.sortOrder ?? Date.now(),
      searchText: buildSearchText(input.name),
    };
    await this.c().rooms.insertOne(doc);
    return doc;
  }

  async updateRoom(
    scope: HouseholdScope,
    id: ObjectId,
    input: { name?: string; sortOrder?: number },
  ) {
    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) {
      set.name = input.name;
      set.searchText = buildSearchText(input.name);
    }
    if (input.sortOrder !== undefined) set.sortOrder = input.sortOrder;
    const res = await this.c().rooms.findOneAndUpdate(
      { _id: id, ...this.scopeFilter(scope) },
      { $set: set },
      { returnDocument: 'after' },
    );
    if (!res) notFound('Room');
    return res;
  }

  async deleteRoom(scope: HouseholdScope, id: ObjectId) {
    const top = await this.c().containers.countDocuments({
      ...this.scopeFilter(scope),
      roomId: id,
    });
    if (top > 0) conflict('Room still has containers');
    const res = await this.c().rooms.deleteOne({ _id: id, ...this.scopeFilter(scope) });
    if (!res.deletedCount) notFound('Room');
    return { ok: true };
  }

  // —— Containers ——
  async listContainers(scope: HouseholdScope, parentId?: ObjectId | null, roomId?: ObjectId) {
    const filter: Record<string, unknown> = { ...this.scopeFilter(scope) };
    if (parentId) filter.parentId = parentId;
    else if (roomId) {
      filter.roomId = roomId;
      filter.parentId = null;
    } else if (parentId === null) {
      filter.parentId = null;
    }
    return this.c()
      .containers.find(filter)
      .sort({ sortOrder: 1, name: 1 })
      .toArray();
  }

  async getContainer(scope: HouseholdScope, id: ObjectId) {
    const doc = await this.c().containers.findOne({ _id: id, ...this.scopeFilter(scope) });
    if (!doc) notFound('Container');
    return doc;
  }

  async breadcrumb(scope: HouseholdScope, id: ObjectId) {
    const container = await this.getContainer(scope, id);
    const ancestors = container.ancestorIds.length
      ? await this.c()
          .containers.find({
            ...this.scopeFilter(scope),
            _id: { $in: container.ancestorIds },
          })
          .toArray()
      : [];
    const byId = new Map(ancestors.map((a) => [a._id.toHexString(), a]));
    const chain = container.ancestorIds
      .map((aid) => byId.get(aid.toHexString()))
      .filter(Boolean);
    let room = null;
    const roomId = container.roomId ?? chain[0]?.roomId;
    if (roomId) {
      room = await this.c().rooms.findOne({ _id: roomId, ...this.scopeFilter(scope) });
    }
    return { room, ancestors: chain, container };
  }

  async createContainer(
    scope: HouseholdScope,
    input: {
      name: string;
      kind: ContainerKind;
      roomId?: string;
      parentId?: string;
      sortOrder?: number;
    },
  ) {
    const now = new Date();
    let parentId: ObjectId | null = null;
    let roomId: ObjectId | null = null;
    let ancestorIds: ObjectId[] = [];
    let depth = 0;

    if (input.parentId) {
      const parent = await this.getContainer(scope, new ObjectId(input.parentId));
      if (parent.depth + 1 > MAX_CONTAINER_DEPTH) conflict('Max container depth exceeded');
      parentId = parent._id;
      ancestorIds = [...parent.ancestorIds, parent._id];
      depth = parent.depth + 1;
      roomId = parent.roomId ?? null;
      // Walk up to find roomId if nested
      if (!roomId && parent.ancestorIds.length) {
        const top = await this.c().containers.findOne({
          _id: parent.ancestorIds[0],
          ...this.scopeFilter(scope),
        });
        roomId = top?.roomId ?? null;
      }
    } else if (input.roomId) {
      const room = await this.c().rooms.findOne({
        _id: new ObjectId(input.roomId),
        ...this.scopeFilter(scope),
      });
      if (!room) notFound('Room');
      roomId = room!._id;
    } else {
      conflict('roomId or parentId required');
    }

    const doc = {
      _id: new ObjectId(),
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      name: input.name,
      kind: input.kind,
      roomId: parentId ? null : roomId,
      parentId,
      ancestorIds,
      depth,
      sortOrder: input.sortOrder ?? Date.now(),
      publicCode: generatePublicCode(),
      searchText: buildSearchText(input.name, input.kind),
    };
    await this.c().containers.insertOne(doc);
    return doc;
  }

  async updateContainer(
    scope: HouseholdScope,
    id: ObjectId,
    input: { name?: string; kind?: ContainerKind; sortOrder?: number },
  ) {
    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.kind !== undefined) set.kind = input.kind;
    if (input.sortOrder !== undefined) set.sortOrder = input.sortOrder;
    if (input.name !== undefined || input.kind !== undefined) {
      const current = await this.getContainer(scope, id);
      set.searchText = buildSearchText(
        (input.name as string) ?? current.name,
        (input.kind as string) ?? current.kind,
      );
    }
    const res = await this.c().containers.findOneAndUpdate(
      { _id: id, ...this.scopeFilter(scope) },
      { $set: set },
      { returnDocument: 'after' },
    );
    if (!res) notFound('Container');
    return res;
  }

  async moveContainer(
    scope: HouseholdScope,
    id: ObjectId,
    input: { parentId?: string | null; roomId?: string },
  ) {
    const client = getClient();
    const session = client.startSession();
    try {
      let result = null;
      await session.withTransaction(async () => {
        result = await this.moveInTransaction(scope, id, input, session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  private async moveInTransaction(
    scope: HouseholdScope,
    id: ObjectId,
    input: { parentId?: string | null; roomId?: string },
    session: ClientSession,
  ) {
    const container = await this.c().containers.findOne(
      { _id: id, ...this.scopeFilter(scope) },
      { session },
    );
    if (!container) notFound('Container');

    let newParentId: ObjectId | null = null;
    let newRoomId: ObjectId | null = null;
    let newAncestors: ObjectId[] = [];
    let newDepth = 0;

    if (input.parentId) {
      const parent = await this.c().containers.findOne(
        { _id: new ObjectId(input.parentId), ...this.scopeFilter(scope) },
        { session },
      );
      if (!parent) notFound('Parent container');
      if (
        parent!._id.equals(id) ||
        parent!.ancestorIds.some((a) => a.equals(id))
      ) {
        conflict('Cannot move container into itself or a descendant');
      }
      newParentId = parent!._id;
      newAncestors = [...parent!.ancestorIds, parent!._id];
      newDepth = parent!.depth + 1;
      newRoomId = null;
    } else if (input.roomId) {
      const room = await this.c().rooms.findOne(
        { _id: new ObjectId(input.roomId), ...this.scopeFilter(scope) },
        { session },
      );
      if (!room) notFound('Room');
      newRoomId = room!._id;
      newParentId = null;
      newAncestors = [];
      newDepth = 0;
    } else {
      conflict('parentId or roomId required');
    }

    const subtree = await this.c()
      .containers.find(
        {
          ...this.scopeFilter(scope),
          $or: [{ _id: id }, { ancestorIds: id }],
        },
        { session },
      )
      .toArray();

    const depthDelta = newDepth - container!.depth;
    for (const node of subtree) {
      if (node._id.equals(id)) {
        if (newDepth > MAX_CONTAINER_DEPTH) conflict('Max container depth exceeded');
        await this.c().containers.updateOne(
          { _id: node._id },
          {
            $set: {
              parentId: newParentId,
              roomId: newParentId ? null : newRoomId,
              ancestorIds: newAncestors,
              depth: newDepth,
              updatedAt: new Date(),
            },
          },
          { session },
        );
      } else {
        const idx = node.ancestorIds.findIndex((a) => a.equals(id));
        const kept = node.ancestorIds.slice(idx);
        const ancestors = [...newAncestors, ...kept];
        const depth = newDepth + (node.depth - container!.depth);
        if (depth > MAX_CONTAINER_DEPTH) conflict('Max container depth exceeded');
        await this.c().containers.updateOne(
          { _id: node._id },
          {
            $set: {
              ancestorIds: ancestors,
              depth,
              updatedAt: new Date(),
            },
          },
          { session },
        );
      }
    }
    void depthDelta;
    return this.c().containers.findOne({ _id: id }, { session });
  }

  async deleteContainer(scope: HouseholdScope, id: ObjectId) {
    const children = await this.c().containers.countDocuments({
      ...this.scopeFilter(scope),
      parentId: id,
    });
    if (children > 0) conflict('Container has child containers');
    const items = await this.c().items.countDocuments({
      ...this.scopeFilter(scope),
      containerId: id,
    });
    if (items > 0) conflict('Container still has items');
    const lots = await this.c().stockLots.countDocuments({
      ...this.scopeFilter(scope),
      containerId: id,
      quantity: { $gt: 0 },
    });
    if (lots > 0) conflict('Container still has stock');
    const res = await this.c().containers.deleteOne({ _id: id, ...this.scopeFilter(scope) });
    if (!res.deletedCount) notFound('Container');
    return { ok: true };
  }

  async findByPublicCode(
    scope: HouseholdScope,
    code: string,
    opts: { userId: ObjectId; isSuperAdmin: boolean },
  ) {
    const container = await this.c().containers.findOne({
      publicCode: code,
      ...this.scopeFilter(scope),
    });
    if (container) return { type: 'container' as const, doc: container };
    const item = await this.c().items.findOne({
      publicCode: code,
      ...this.scopeFilter(scope),
    });
    if (item) return { type: 'item' as const, doc: item };

    const otherContainer = await this.c().containers.findOne({ publicCode: code });
    const otherItem = otherContainer
      ? null
      : await this.c().items.findOne({ publicCode: code });
    const other = otherContainer ?? otherItem;
    if (other) {
      let canSwitch = opts.isSuperAdmin;
      if (!canSwitch) {
        const m = await this.c().memberships.findOne({
          userId: opts.userId,
          householdId: other.householdId,
        });
        canSwitch = !!m;
      }
      if (canSwitch) {
        throw new AppError('Label is in another household', HttpStatus.CONFLICT, {
          code: 'WRONG_HOUSEHOLD',
          householdId: other.householdId.toHexString(),
        });
      }
    }
    notFound('Label');
  }

  async graphData(scope: HouseholdScope) {
    const [rooms, containers, items, lots, products] = await Promise.all([
      this.listRooms(scope),
      this.c().containers.find(this.scopeFilter(scope)).toArray(),
      this.c().items.find(this.scopeFilter(scope)).project({ name: 1, containerId: 1 }).toArray(),
      this.c()
        .stockLots.find({ ...this.scopeFilter(scope), quantity: { $gt: 0 } })
        .project({ productId: 1, containerId: 1, expiresOn: 1, quantity: 1, unit: 1 })
        .toArray(),
      this.c().products.find(this.scopeFilter(scope)).project({ name: 1 }).toArray(),
    ]);
    const productNames = new Map(products.map((p) => [p._id.toHexString(), p.name]));
    return { rooms, containers, items, lots, productNames: Object.fromEntries(productNames) };
  }
}
