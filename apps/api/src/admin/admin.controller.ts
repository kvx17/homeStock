import { Inject, Controller, Get, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { serialize } from '../common/serialize';
import { Auth, SuperAdminGuard } from '../auth/guards';
import type { AuthedRequest } from '../auth/auth.types';
import { ExportService } from '../export/export.service';
import { AuditService } from '../audit/audit.service';

@Controller()

export class AdminController {
  constructor(
    @Inject(ExportService) private readonly exports: ExportService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('household/export')
  @Auth('admin')
  async exportHousehold(@Req() req: AuthedRequest, @Res() res: Response) {
    const data = await this.exports.exportHousehold(
      {
        householdId: req.householdId!,
        userId: req.user!.id,
        role: req.user!.isSuperAdmin ? 'superadmin' : req.membership!.role,
      },
      req.user!,
    );
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="homestock-${req.householdId!.toHexString()}.json"`,
    );
    res.send(JSON.stringify(serialize(data), null, 2));
  }

  @Get('household/audit')
  @Auth('admin')
  async householdAudit(@Req() req: AuthedRequest) {
    return serialize(await this.audit.list(req.householdId!, 200));
  }

  @Get('admin/users')
  @UseGuards(SuperAdminGuard)
  async users(@Req() req: AuthedRequest) {
    return serialize(await this.exports.listUsers(req.user!));
  }

  @Get('admin/audit')
  @UseGuards(SuperAdminGuard)
  async adminAudit(@Query('limit') limit?: string) {
    return serialize(await this.audit.list(undefined, limit ? Number(limit) : 200));
  }
}
