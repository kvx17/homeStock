import { Inject, Controller, Get, Query, Req } from '@nestjs/common';
import { searchQuerySchema } from '@homestock/shared';
import { ZodPipe } from '../common/zod.pipe';
import { serialize } from '../common/serialize';
import { Auth, RequireScopes } from '../auth/guards';
import type { AuthedRequest } from '../auth/auth.types';
import { SearchService } from './search.service';

@Controller('search')

export class SearchController {
  constructor(@Inject(SearchService) private readonly search: SearchService) {}

  @Get()
  @Auth()
  @RequireScopes('read')
  async searchAll(
    @Req() req: AuthedRequest,
    @Query(new ZodPipe(searchQuerySchema)) query: { q: string },
  ) {
    return serialize(
      await this.search.search(
        {
          householdId: req.householdId!,
          userId: req.user!.id,
          role: req.user!.isSuperAdmin ? 'superadmin' : req.membership!.role,
        },
        query.q,
      ),
    );
  }
}
