import { Body, Controller, Get, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import {
  changePasswordSchema,
  loginSchema,
  resetPasswordSchema,
  switchHouseholdSchema,
  SESSION_COOKIE,
  type LoginInput,
} from '@homestock/shared';
import { ZodPipe } from '../common/zod.pipe';
import { serialize } from '../common/serialize';
import { toObjectId } from '../common/ids';
import { AuthService } from './auth.service';
import { Public, SuperAdminGuard } from './guards';
import type { AuthedRequest } from './auth.types';

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginInput,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.login(
      body.login,
      body.password,
      { ip: req.ip, userAgent: req.headers['user-agent'] },
      res,
    );
    return serialize(result);
  }

  @Public()
  @Post('logout')
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    return this.auth.logout(token, res, req.user?.id);
  }

  @Get('me')
  async me(@Req() req: AuthedRequest) {
    return serialize(await this.auth.me(req.user!, req.householdId ?? null));
  }

  @Post('switch-household')
  async switchHousehold(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(switchHouseholdSchema)) body: { householdId: string },
  ) {
    return this.auth.switchHousehold(
      req.user!,
      req.sessionId!,
      toObjectId(body.householdId, 'householdId'),
    );
  }

  @Post('change-password')
  async changePassword(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(changePasswordSchema))
    body: { currentPassword: string; newPassword: string },
  ) {
    return this.auth.changePassword(req.user!.id, body.currentPassword, body.newPassword);
  }

  @Post('reset-password')
  @UseGuards(SuperAdminGuard)
  async resetPassword(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(resetPasswordSchema))
    body: { userId: string; temporaryPassword: string },
  ) {
    return this.auth.resetPassword(
      req.user!,
      toObjectId(body.userId, 'userId'),
      body.temporaryPassword,
    );
  }
}
