import { Inject, Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import {
  SESSION_ABSOLUTE_MS,
  SESSION_COOKIE,
  SESSION_IDLE_MS,
  accountFields,
  type AccountIdentity,
} from '@homestock/shared';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { hashPassword, hashToken, newSessionToken, verifyPassword } from '../common/crypto';
import { conflict, forbidden, unauthorized } from '../common/errors';
import { env } from '../config/env';
import type { Response } from 'express';
import type { AuthMembership, AuthUser } from './auth.types';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class AuthService {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  private c() {
    return cols(getDb());
  }

  async login(
    identity: AccountIdentity,
    password: string,
    meta: { ip?: string; userAgent?: string },
    res: Response,
  ) {
    const user = await this.c().users.findOne(accountFields(identity));
    if (!user || user.disabledAt) unauthorized('Invalid email, username, or password');
    const ok = await verifyPassword(user.passwordHash, password);
    if (!ok) unauthorized('Invalid email, username, or password');

    const memberships = await this.c()
      .memberships.find({ userId: user!._id })
      .toArray();
    const activeHouseholdId =
      memberships[0]?.householdId ?? (user!.isSuperAdmin ? null : null);

    const token = newSessionToken();
    const now = new Date();
    const sessionId = new ObjectId();
    await this.c().sessions.insertOne({
      _id: sessionId,
      userId: user!._id,
      tokenHash: hashToken(token),
      activeHouseholdId,
      expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
      absoluteExpiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS),
      userAgent: meta.userAgent,
      ip: meta.ip,
      createdAt: now,
    });

    this.setSessionCookie(res, token);
    await this.audit.log({
      actorId: user!._id,
      action: 'auth.login',
      householdId: activeHouseholdId ?? undefined,
      ip: meta.ip,
    });

    return {
      user: this.toAuthUser(user!),
      households: await this.listHouseholdsForUser(user!._id, user!.isSuperAdmin),
      activeHouseholdId: activeHouseholdId?.toHexString() ?? null,
    };
  }

  async logout(token: string | undefined, res: Response, userId?: ObjectId) {
    if (token) {
      await this.c().sessions.deleteOne({ tokenHash: hashToken(token) });
    }
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    if (userId) {
      await this.audit.log({ actorId: userId, action: 'auth.logout' });
    }
    return { ok: true };
  }

  async resolveSession(token: string | undefined): Promise<{
    user: AuthUser;
    sessionId: ObjectId;
    membership?: AuthMembership;
    householdId?: ObjectId;
  } | null> {
    if (!token) return null;
    const session = await this.c().sessions.findOne({ tokenHash: hashToken(token) });
    if (!session) return null;
    const now = Date.now();
    if (session.expiresAt.getTime() < now || session.absoluteExpiresAt.getTime() < now) {
      await this.c().sessions.deleteOne({ _id: session._id });
      return null;
    }

    const user = await this.c().users.findOne({ _id: session.userId });
    if (!user || user.disabledAt) return null;

    // Sliding idle expiry
    await this.c().sessions.updateOne(
      { _id: session._id },
      { $set: { expiresAt: new Date(now + SESSION_IDLE_MS) } },
    );

    let membership: AuthMembership | undefined;
    let householdId: ObjectId | undefined;
    if (session.activeHouseholdId) {
      const m = await this.c().memberships.findOne({
        userId: user._id,
        householdId: session.activeHouseholdId,
      });
      if (m) {
        membership = { householdId: m.householdId, role: m.role };
        householdId = m.householdId;
      } else if (user.isSuperAdmin) {
        householdId = session.activeHouseholdId;
        membership = { householdId: session.activeHouseholdId, role: 'admin' };
      }
    }

    return {
      user: this.toAuthUser(user),
      sessionId: session._id,
      membership,
      householdId,
    };
  }

  async me(user: AuthUser, activeHouseholdId?: ObjectId | null) {
    return {
      user,
      households: await this.listHouseholdsForUser(user.id, user.isSuperAdmin),
      activeHouseholdId: activeHouseholdId?.toHexString() ?? null,
    };
  }

  async switchHousehold(user: AuthUser, sessionId: ObjectId, householdId: ObjectId) {
    if (!user.isSuperAdmin) {
      const m = await this.c().memberships.findOne({ userId: user.id, householdId });
      if (!m) forbidden('Not a member of this household');
    } else {
      const h = await this.c().households.findOne({ _id: householdId });
      if (!h) forbidden('Household not found');
    }
    await this.c().sessions.updateOne(
      { _id: sessionId },
      { $set: { activeHouseholdId: householdId } },
    );
    return { activeHouseholdId: householdId.toHexString() };
  }

  async changePassword(userId: ObjectId, current: string, next: string) {
    const user = await this.c().users.findOne({ _id: userId });
    if (!user) unauthorized();
    const ok = await verifyPassword(user!.passwordHash, current);
    if (!ok) forbidden('Current password is incorrect');
    const passwordHash = await hashPassword(next);
    await this.c().users.updateOne(
      { _id: userId },
      { $set: { passwordHash, mustChangePassword: false, updatedAt: new Date() } },
    );
    await this.audit.log({ actorId: userId, action: 'auth.password_change' });
    return { ok: true };
  }

  async resetPassword(actor: AuthUser, targetUserId: ObjectId, temporaryPassword: string) {
    if (!actor.isSuperAdmin) forbidden();
    const target = await this.c().users.findOne({ _id: targetUserId });
    if (!target) conflict('User not found');
    const passwordHash = await hashPassword(temporaryPassword);
    await this.c().users.updateOne(
      { _id: targetUserId },
      { $set: { passwordHash, mustChangePassword: true, updatedAt: new Date() } },
    );
    await this.c().sessions.deleteMany({ userId: targetUserId });
    await this.audit.log({
      actorId: actor.id,
      action: 'auth.password_reset',
      targetType: 'user',
      targetId: targetUserId.toHexString(),
    });
    return { ok: true };
  }

  setSessionCookie(res: Response, token: string) {
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: env.cookieSecure,
      sameSite: 'strict',
      path: '/',
      maxAge: SESSION_ABSOLUTE_MS,
    });
  }

  private toAuthUser(user: {
    _id: ObjectId;
    email?: string;
    username?: string;
    displayName: string;
    isSuperAdmin: boolean;
    mustChangePassword: boolean;
  }): AuthUser {
    return {
      id: user._id,
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      isSuperAdmin: user.isSuperAdmin,
      mustChangePassword: user.mustChangePassword,
    };
  }

  private async listHouseholdsForUser(userId: ObjectId, isSuperAdmin: boolean) {
    if (isSuperAdmin) {
      const all = await this.c().households.find({}).sort({ name: 1 }).toArray();
      return all.map((h) => ({
        id: h._id.toHexString(),
        name: h.name,
        role: 'superadmin' as const,
        timezone: h.timezone,
        locale: h.locale,
      }));
    }
    const memberships = await this.c().memberships.find({ userId }).toArray();
    const ids = memberships.map((m) => m.householdId);
    const households = await this.c()
      .households.find({ _id: { $in: ids } })
      .toArray();
    return households.map((h) => {
      const m = memberships.find((x) => x.householdId.equals(h._id))!;
      return {
        id: h._id.toHexString(),
        name: h.name,
        role: m.role,
        timezone: h.timezone,
        locale: h.locale,
      };
    });
  }
}
