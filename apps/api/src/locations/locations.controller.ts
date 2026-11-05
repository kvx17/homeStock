import { Inject, Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req, } from '@nestjs/common';
import {
  createContainerSchema,
  createRoomSchema,
  moveContainerSchema,
  updateContainerSchema,
  updateRoomSchema,
} from '@homestock/shared';
import { ZodPipe } from '../common/zod.pipe';
import { serialize } from '../common/serialize';
import { toObjectId } from '../common/ids';
import { Auth, RequireScopes } from '../auth/guards';
import type { AuthedRequest } from '../auth/auth.types';
import type { HouseholdScope } from '../database/types';
import { LocationsService } from './locations.service';

function scope(req: AuthedRequest): HouseholdScope {
  return {
    householdId: req.householdId!,
    userId: req.user!.id,
    role: req.user!.isSuperAdmin ? 'superadmin' : req.membership!.role,
  };
}

@Controller()

export class LocationsController {
  constructor(@Inject(LocationsService) private readonly locations: LocationsService) {}

  @Get('rooms')
  @Auth()
  @RequireScopes('read')
  async listRooms(@Req() req: AuthedRequest) {
    return serialize(await this.locations.listRooms(scope(req)));
  }

  @Post('rooms')
  @Auth()
  async createRoom(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(createRoomSchema)) body: { name: string; sortOrder?: number },
  ) {
    return serialize(await this.locations.createRoom(scope(req), body));
  }

  @Patch('rooms/:id')
  @Auth()
  async updateRoom(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(updateRoomSchema)) body: { name?: string; sortOrder?: number },
  ) {
    return serialize(
      await this.locations.updateRoom(scope(req), toObjectId(id), body),
    );
  }

  @Delete('rooms/:id')
  @Auth('admin')
  async deleteRoom(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.locations.deleteRoom(scope(req), toObjectId(id));
  }

  @Get('containers')
  @Auth()
  @RequireScopes('read')
  async listContainers(
    @Req() req: AuthedRequest,
    @Query('parentId') parentId?: string,
    @Query('roomId') roomId?: string,
  ) {
    return serialize(
      await this.locations.listContainers(
        scope(req),
        parentId ? toObjectId(parentId) : parentId === '' ? null : undefined,
        roomId ? toObjectId(roomId) : undefined,
      ),
    );
  }

  @Get('containers/:id')
  @Auth()
  @RequireScopes('read')
  async getContainer(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.locations.getContainer(scope(req), toObjectId(id)));
  }

  @Get('containers/:id/breadcrumb')
  @Auth()
  @RequireScopes('read')
  async breadcrumb(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.locations.breadcrumb(scope(req), toObjectId(id)));
  }

  @Post('containers')
  @Auth()
  async createContainer(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(createContainerSchema)) body: {
      name: string;
      kind: 'wardrobe' | 'drawer' | 'box' | 'shelf' | 'compartment' | 'pantry' | 'other';
      roomId?: string;
      parentId?: string;
      sortOrder?: number;
    },
  ) {
    return serialize(await this.locations.createContainer(scope(req), body));
  }

  @Patch('containers/:id')
  @Auth()
  async updateContainer(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(updateContainerSchema)) body: {
      name?: string;
      kind?: 'wardrobe' | 'drawer' | 'box' | 'shelf' | 'compartment' | 'pantry' | 'other';
      sortOrder?: number;
    },
  ) {
    return serialize(
      await this.locations.updateContainer(scope(req), toObjectId(id), body),
    );
  }

  @Post('containers/:id/move')
  @Auth()
  async moveContainer(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(moveContainerSchema)) body: {
      parentId?: string | null;
      roomId?: string;
    },
  ) {
    return serialize(
      await this.locations.moveContainer(scope(req), toObjectId(id), body),
    );
  }

  @Delete('containers/:id')
  @Auth('admin')
  async deleteContainer(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.locations.deleteContainer(scope(req), toObjectId(id));
  }

  @Get('graph')
  @Auth()
  @RequireScopes('read')
  async graph(@Req() req: AuthedRequest) {
    return serialize(await this.locations.graphData(scope(req)));
  }

  @Get('s/:code')
  @Auth()
  async byCode(@Req() req: AuthedRequest, @Param('code') code: string) {
    return serialize(
      await this.locations.findByPublicCode(scope(req), code, {
        userId: req.user!.id,
        isSuperAdmin: req.user!.isSuperAdmin,
      }),
    );
  }
}
