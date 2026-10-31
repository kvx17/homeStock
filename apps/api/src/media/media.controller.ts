import {
  Inject,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { z } from 'zod';
import { MAX_UPLOAD_BYTES, setCoverSchema } from '@homestock/shared';
import { ZodPipe } from '../common/zod.pipe';
import { serialize } from '../common/serialize';
import { Auth } from '../auth/guards';
import type { AuthedRequest } from '../auth/auth.types';
import type { HouseholdScope, MediaDoc } from '../database/types';
import { MediaService } from './media.service';

function scope(req: AuthedRequest): HouseholdScope {
  return {
    householdId: req.householdId!,
    userId: req.user!.id,
    role: req.user!.isSuperAdmin ? 'superadmin' : req.membership!.role,
  };
}

const uploadMetaSchema = z
  .object({
    ownerType: z.enum(['item', 'product', 'container']),
    ownerId: z.string().regex(/^[a-f\d]{24}$/i),
  })
  .strict();

@Controller('media')

export class MediaController {
  constructor(@Inject(MediaService) private readonly media: MediaService) {}

  @Post('upload')
  @Auth()
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_UPLOAD_BYTES },
    }),
  )
  async upload(
    @Req() req: AuthedRequest,
    @UploadedFile() file: Express.Multer.File,
    @Body(new ZodPipe(uploadMetaSchema)) body: { ownerType: MediaDoc['ownerType']; ownerId: string },
  ) {
    if (!file) throw new Error('file required');
    return serialize(
      await this.media.upload(scope(req), {
        ownerType: body.ownerType,
        ownerId: body.ownerId,
        buffer: file.buffer,
        originalName: file.originalname,
      }),
    );
  }

  @Get()
  @Auth()
  async list(
    @Req() req: AuthedRequest,
    @Query('ownerType') ownerType: MediaDoc['ownerType'],
    @Query('ownerId') ownerId: string,
  ) {
    return serialize(await this.media.list(scope(req), ownerType, ownerId));
  }

  @Post(':ownerType/:ownerId/cover')
  @Auth()
  async setCover(
    @Req() req: AuthedRequest,
    @Param('ownerType') ownerType: MediaDoc['ownerType'],
    @Param('ownerId') ownerId: string,
    @Body(new ZodPipe(setCoverSchema)) body: { mediaId: string },
  ) {
    return this.media.setCover(scope(req), ownerType, ownerId, body.mediaId);
  }

  @Delete(':id')
  @Auth()
  async remove(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.media.deleteMedia(scope(req), id);
  }

  @Get(':id/:variant')
  @Auth()
  async file(
    @Req() req: AuthedRequest,
    @Param('id') id: string,
    @Param('variant') variant: 'original' | 'card' | 'thumb',
    @Res() res: Response,
  ) {
    if (!['original', 'card', 'thumb'].includes(variant)) {
      return res.status(400).json({ message: 'Invalid variant' });
    }
    const { stream, mimeType } = await this.media.getFile(
      scope(req),
      id,
      variant,
      req.user!.isSuperAdmin,
    );
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    stream.pipe(res);
  }
}
