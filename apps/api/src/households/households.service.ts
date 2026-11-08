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
import { hashPassword, hashToken, newSessionToken, verifyPassword } from '../common/crypto';
import { conflict, forbidden, notFound, unauthorized } from '../common/errors';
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
      adminLogin: AccountIdentity;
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
      locale: input.locale ?? 'en',
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
    });

    let adminId = actor.id;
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
      // Existing account: prove password; never overwrite their display name.
      const ok = await verifyPassword(user.passwordHash, input.password);
      if (!ok) unauthorized('Invalid email, username, or password');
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

  async listInvites(actor: AuthUser, householdId: ObjectId) {
    await this.assertHouseholdAdmin(actor, householdId);
    const now = new Date();
    const invites = await this.c()
      .invites.find({
        householdId,
        redeemedAt: { $in: [null, undefined] },
        expiresAt: { $gt: now },
      })
      .sort({ createdAt: -1 })
      .toArray();
    return invites.map((inv) => ({
      id: inv._id.toHexString(),
      login: accountLabel(inviteIdentity(inv)),
      role: inv.role,
      expiresAt: inv.expiresAt,
      createdAt: inv.createdAt,
    }));
  }

  async revokeInvite(actor: AuthUser, householdId: ObjectId, inviteId: ObjectId) {
    await this.assertHouseholdAdmin(actor, householdId);
    const res = await this.c().invites.deleteOne({
      _id: inviteId,
      householdId,
      redeemedAt: { $in: [null, undefined] },
    });
    if (!res.deletedCount) notFound('Invite');
    await this.audit.log({
      actorId: actor.id,
      action: 'invite.revoke',
      householdId,
      targetType: 'invite',
      targetId: inviteId.toHexString(),
    });
    return { ok: true };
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
      displayName?: string;
      password?: string;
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
      // Existing account: membership only — keep their display name and password.
    } else {
      if (!input.password) conflict('Password required for new user');
      if (!input.displayName?.trim()) conflict('Display name required for new user');
      const userId = new ObjectId();
      await this.insertUser({
        _id: userId,
        ...accountFields(input.login),
        passwordHash: await hashPassword(input.password!),
        displayName: input.displayName!,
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
      displayName: user!.displayName,
      role: input.role,
      created,
      mustChangePassword: created ? (input.mustChangePassword ?? true) : false,
    };
  }

  async updateMember(
    actor: AuthUser,
    householdId: ObjectId,
    targetUserId: ObjectId,
    role: MembershipRole,
  ) {
    await this.assertHouseholdAdmin(actor, householdId);
    const target = await this.c().memberships.findOne({ userId: targetUserId, householdId });
    if (!target) notFound('Member');

    if (target.role === 'admin' && role !== 'admin') {
      await this.assertNotLastAdmin(householdId, targetUserId);
    }

    await this.c().memberships.updateOne(
      { userId: targetUserId, householdId },
      { $set: { role } },
    );
    await this.audit.log({
      actorId: actor.id,
      action: 'member.update',
      householdId,
      targetType: 'user',
      targetId: targetUserId.toHexString(),
      meta: { role },
    });
    return this.listMembers(householdId).then((list) =>
      list.find((m) => m.userId === targetUserId.toHexString()),
    );
  }

  async removeMember(actor: AuthUser, householdId: ObjectId, targetUserId: ObjectId) {
    const isSelf = actor.id.equals(targetUserId);
    if (!isSelf) {
      await this.assertHouseholdAdmin(actor, householdId);
    } else {
      // Self-leave: must be a member of this household (or super-admin acting in it).
      const selfMembership = await this.c().memberships.findOne({
        userId: actor.id,
        householdId,
      });
      if (!selfMembership && !actor.isSuperAdmin) forbidden();
    }

    const target = await this.c().memberships.findOne({ userId: targetUserId, householdId });
    if (!target) notFound('Member');
    if (target.role === 'admin') {
      await this.assertNotLastAdmin(householdId, targetUserId);
    }

    await this.c().memberships.deleteOne({ userId: targetUserId, householdId });
    await this.c().sessions.deleteMany({
      userId: targetUserId,
      activeHouseholdId: householdId,
    });
    await this.audit.log({
      actorId: actor.id,
      action: isSelf ? 'member.leave' : 'member.remove',
      householdId,
      targetType: 'user',
      targetId: targetUserId.toHexString(),
    });
    return { ok: true };
  }

  private async assertHouseholdAdmin(actor: AuthUser, householdId: ObjectId) {
    if (actor.isSuperAdmin) return;
    const membership = await this.c().memberships.findOne({
      userId: actor.id,
      householdId,
    });
    if (membership?.role !== 'admin') forbidden();
  }

  private async assertNotLastAdmin(householdId: ObjectId, excludeUserId: ObjectId) {
    const otherAdmins = await this.c().memberships.countDocuments({
      householdId,
      role: 'admin',
      userId: { $ne: excludeUserId },
    });
    if (otherAdmins === 0) conflict('Cannot remove or demote the last household admin');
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

  async update(
    actor: AuthUser,
    householdId: ObjectId,
    input: {
      name?: string;
      timezone?: string;
      locale?: 'sk' | 'en';
      customMarketKinds?: string[];
    },
  ) {
    await this.assertHouseholdAdmin(actor, householdId);
    const set: Record<string, unknown> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.timezone !== undefined) set.timezone = input.timezone;
    if (input.locale !== undefined) set.locale = input.locale;
    if (input.customMarketKinds !== undefined) {
      set.customMarketKinds = [
        ...new Set(input.customMarketKinds.map((k) => k.trim().toLowerCase()).filter(Boolean)),
      ];
    }
    const res = await this.c().households.findOneAndUpdate(
      { _id: householdId },
      { $set: set },
      { returnDocument: 'after' },
    );
    if (!res) notFound('Household');
    await this.audit.log({
      actorId: actor.id,
      action: 'household.update',
      householdId,
      meta: input,
    });
    return res;
  }
}
