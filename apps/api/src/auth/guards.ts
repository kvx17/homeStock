import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  applyDecorators,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CSRF_HEADER, SESSION_COOKIE } from '@homestock/shared';
import { AuthService } from './auth.service';
import { TokensService } from './tokens.service';
import type { AuthedRequest } from './auth.types';
import { forbidden, unauthorized } from '../common/errors';
import type { ApiTokenScope, MembershipRole } from '../database/types';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Array<MembershipRole | 'superadmin'>) =>
  SetMetadata(ROLES_KEY, roles);

export const SCOPES_KEY = 'scopes';
/** When authenticated via PAT, require at least one of these scopes. Cookie sessions ignore this. */
export const RequireScopes = (...scopes: ApiTokenScope[]) => SetMetadata(SCOPES_KEY, scopes);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(TokensService) private readonly tokens: TokensService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();

    const authHeader = req.header('authorization') || req.header('Authorization');
    if (authHeader?.toLowerCase().startsWith('bearer ')) {
      const raw = authHeader.slice(7).trim();
      const pat = await this.tokens.resolveBearer(raw);
      if (pat) {
        req.user = pat.user;
        req.membership = pat.membership;
        req.householdId = pat.householdId;
        req.authVia = 'pat';
        req.tokenScopes = pat.scopes;
        if (isPublic) return true;
        return true;
      }
      if (!isPublic) unauthorized('Invalid token');
    }

    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const session = await this.auth.resolveSession(token);
    if (session) {
      req.user = session.user;
      req.sessionId = session.sessionId;
      req.membership = session.membership;
      req.householdId = session.householdId;
      req.authVia = 'session';
    }
    if (isPublic) return true;
    if (!session) unauthorized();
    return true;
  }
}

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    if (req.authVia === 'pat') return true;
    const header = req.header(CSRF_HEADER);
    if (!header || header !== '1') {
      forbidden('Missing CSRF header');
    }
    return true;
  }
}

@Injectable()
export class HouseholdGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.user) unauthorized();
    if (!req.householdId) forbidden('Select a household first');
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Array<MembershipRole | 'superadmin'>>(
      ROLES_KEY,
      [ctx.getHandler(), ctx.getClass()],
    );
    if (!roles?.length) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.user) unauthorized();
    if (req.user.isSuperAdmin) return true;
    if (roles.includes('superadmin') && !req.user.isSuperAdmin) forbidden();
    if (!req.membership) forbidden();
    if (!roles.includes(req.membership.role)) forbidden();
    return true;
  }
}

@Injectable()
export class ScopesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const needed = this.reflector.getAllAndOverride<ApiTokenScope[]>(SCOPES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!needed?.length) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (req.authVia !== 'pat') return true;
    const have = new Set(req.tokenScopes ?? []);
    if (!needed.some((s) => have.has(s))) {
      forbidden(`Missing scope: ${needed.join(' or ')}`);
    }
    return true;
  }
}

@Injectable()
export class SuperAdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.user?.isSuperAdmin) forbidden();
    return true;
  }
}

/** Requires auth + active household (+ optional roles). */
export function Auth(...roles: Array<MembershipRole | 'superadmin'>) {
  if (roles.length) {
    return applyDecorators(
      UseGuards(HouseholdGuard, RolesGuard, ScopesGuard),
      Roles(...roles),
    );
  }
  return applyDecorators(UseGuards(HouseholdGuard, ScopesGuard));
}
