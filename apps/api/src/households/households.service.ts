import { Inject, Injectable } from '@nestjs/common';
import { MongoServerError, ObjectId } from 'mongodb';
import {
  MARKET_PRESETS,
  SCHEMA_VERSION,
  accountFields,
  accountLabel,
  type AccountIdentity,
} from '@homestock/shared';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { hashPassword, hashToken, newSessionToken } from '../common/crypto';
import { conflict, forbidden, notFound } from '../common/errors';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import type { MembershipRole, UserDoc } from '../database/types';

function defaultDisplayName(identity: AccountIdentity): string {
  const label = accountLabel(identity);
  const at = label.indexOf('@');
  return at === -1 ? label : label.slice(0, at);
}

function inviteIdentity(invite: { email?: string; username?: string }): AccountIdentity {
  if (invite.email) return { kind: 'email', email: invite.email };
  if (invite.username) return { kind: 'username', username: invite.username };
  notFound('Invite');
}

@Injectable()
export class HouseholdsService {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  private c() {
    return cols(getDb());
  }

  async create(
    actor: AuthUser,
    input: {
      name: string;
      timezone?: string;
      locale?: 'sk' | 'en';
      adminLogin?: AccountIdentity;
      adminDisplayName?: string;
      adminPassword?: string;
    },
  ) {
    if (!actor.isSuperAdmin) forbidden();
    const now = new Date();
    const householdId = new ObjectId();
    await this.c().households.insertOne({
      _id: householdId,
      name: input.name,
      timezone: input.timezone ?? 'Europe/Bratislava',
      currency: 'EUR',
      locale: input.locale ?? 'sk',
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
    });

    let adminId = actor.id;
    if (input.adminLogin) {
      let user = await this.c().users.findOne(accountFields(input.adminLogin));
      if (!user) {
        if (!input.adminPassword) conflict('adminPassword required for new user');
        adminId = new ObjectId();
        await this.insertUser({
          _id: adminId,
          ...accountFields(input.adminLogin),
          passwordHash: await hashPassword(input.adminPassword!),
          displayName: input.adminDisplayName ?? defaultDisplayName(input.adminLogin),
          isSuperAdmin: false,
          mustChangePassword: true,
          createdAt: now,
          updatedAt: now,
        });
      } else {
        adminId = user._id;
      }
      await this.c().memberships.updateOne(
        { userId: adminId, householdId },
        {
          $setOnInsert: {
            _id: new ObjectId(),
            userId: adminId,
            householdId,
            role: 'admin' as MembershipRole,
            createdAt: now,
          },
        },
        { upsert: true },
      );
    }

    await this.c().markets.insertMany(
      MARKET_PRESETS.map((p) => ({
        _id: new ObjectId(),
        householdId,
        schemaVersion: SCHEMA_VERSION,
        createdAt: now,
        updatedAt: now,
        createdBy: adminId,
        name: p.name,
        kind: p.kind,
        presetKey: p.key,
        active: true,
      })),
    );

    await this.audit.log({
      actorId: actor.id,
      action: 'household.create',
      householdId,
      targetType: 'household',
      targetId: householdId.toHexString(),
    });

    return this.c().households.findOne({ _id: householdId });
  }

  async list(actor: AuthUser) {
    if (!actor.isSuperAdmin) forbidden();
    return this.c().households.find({}).sort({ name: 1 }).toArray();
  }

  async createInvite(
    actor: AuthUser,
    householdId: ObjectId,
    identity: AccountIdentity,
    role: MembershipRole,
  ) {
    const membership = await this.c().memberships.findOne({
      userId: actor.id,
      householdId,
    });
    if (!actor.isSuperAdmin && membership?.role !== 'admin') forbidden();

    const token = newSessionToken();
    const now = new Date();
    await this.c().invites.insertOne({
      _id: new ObjectId(),
      householdId,
      ...accountFields(identity),
      role,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      createdBy: actor.id,
      createdAt: now,
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'invite.create',
      householdId,
      meta: { login: accountLabel(identity) },
    });
    return {
      token,
      login: accountLabel(identity),
      role,
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    };
  }

  async redeemInvite(input: {
    token: string;
    displayName: string;
    password: string;
  }) {
    const invite = await this.c().invites.findOne({
      tokenHash: hashToken(input.token),
      redeemedAt: { $in: [null, undefined] },
    });
    if (!invite || invite.expiresAt.getTime() < Date.now()) {
      notFound('Invite');
    }

    const identity = inviteIdentity(invite!);
    const now = new Date();
    let user = await this.c().users.findOne(accountFields(identity));
    if (!user) {
      const userId = new ObjectId();
      await this.insertUser({
        _id: userId,
        ...accountFields(identity),
        passwordHash: await hashPassword(input.password),
        displayName: input.displayName,
        isSuperAdmin: false,
        mustChangePassword: false,
        createdAt: now,
        updatedAt: now,
      });
      user = (await this.c().users.findOne({ _id: userId }))!;
    } else {
      // Existing user joining — verify they set password only if new; still add membership
      await this.c().users.updateOne(
        { _id: user._id },
        { $set: { displayName: input.displayName, updatedAt: now } },
      );
    }

    await this.c().memberships.updateOne(
      { userId: user._id, householdId: invite!.householdId },
      {
        $setOnInsert: {
          _id: new ObjectId(),
          userId: user._id,
          householdId: invite!.householdId,
          role: invite!.role,
          createdAt: now,
        },
      },
      { upsert: true },
    );
    await this.c().invites.updateOne(
      { _id: invite!._id },
      { $set: { redeemedAt: now } },
    );
    await this.audit.log({
      actorId: user._id,
      action: 'invite.redeem',
      householdId: invite!.householdId,
    });
    return { ok: true, householdId: invite!.householdId.toHexString() };
  }

  async listMembers(householdId: ObjectId) {
    const memberships = await this.c().memberships.find({ householdId }).toArray();
    const users = await this.c()
      .users.find({ _id: { $in: memberships.map((m) => m.userId) } })
      .toArray();
    return memberships.map((m) => {
      const u = users.find((x) => x._id.equals(m.userId));
      return {
        userId: m.userId.toHexString(),
        email: u?.email,
        username: u?.username,
        displayName: u?.displayName,
        role: m.role,
      };
    });
  }

  async createMember(
    actor: AuthUser,
    householdId: ObjectId,
    input: {
      login: AccountIdentity;
      displayName: string;
      password: string;
      role: MembershipRole;
      mustChangePassword?: boolean;
    },
  ) {
    const membership = await this.c().memberships.findOne({
      userId: actor.id,
      householdId,
    });
    if (!actor.isSuperAdmin && membership?.role !== 'admin') forbidden();

    const now = new Date();
    let user = await this.c().users.findOne(accountFields(input.login));
    let created = false;

    if (user) {
      const existing = await this.c().memberships.findOne({
        userId: user._id,
        householdId,
      });
      if (existing) conflict('User is already a member of this household');
      await this.c().users.updateOne(
        { _id: user._id },
        { $set: { displayName: input.displayName, updatedAt: now } },
      );
    } else {
      const userId = new ObjectId();
      await this.insertUser({
        _id: userId,
        ...accountFields(input.login),
        passwordHash: await hashPassword(input.password),
        displayName: input.displayName,
        isSuperAdmin: false,
        mustChangePassword: input.mustChangePassword ?? true,
        createdAt: now,
        updatedAt: now,
      });
      user = (await this.c().users.findOne({ _id: userId }))!;
      created = true;
    }

    await this.c().memberships.insertOne({
      _id: new ObjectId(),
      userId: user!._id,
      householdId,
      role: input.role,
      createdAt: now,
    });

    await this.audit.log({
      actorId: actor.id,
      action: created ? 'member.create' : 'member.add',
      householdId,
      targetType: 'user',
      targetId: user!._id.toHexString(),
      meta: { login: accountLabel(input.login), role: input.role, created },
    });

    return {
      userId: user!._id.toHexString(),
      email: user!.email,
      username: user!.username,
      displayName: input.displayName,
      role: input.role,
      created,
      mustChangePassword: created ? (input.mustChangePassword ?? true) : false,
    };
  }

  private async insertUser(doc: UserDoc): Promise<void> {
    try {
      await this.c().users.insertOne(doc);
    } catch (err) {
      if (err instanceof MongoServerError && err.code === 11000) {
        conflict('Email or username is already in use');
      }
      throw err;
    }
  }

  async get(householdId: ObjectId) {
    const h = await this.c().households.findOne({ _id: householdId });
    if (!h) notFound('Household');
    return h;
  }
}
