import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AuthUser,
  CurrentUser,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { Audit } from '../audit/audit.decorator';
import { ReportsService } from './reports.service';
import {
  CreateReportDto,
  ListReportedItemsQuery,
  ListReportsQuery,
  ResolveReportDto,
} from './dto/report.dto';

@ApiTags('Reports & moderation')
@Controller()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Report a course, review, question, answer or user to the admins */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Idempotent()
  @Post('reports')
  create(@CurrentUser() user: AuthUser, @Body() body: CreateReportDto) {
    return this.reports.create(user, body);
  }

  /** Reports I sent and their status */
  @Get('reports/me')
  findMine(@CurrentUser() user: AuthUser, @Query() query: ListReportsQuery) {
    return this.reports.findMine(user, query);
  }

  /** [Admin] Moderation queue grouped by item: report count, reasons, the item now and its owner */
  @Roles(Role.ADMIN)
  @Get('admin/reports/items')
  findItems(@Query() query: ListReportedItemsQuery) {
    return this.reports.findItems(query);
  }

  /** [Admin] Moderation queue, with a preview of each reported item */
  @Roles(Role.ADMIN)
  @Get('admin/reports')
  findAll(@Query() query: ListReportsQuery) {
    return this.reports.findAll(query);
  }

  /**
   * [Admin] Dismiss, remove the content (delete it / unpublish a course) or
   * suspend its author. Closes every open report on the same item.
   */
  @Roles(Role.ADMIN)
  @Audit('report.resolved', { target: 'report', body: ['action', 'note'] })
  @HttpCode(HttpStatus.OK)
  @Idempotent()
  @Post('admin/reports/:id/resolve')
  resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Body() body: ResolveReportDto,
  ) {
    return this.reports.resolve(id, admin, body);
  }
}
