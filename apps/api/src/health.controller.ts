import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/guards';
import { getDb } from './database/mongo';
import { env } from './config/env';

@Controller()
export class HealthController {
  @Public()
  @Get('healthz')
  async healthz() {
    await getDb().command({ ping: 1 });
    return { ok: true, version: env.appVersion };
  }
}
