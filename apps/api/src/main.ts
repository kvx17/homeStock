import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { AppModule } from './app.module';
import { env } from './config/env';
import { logger } from './common/logger';
import { connectMongo, closeMongo } from './database/mongo';
import { bootstrapDatabase } from './database/bootstrap';
import { MediaService } from './media/media.service';

async function bootstrap() {
  await connectMongo();
  await bootstrapDatabase();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
      referrerPolicy: { policy: 'same-origin' },
    }),
  );
  app.use(
    rateLimit({
      windowMs: 60_000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );
  // Stricter limit for personal access tokens (Hermes / MCP).
  app.use(
    rateLimit({
      windowMs: 60_000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => {
        const h = req.header('authorization') || req.header('Authorization') || '';
        return !h.toLowerCase().startsWith('bearer ');
      },
      message: { message: 'Too many token requests' },
    }),
  );
  app.use(
    '/api/auth/login',
    rateLimit({
      windowMs: 15 * 60_000,
      max: 30,
      message: { message: 'Too many login attempts' },
    }),
  );
  app.use(
    '/api/invites/redeem',
    rateLimit({
      windowMs: 15 * 60_000,
      max: 20,
      message: { message: 'Too many invite attempts' },
    }),
  );

  // Same-origin only — no CORS
  app.enableShutdownHooks();

  const media = app.get(MediaService);
  await media.ensureDirs();

  await app.listen(env.port, '0.0.0.0');
  logger.info({ port: env.port }, 'HomeStock API listening');

  const shutdown = async () => {
    await app.close();
    await closeMongo();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

bootstrap().catch((err) => {
  logger.error(err, 'Failed to start');
  process.exit(1);
});
