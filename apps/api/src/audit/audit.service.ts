import { Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';

@Injectable()
export class AuditService {
  async log(input: {
    actorId?: ObjectId;
    action: string;
    targetType?: string;
    targetId?: string;
    householdId?: ObjectId;
    ip?: string;
    meta?: Record<string, unknown>;
  }) {
    await cols(getDb()).auditEvents.insertOne({
      _id: new ObjectId(),
      ...input,
      createdAt: new Date(),
    });
  }

  async list(householdId: ObjectId | undefined, limit = 100) {
    const filter = householdId ? { householdId } : {};
    return cols(getDb())
      .auditEvents.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
  }
}
