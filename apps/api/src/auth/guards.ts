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
import type { AuthedRequest } from './auth.types';
import { forbidden, unauthorized } from '../common/errors';
import type { MembershipRole } from '../database/types';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Array<MembershipRole | 'superadmin'>) =>
  SetMetadata(ROLES_KEY, roles);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const session = await this.auth.resolveSession(token);
    if (session) {
      req.user = session.user;
      req.sessionId = session.sessionId;
      req.membership = session.membership;
      req.householdId = session.householdId;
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
      UseGuards(HouseholdGuard, RolesGuard),
      Roles(...roles),
    );
  }
  return applyDecorators(UseGuards(HouseholdGuard));
}
