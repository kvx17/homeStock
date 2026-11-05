import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import sharp from 'sharp';
import {
  HOUSEHOLD_MEDIA_QUOTA_BYTES,
  MAX_MEDIA_PER_OWNER,
  MAX_UPLOAD_BYTES,
  SCHEMA_VERSION,
} from '@homestock/shared';
import { env } from '../config/env';
import { cols } from '../database/collections';
import { getDb } from '../database/mongo';
import { AppError, conflict, forbidden, notFound } from '../common/errors';
import { HttpStatus } from '@nestjs/common';
import type { HouseholdScope, MediaDoc } from '../database/types';

@Injectable()
export class MediaService {
  private c() {
    return cols(getDb());
  }

  async ensureDirs() {
    for (const sub of ['original', 'thumb', 'card']) {
      await fs.mkdir(path.join(env.uploadDir, sub), { recursive: true });
    }
  }

  async upload(
    scope: HouseholdScope,
    input: {
      ownerType: MediaDoc['ownerType'];
      ownerId: string;
      buffer: Buffer;
      originalName?: string;
    },
  ) {
    if (input.buffer.length > MAX_UPLOAD_BYTES) {
      throw new AppError('File too large', HttpStatus.PAYLOAD_TOO_LARGE);
    }
    await this.assertOwner(scope, input.ownerType, input.ownerId);
    const count = await this.c().media.countDocuments({
      householdId: scope.householdId,
      ownerType: input.ownerType,
      ownerId: new ObjectId(input.ownerId),
    });
    if (count >= MAX_MEDIA_PER_OWNER) conflict('Too many photos for this item');

    const used = await this.quotaUsed(scope.householdId);
    if (used + input.buffer.length > HOUSEHOLD_MEDIA_QUOTA_BYTES) {
      conflict('Household media quota exceeded');
    }

    let image: sharp.Sharp;
    try {
      image = sharp(input.buffer, { failOn: 'none' }).rotate();
    } catch {
      throw new AppError('Invalid image', HttpStatus.BAD_REQUEST);
    }
    const meta = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format ?? '')) {
      throw new AppError('Only JPEG, PNG, WebP allowed', HttpStatus.BAD_REQUEST);
    }

    const key = randomBytes(16).toString('hex');
    const sha256 = createHash('sha256').update(input.buffer).digest('hex');
    const originalBuf = await image
      .clone()
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
    const cardBuf = await image
      .clone()
      .resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
    const thumbBuf = await image
      .clone()
      .resize({ width: 200, height: 200, fit: 'cover' })
      .jpeg({ quality: 75 })
      .toBuffer();

    await fs.writeFile(path.join(env.uploadDir, 'original', `${key}.jpg`), originalBuf);
    await fs.writeFile(path.join(env.uploadDir, 'card', `${key}.jpg`), cardBuf);
    await fs.writeFile(path.join(env.uploadDir, 'thumb', `${key}.jpg`), thumbBuf);

    const info = await sharp(originalBuf).metadata();
    const now = new Date();
    const isFirst = count === 0;
    const doc: MediaDoc = {
      _id: new ObjectId(),
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      ownerType: input.ownerType,
      ownerId: new ObjectId(input.ownerId),
      storageKey: key,
      mimeType: 'image/jpeg',
      width: info.width ?? 0,
      height: info.height ?? 0,
      bytes: originalBuf.length + cardBuf.length + thumbBuf.length,
      sha256,
      isCover: isFirst,
    };
    await this.c().media.insertOne(doc);
    if (isFirst) {
      await this.setOwnerCover(scope, input.ownerType, input.ownerId, doc._id);
    }
    return doc;
  }

  async list(scope: HouseholdScope, ownerType: MediaDoc['ownerType'], ownerId: string) {
    return this.c()
      .media.find({
        householdId: scope.householdId,
        ownerType,
        ownerId: new ObjectId(ownerId),
      })
      .sort({ createdAt: 1 })
      .toArray();
  }

  async setCover(
    scope: HouseholdScope,
    ownerType: MediaDoc['ownerType'],
    ownerId: string,
    mediaId: string,
  ) {
    const media = await this.c().media.findOne({
      _id: new ObjectId(mediaId),
      householdId: scope.householdId,
      ownerType,
      ownerId: new ObjectId(ownerId),
    });
    if (!media) notFound('Media');
    await this.c().media.updateMany(
      { householdId: scope.householdId, ownerType, ownerId: new ObjectId(ownerId) },
      { $set: { isCover: false } },
    );
    await this.c().media.updateOne({ _id: media!._id }, { $set: { isCover: true } });
    await this.setOwnerCover(scope, ownerType, ownerId, media!._id);
    return { ok: true };
  }

  async getFile(
    scope: HouseholdScope | null,
    mediaId: string,
    variant: 'original' | 'card' | 'thumb',
    superAdmin = false,
  ) {
    const media = await this.c().media.findOne({ _id: new ObjectId(mediaId) });
    if (!media) notFound('Media');
    if (
      !superAdmin &&
      scope &&
      !media!.householdId.equals(scope.householdId)
    ) {
      // catalog images may have a synthetic household — still require auth household match OR catalog
      if (media!.ownerType !== 'catalog') forbidden();
    }
    const filePath = path.join(env.uploadDir, variant, `${media!.storageKey}.jpg`);
    // Prevent path traversal — storageKey is hex only
    if (!/^[a-f0-9]+$/i.test(media!.storageKey)) forbidden();
    return { stream: createReadStream(filePath), mimeType: media!.mimeType, media: media! };
  }

  async saveRemoteImage(
    householdId: ObjectId,
    ownerId: ObjectId,
    url: string,
  ): Promise<string | undefined> {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': `HomeStock/${env.appVersion} (self-hosted)` },
      });
      if (!res.ok) return undefined;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_UPLOAD_BYTES) return undefined;
      const key = randomBytes(16).toString('hex');
      const image = sharp(buf, { failOn: 'none' }).rotate();
      const originalBuf = await image.clone().jpeg({ quality: 85 }).toBuffer();
      const cardBuf = await image
        .clone()
        .resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
      const thumbBuf = await image
        .clone()
        .resize({ width: 200, height: 200, fit: 'cover' })
        .jpeg({ quality: 75 })
        .toBuffer();
      await this.ensureDirs();
      await fs.writeFile(path.join(env.uploadDir, 'original', `${key}.jpg`), originalBuf);
      await fs.writeFile(path.join(env.uploadDir, 'card', `${key}.jpg`), cardBuf);
      await fs.writeFile(path.join(env.uploadDir, 'thumb', `${key}.jpg`), thumbBuf);
      const info = await sharp(originalBuf).metadata();
      const now = new Date();
      await this.c().media.insertOne({
        _id: new ObjectId(),
        householdId,
        schemaVersion: SCHEMA_VERSION,
        createdAt: now,
        updatedAt: now,
        ownerType: 'catalog',
        ownerId,
        storageKey: key,
        mimeType: 'image/jpeg',
        width: info.width ?? 0,
        height: info.height ?? 0,
        bytes: originalBuf.length,
        sha256: createHash('sha256').update(originalBuf).digest('hex'),
        isCover: true,
      });
      return key;
    } catch {
      return undefined;
    }
  }

  private async quotaUsed(householdId: ObjectId) {
    const agg = await this.c()
      .media.aggregate([
        { $match: { householdId } },
        { $group: { _id: null, total: { $sum: '$bytes' } } },
      ])
      .toArray();
    return (agg[0]?.total as number) ?? 0;
  }

  private async assertOwner(
    scope: HouseholdScope,
    ownerType: MediaDoc['ownerType'],
    ownerId: string,
  ) {
    const id = new ObjectId(ownerId);
    if (ownerType === 'item') {
      const d = await this.c().items.findOne({ _id: id, householdId: scope.householdId });
      if (!d) notFound('Item');
    } else if (ownerType === 'product') {
      const d = await this.c().products.findOne({ _id: id, householdId: scope.householdId });
      if (!d) notFound('Product');
    } else if (ownerType === 'container') {
      const d = await this.c().containers.findOne({ _id: id, householdId: scope.householdId });
      if (!d) notFound('Container');
    }
  }

  private async setOwnerCover(
    scope: HouseholdScope,
    ownerType: MediaDoc['ownerType'],
    ownerId: string,
    mediaId: ObjectId,
  ) {
    if (ownerType === 'item') {
      await this.c().items.updateOne(
        { _id: new ObjectId(ownerId), householdId: scope.householdId },
        { $set: { coverMediaId: mediaId } },
      );
    } else if (ownerType === 'product') {
      await this.c().products.updateOne(
        { _id: new ObjectId(ownerId), householdId: scope.householdId },
        { $set: { coverMediaId: mediaId } },
      );
    }
  }

  async deleteMedia(scope: HouseholdScope, mediaId: string) {
    const media = await this.c().media.findOne({
      _id: new ObjectId(mediaId),
      householdId: scope.householdId,
    });
    if (!media) notFound('Media');
    if (media!.ownerType === 'catalog') forbidden();

    if (/^[a-f0-9]+$/i.test(media!.storageKey)) {
      const stillUsed = await this.c().media.countDocuments({
        storageKey: media!.storageKey,
        _id: { $ne: media!._id },
      });
      if (stillUsed === 0) {
        for (const variant of ['original', 'card', 'thumb'] as const) {
          await fs
            .unlink(path.join(env.uploadDir, variant, `${media!.storageKey}.jpg`))
            .catch(() => {});
        }
      }
    }

    await this.c().media.deleteOne({ _id: media!._id, householdId: scope.householdId });

    if (media!.ownerType === 'product' || media!.ownerType === 'item') {
      const nextCover = await this.c().media.findOne({
        householdId: scope.householdId,
        ownerType: media!.ownerType,
        ownerId: media!.ownerId,
      });
      const coverUpdate = {
        $set: { coverMediaId: nextCover?._id ?? null, updatedAt: new Date() },
      };
      if (media!.ownerType === 'product') {
        await this.c().products.updateOne(
          { _id: media!.ownerId, householdId: scope.householdId, coverMediaId: media!._id },
          coverUpdate,
        );
      } else {
        await this.c().items.updateOne(
          { _id: media!.ownerId, householdId: scope.householdId, coverMediaId: media!._id },
          coverUpdate,
        );
      }
    }
    return { ok: true };
  }

  /**
   * Re-use an existing catalog image file as a product/item cover (same storageKey).
   * Returns the new media id, or null if the key is unknown.
   */
  async attachStorageKeyAsCover(
    scope: HouseholdScope,
    ownerType: 'product' | 'item',
    ownerId: ObjectId,
    storageKey: string,
  ): Promise<ObjectId | null> {
    if (!/^[a-f0-9]+$/i.test(storageKey)) return null;
    const source = await this.c().media.findOne({ storageKey });
    if (!source) return null;

    const existingCover = await this.c().media.findOne({
      householdId: scope.householdId,
      ownerType,
      ownerId,
      isCover: true,
    });
    if (existingCover) return existingCover._id;

    const now = new Date();
    const mediaId = new ObjectId();
    await this.c().media.insertOne({
      _id: mediaId,
      householdId: scope.householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: scope.userId,
      ownerType,
      ownerId,
      storageKey: source.storageKey,
      mimeType: source.mimeType,
      width: source.width,
      height: source.height,
      bytes: source.bytes,
      sha256: source.sha256,
      isCover: true,
    });
    await this.setOwnerCover(scope, ownerType, ownerId.toHexString(), mediaId);
    return mediaId;
  }
}
