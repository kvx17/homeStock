import { HttpException, HttpStatus } from '@nestjs/common';

export class AppError extends HttpException {
  constructor(
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    extra: Record<string, unknown> = {},
  ) {
    super({ message, ...extra }, status);
  }
}

export function notFound(entity = 'Resource'): never {
  throw new AppError(`${entity} not found`, HttpStatus.NOT_FOUND);
}

export function forbidden(message = 'Forbidden'): never {
  throw new AppError(message, HttpStatus.FORBIDDEN);
}

export function unauthorized(message = 'Unauthorized'): never {
  throw new AppError(message, HttpStatus.UNAUTHORIZED);
}

export function conflict(message: string): never {
  throw new AppError(message, HttpStatus.CONFLICT);
}
