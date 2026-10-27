import { describe, expect, it } from 'vitest';
import { accountIdentitySchema, createMemberSchema, loginSchema } from '@homestock/shared';

describe('account identity', () => {
  it('treats an email address as an email', () => {
    expect(accountIdentitySchema.parse(' Ada@Example.com ')).toEqual({
      kind: 'email',
      email: 'ada@example.com',
    });
  });

  it('treats a value without @ as a username', () => {
    expect(accountIdentitySchema.parse('Ada.Home')).toEqual({
      kind: 'username',
      username: 'ada.home',
    });
  });

  it('rejects usernames and emails that are not usable as a login', () => {
    expect(accountIdentitySchema.safeParse('a').success).toBe(false);
    expect(accountIdentitySchema.safeParse('.ada').success).toBe(false);
    expect(accountIdentitySchema.safeParse('ada.').success).toBe(false);
    expect(accountIdentitySchema.safeParse('not an email@').success).toBe(false);
    expect(accountIdentitySchema.safeParse('bad name').success).toBe(false);
  });

  it('uses the same field for login and member registration', () => {
    expect(loginSchema.parse({ login: 'ada', password: 'secret' }).login).toEqual({
      kind: 'username',
      username: 'ada',
    });
    expect(
      createMemberSchema.parse({
        login: 'ada@example.com',
        displayName: 'Ada',
        password: 'correct-horse',
      }).login,
    ).toEqual({ kind: 'email', email: 'ada@example.com' });
  });
});
