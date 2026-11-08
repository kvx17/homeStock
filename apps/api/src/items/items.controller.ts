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
  createItemSchema,
  fieldDefinitionSchema,
  setCoverSchema,
  updateFieldDefinitionSchema,
  updateItemSchema,
} from '@homestock/shared';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe';
import { serialize } from '../common/serialize';
import { toObjectId } from '../common/ids';
import { Auth, RequireScopes } from '../auth/guards';
import type { AuthedRequest } from '../auth/auth.types';
import type { HouseholdScope } from '../database/types';
import { ItemsService } from './items.service';

function scope(req: AuthedRequest): HouseholdScope {
  return {
    householdId: req.householdId!,
    userId: req.user!.id,
    role: req.user!.isSuperAdmin ? 'superadmin' : req.membership!.role,
  };
}

const layoutSchema = z
  .object({
    columns: z.array(z.string()).default([]),
    hidden: z.array(z.string()).default([]),
  })
  .strict();

@Controller()

export class ItemsController {
  constructor(@Inject(ItemsService) private readonly items: ItemsService) {}

  @Get('fields')
  @Auth()
  async listFields(@Req() req: AuthedRequest) {
    return serialize(await this.items.listFieldDefinitions(scope(req)));
  }

  @Post('fields')
  @Auth('admin')
  async createField(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(fieldDefinitionSchema)) body: Parameters<ItemsService['createFieldDefinition']>[1],
  ) {
    return serialize(await this.items.createFieldDefinition(scope(req), body));
  }

  @Patch('fields/:id')
  @Auth('admin')
  async updateField(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(updateFieldDefinitionSchema))
    body: Parameters<ItemsService['updateFieldDefinition']>[2],
  ) {
    return serialize(await this.items.updateFieldDefinition(scope(req), toObjectId(id), body));
  }

  @Delete('fields/:id')
  @Auth('admin')
  async deleteField(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.items.deleteFieldDefinition(scope(req), toObjectId(id));
  }

  @Get('items')
  @Auth()
  @RequireScopes('read')
  async list(@Req() req: AuthedRequest, @Query('containerId') containerId?: string) {
    return serialize(
      await this.items.listItems(
        scope(req),
        containerId ? toObjectId(containerId, 'containerId') : undefined,
      ),
    );
  }

  @Get('items/:id')
  @Auth()
  @RequireScopes('read')
  async get(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.items.getItem(scope(req), toObjectId(id)));
  }

  @Post('items')
  @Auth()
  @RequireScopes('items:write')
  async create(
    @Req() req: AuthedRequest,
    @Body(new ZodPipe(createItemSchema)) body: Parameters<ItemsService['createItem']>[1],
  ) {
    return serialize(await this.items.createItem(scope(req), body));
  }

  @Patch('items/:id')
  @Auth()
  @RequireScopes('items:write')
  async update(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(updateItemSchema)) body: Parameters<ItemsService['updateItem']>[2],
  ) {
    return serialize(await this.items.updateItem(scope(req), toObjectId(id), body));
  }

  @Delete('items/:id')
  @Auth()
  @RequireScopes('items:write')
  async remove(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.items.deleteItem(scope(req), toObjectId(id));
  }

  @Post('items/:id/cover')
  @Auth()
  @RequireScopes('items:write')
  async setCover(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(setCoverSchema)) body: { mediaId: string },
  ) {
    return serialize(
      await this.items.updateItem(scope(req), toObjectId(id), { coverMediaId: body.mediaId }),
    );
  }

  @Get('containers/:id/layout')
  @Auth()
  async getLayout(@Req() req: AuthedRequest, @Param('id') id: string) {
    return serialize(await this.items.getTableLayout(scope(req), toObjectId(id)));
  }

  @Post('containers/:id/layout')
  @Auth()
  async saveLayout(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Body(new ZodPipe(layoutSchema)) body: { columns: string[]; hidden: string[] },
  ) {
    return this.items.saveTableLayout(scope(req), toObjectId(id), body.columns, body.hidden);
  }
}
