import { ObjectId } from 'mongodb';
import { AppError } from './errors';
import { HttpStatus } from '@nestjs/common';

export function toObjectId(id: string, label = 'id'): ObjectId {
  if (!ObjectId.isValid(id)) {
    throw new AppError(`Invalid ${label}`, HttpStatus.BAD_REQUEST);
  }
  return new ObjectId(id);
}

export function oidString(id: ObjectId | string): string {
  return typeof id === 'string' ? id : id.toHexString();
}
