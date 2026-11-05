import {
  Inject,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  createApiTokenSchema,
  createHouseholdSchema,
  createMemberSchema,
  inviteCreateSchema,
  inviteRedeemSchema,
  updateHouseholdSchema,
  updateMemberSchema,
  type CreateHouseholdInput,
  type CreateMemberInput,
  type InviteCreateInput,
  type UpdateHouseholdInput,
  type UpdateMemberInput,
} from '@homestock/shared';
import { ZodPipe } from '../common/zod.pipe';
import { serialize } from '../common/serialize';
import { toObjectId } from '../common/ids';
import { Auth, Public, SuperAdminGuard } from '../auth/guards';
import type { AuthedRequest } from '../auth/auth.types';
import { HouseholdsService } from './households.service';
import { TokensService } from '../auth/tokens.service';
import type { ApiTokenScope } from '../database/types';

@Controller()
export class HouseholdsController {
  constructor(
    @Inject(HouseholdsService) private readonly households: HouseholdsService,
    @Inject(TokensService) private readonly tokens: TokensService,
  ) {}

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

  @Patch('household/members/:userId')
  @Auth('admin')
  async updateMember(
    @Req() req: AuthedRequest,
    @Param('userId') userId: string,
    @Body(new ZodPipe(updateMemberSchema)) body: UpdateMemberInput,
  ) {
    return serialize(
      await this.households.updateMember(
        req.user!,
        req.householdId!,
        toObjectId(userId, 'userId'),
        body.role,
      ),
    );
  }

  @Delete('household/members/:userId')
  @Auth()
  async removeMember(@Req() req: AuthedRequest, @Param('userId') userId: string) {
    return this.households.removeMember(
      req.user!,
      req.householdId!,
      toObjectId(userId, 'userId'),
    );
  }

  @Get('household/invites')
  @Auth('admin')
  async listInvites(@Req() req: AuthedRequest) {
    return serialize(await this.households.listInvites(req.user!, req.householdId!));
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

  @Delete('household/invites/:id')
  @Auth('admin')
  async revokeInvite(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.households.revokeInvite(req.user!, req.householdId!, toObjectId(id));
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

  @Patch('household')
  @Auth('admin')
  async updateHousehold(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(updateHouseholdSchema)) body: UpdateHouseholdInput,
  ) {
    return serialize(
      await this.households.update(req.user!, req.householdId!, body),
    );
  }

  @Get('household/tokens')
  @Auth()
  async listTokens(@Req() req: AuthedRequest) {
    return serialize(await this.tokens.listForUser(req.householdId!, req.user!.id));
  }

  @Post('household/tokens')
  @Auth()
  async createToken(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(createApiTokenSchema))
    body: { name: string; scopes?: ApiTokenScope[]; expiresAt?: string | null },
  ) {
    return serialize(await this.tokens.create(req.user!, req.householdId!, body));
  }

  @Delete('household/tokens/:id')
  @Auth()
  async revokeToken(@Req() req: AuthedRequest, @Param('id') id: string) {
    const isHouseholdAdmin =
      req.user!.isSuperAdmin || req.membership?.role === 'admin';
    return this.tokens.revokeAs(req.user!, req.householdId!, toObjectId(id), {
      isHouseholdAdmin,
    });
  }
}
