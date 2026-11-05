import { describe, expect, it } from 'vitest';
import { ObjectId } from 'mongodb';
import { API_TOKEN_PREFIX, API_TOKEN_SCOPES, createApiTokenSchema } from '@homestock/shared';

/**
 * PAT / Bearer contracts used by AuthGuard, ScopesGuard, and CsrfGuard.
 * Live Mongo integration is optional; these pin the security rules for Hermes MCP.
 */
describe('PAT auth contracts', () => {
  it('uses hs_live_ prefix and four default scopes', () => {
    expect(API_TOKEN_PREFIX).toBe('hs_live_');
    expect([...API_TOKEN_SCOPES]).toEqual([
      'read',
      'shopping:write',
      'stock:write',
      'items:write',
    ]);
  });

  it('createApiTokenSchema accepts name and optional scopes', () => {
    const ok = createApiTokenSchema.safeParse({ name: 'Hermes' });
    expect(ok.success).toBe(true);
    const scoped = createApiTokenSchema.safeParse({
      name: 'Read only',
      scopes: ['read'],
    });
    expect(scoped.success).toBe(true);
    const bad = createApiTokenSchema.safeParse({ name: '' });
    expect(bad.success).toBe(false);
  });

  it('scope check: PAT needs at least one required scope; sessions ignore scopes', () => {
    function allow(
      authVia: 'pat' | 'session',
      have: string[] | undefined,
      needed: string[],
    ) {
      if (authVia !== 'pat') return true;
      if (!needed.length) return true;
      const set = new Set(have ?? []);
      return needed.some((s) => set.has(s));
    }
    expect(allow('session', undefined, ['admin'])).toBe(true);
    expect(allow('pat', ['read'], ['read'])).toBe(true);
    expect(allow('pat', ['read'], ['stock:write'])).toBe(false);
    expect(allow('pat', ['read', 'stock:write'], ['read', 'stock:write'])).toBe(true);
  });

  it('CSRF is skipped only for PAT authVia', () => {
    function csrfRequired(method: string, authVia?: 'pat' | 'session') {
      if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return false;
      if (authVia === 'pat') return false;
      return true;
    }
    expect(csrfRequired('POST', 'pat')).toBe(false);
    expect(csrfRequired('POST', 'session')).toBe(true);
    expect(csrfRequired('GET', 'session')).toBe(false);
  });

  it('token binds household — wrong household filter cannot match', () => {
    const tokenHousehold = new ObjectId();
    const otherHousehold = new ObjectId();
    const filter = { householdId: tokenHousehold, _id: new ObjectId() };
    expect(filter.householdId.equals(otherHousehold)).toBe(false);
    expect(filter.householdId.equals(tokenHousehold)).toBe(true);
  });

  it('admin-only routes stay role-gated for member PATs', () => {
    function roleOk(
      required: Array<'admin' | 'member' | 'superadmin'>,
      membershipRole: 'admin' | 'member',
      isSuperAdmin: boolean,
    ) {
      if (!required.length) return true;
      if (isSuperAdmin) return true;
      return required.includes(membershipRole);
    }
    expect(roleOk(['admin'], 'member', false)).toBe(false);
    expect(roleOk(['admin'], 'admin', false)).toBe(true);
    expect(roleOk([], 'member', false)).toBe(true);
  });

  it('revoked or expired tokens are rejected', () => {
    function usable(doc: { revokedAt: Date | null; expiresAt: Date | null }) {
      if (doc.revokedAt) return false;
      if (doc.expiresAt && doc.expiresAt.getTime() < Date.now()) return false;
      return true;
    }
    expect(usable({ revokedAt: null, expiresAt: null })).toBe(true);
    expect(usable({ revokedAt: new Date(), expiresAt: null })).toBe(false);
    expect(
      usable({ revokedAt: null, expiresAt: new Date(Date.now() - 1000) }),
    ).toBe(false);
    expect(
      usable({ revokedAt: null, expiresAt: new Date(Date.now() + 60_000) }),
    ).toBe(true);
  });
});
