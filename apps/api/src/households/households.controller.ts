import { Inject, Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import {
  createHouseholdSchema,
  createMemberSchema,
  inviteCreateSchema,
  inviteRedeemSchema,
  type CreateHouseholdInput,
  type CreateMemberInput,
  type InviteCreateInput,
} from '@homestock/shared';
import { ZodPipe } from '../common/zod.pipe';
import { serialize } from '../common/serialize';
import { Auth, Public, SuperAdminGuard } from '../auth/guards';
import type { AuthedRequest } from '../auth/auth.types';
import { HouseholdsService } from './households.service';

@Controller()
export class HouseholdsController {
  constructor(@Inject(HouseholdsService) private readonly households: HouseholdsService) {}

  @Get('admin/households')
  @UseGuards(SuperAdminGuard)
  async list(@Req() req: AuthedRequest) {
    return serialize(await this.households.list(req.user!));
  }

  @Post('admin/households')
  @UseGuards(SuperAdminGuard)
  async create(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(createHouseholdSchema)) body: CreateHouseholdInput,
  ) {
    return serialize(await this.households.create(req.user!, body));
  }

  @Get('household/members')
  @Auth('admin')
  async members(@Req() req: AuthedRequest) {
    return serialize(await this.households.listMembers(req.householdId!));
  }

  @Post('household/members')
  @Auth('admin')
  async createMember(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(createMemberSchema)) body: CreateMemberInput,
  ) {
    return serialize(
      await this.households.createMember(req.user!, req.householdId!, body),
    );
  }

  @Post('household/invites')
  @Auth('admin')
  async invite(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(inviteCreateSchema)) body: InviteCreateInput,
  ) {
    return serialize(
      await this.households.createInvite(req.user!, req.householdId!, body.login, body.role),
    );
  }

  @Public()
  @Post('invites/redeem')
  async redeem(
    @Body(new ZodPipe(inviteRedeemSchema))
    body: {
      token: string;
      displayName: string;
      password: string;
    },
  ) {
    return this.households.redeemInvite(body);
  }

  @Get('household')
  async current(@Req() req: AuthedRequest) {
    if (!req.householdId) return { household: null };
    return serialize({ household: await this.households.get(req.householdId) });
  }
}
