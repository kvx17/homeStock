import type { Request } from 'express';
import type { ObjectId } from 'mongodb';
import type { ApiTokenScope, MembershipRole } from '../database/types';

export interface AuthUser {
  id: ObjectId;
  email?: string;
  username?: string;
  displayName: string;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
}

export interface AuthMembership {
  householdId: ObjectId;
  role: MembershipRole;
}

export type AuthVia = 'session' | 'pat';

export interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionId?: ObjectId;
  membership?: AuthMembership;
  householdId?: ObjectId;
  /** How this request was authenticated. */
  authVia?: AuthVia;
  /** Scopes when authVia === 'pat'. */
  tokenScopes?: ApiTokenScope[];
}
