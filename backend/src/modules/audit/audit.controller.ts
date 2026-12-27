import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { AuditService } from './audit.service';
import { ListAuditLogsQuery } from './dto/audit.dto';

@ApiTags('Admin')
@Roles(Role.ADMIN)
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  /** [Admin] Who did what: role changes, approvals, refunds, payouts, ... */
  @Get()
  list(@Query() query: ListAuditLogsQuery) {
    return this.audit.list(query);
  }
}
