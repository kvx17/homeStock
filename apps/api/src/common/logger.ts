import pino from 'pino';
import { env } from '../config/env';

export const logger = pino({
  level: env.logLevel,
  redact: {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      'password',
      'currentPassword',
      'newPassword',
      'temporaryPassword',
      'token',
    ],
    remove: true,
  },
});
