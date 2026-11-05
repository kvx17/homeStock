import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { randomBytes } from 'node:crypto';
import { API_TOKEN_PREFIX, API_TOKEN_SCOPES } from '@homestock/shared';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { hashToken } from '../common/crypto';
import { forbidden, notFound } from '../common/errors';
import type { AuthUser } from './auth.types';
import type { ApiTokenDoc, ApiTokenScope } from '../database/types';
import { AuditService } from '../audit/audit.service';

const DEFAULT_SCOPES: ApiTokenScope[] = [...API_TOKEN_SCOPES];

@Injectable()
export class TokensService {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  private c() {
    return cols(getDb());
  }

  newRawToken(): string {
    return `${API_TOKEN_PREFIX}${randomBytes(24).toString('base64url')}`;
  }

  async listForUser(householdId: ObjectId, userId: ObjectId) {
    const docs = await this.c()
      .apiTokens.find({
        householdId,
        userId,
        revokedAt: null,
      })
      .sort({ createdAt: -1 })
      .toArray();
    return docs.map((d) => this.toPublic(d));
  }

  async create(
    actor: AuthUser,
    householdId: ObjectId,
    input: { name: string; scopes?: ApiTokenScope[]; expiresAt?: string | null },
  ) {
    const raw = this.newRawToken();
    const now = new Date();
    const scopes = (input.scopes?.length ? input.scopes : DEFAULT_SCOPES) as ApiTokenScope[];
    const doc: ApiTokenDoc = {
      _id: new ObjectId(),
      householdId,
      userId: actor.id,
      name: input.name.trim(),
      tokenHash: hashToken(raw),
      prefix: raw.slice(0, 12),
      scopes,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: now,
      createdBy: actor.id,
    };
    await this.c().apiTokens.insertOne(doc);
    await this.audit.log({
      actorId: actor.id,
      action: 'pat.create',
      householdId,
      targetType: 'apiToken',
      targetId: doc._id.toHexString(),
      meta: { name: doc.name, scopes: doc.scopes },
    });
    return { token: raw, ...this.toPublic(doc) };
  }

  /** Owner always; household admin / super-admin may revoke any token in household. */
  async revokeAs(
    actor: AuthUser,
    householdId: ObjectId,
    tokenId: ObjectId,
    opts: { isHouseholdAdmin: boolean },
  ) {
    const doc = await this.c().apiTokens.findOne({ _id: tokenId, householdId });
    if (!doc || doc.revokedAt) notFound('Token');
    const isOwner = doc!.userId.equals(actor.id);
    if (!isOwner && !opts.isHouseholdAdmin && !actor.isSuperAdmin) {
      forbidden('Not your token');
    }
    await this.c().apiTokens.updateOne(
      { _id: tokenId },
      { $set: { revokedAt: new Date() } },
    );
    await this.audit.log({
      actorId: actor.id,
      action: 'pat.revoke',
      householdId,
      targetType: 'apiToken',
      targetId: tokenId.toHexString(),
    });
    return { ok: true };
  }

  async resolveBearer(raw: string): Promise<{
    user: AuthUser;
    householdId: ObjectId;
    membership: { householdId: ObjectId; role: 'admin' | 'member' };
    scopes: ApiTokenScope[];
    tokenId: ObjectId;
  } | null> {
    if (!raw.startsWith(API_TOKEN_PREFIX)) return null;
    const tokenHash = hashToken(raw);
    const doc = await this.c().apiTokens.findOne({ tokenHash });
    if (!doc || doc.revokedAt) return null;
    if (doc.expiresAt && doc.expiresAt.getTime() < Date.now()) return null;

    const user = await this.c().users.findOne({ _id: doc.userId });
    if (!user || user.disabledAt) return null;

    const m = await this.c().memberships.findOne({
      userId: user._id,
      householdId: doc.householdId,
    });
    if (!m && !user.isSuperAdmin) return null;

    const minuteAgo = Date.now() - 60_000;
    if (!doc.lastUsedAt || doc.lastUsedAt.getTime() < minuteAgo) {
      void this.c().apiTokens.updateOne(
        { _id: doc._id },
        { $set: { lastUsedAt: new Date() } },
      );
    }

    const role = m?.role ?? (user.isSuperAdmin ? 'admin' : 'member');
    return {
      user: {
        id: user._id,
        email: user.email,
        username: user.username,
        displayName: user.displayName,
        isSuperAdmin: user.isSuperAdmin,
        mustChangePassword: user.mustChangePassword,
      },
      householdId: doc.householdId,
      membership: { householdId: doc.householdId, role },
      scopes: doc.scopes,
      tokenId: doc._id,
    };
  }

  private toPublic(d: ApiTokenDoc) {
    return {
      id: d._id.toHexString(),
      name: d.name,
      prefix: d.prefix,
      scopes: d.scopes,
      expiresAt: d.expiresAt?.toISOString() ?? null,
      lastUsedAt: d.lastUsedAt?.toISOString() ?? null,
      createdAt: d.createdAt.toISOString(),
    };
  }
}
