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
import {
  AuthUser,
  CurrentUser,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
import { Audit } from '../audit/audit.decorator';
import {
  ApproveRefundRequestDto,
  CreateRefundRequestDto,
  ListRefundRequestsQuery,
  RejectRefundRequestDto,
} from './dto/refund-request.dto';
import { RefundRequestsService } from './refund-requests.service';

@ApiTags('Refund requests')
@Controller()
export class RefundRequestsController {
  constructor(private readonly refunds: RefundRequestsService) {}

  /**
   * Ask for a refund of my paid order `{ reason, details? }`, within
   * REFUND_REQUEST_DAYS of the payment (`GET /orders/:id` tells whether it's possible)
   */
  @Idempotent()
  @Post('orders/:id/refund-request')
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: CreateRefundRequestDto,
  ) {
    return this.refunds.create(id, user, body);
  }

  /** My refund requests, newest first */
  @Get('refund-requests/me')
  mine(@CurrentUser() user: AuthUser, @Query() query: ListRefundRequestsQuery) {
    return this.refunds.mine(user, query);
  }

  /** Withdraw my request while it waits for review */
  @HttpCode(HttpStatus.OK)
  @Post('refund-requests/:id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.refunds.cancel(id, user);
  }

  /** [Admin] Refund requests (`status=pending`: the queue, oldest first) with the buyer, the order and their progress */
  @Roles(Role.ADMIN)
  @Get('admin/refund-requests')
  list(@Query() query: ListRefundRequestsQuery) {
    return this.refunds.list(query);
  }

  @Roles(Role.ADMIN)
  @Get('admin/refund-requests/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.refunds.findOne(id);
  }

  /** [Admin] Approve: refunds the order through its provider (`manual: true` only records it) */
  @Roles(Role.ADMIN)
  @Audit('refund_request.approved', {
    target: 'refund_request',
    body: ['note', 'manual'],
  })
  @Idempotent()
  @HttpCode(HttpStatus.OK)
  @Post('admin/refund-requests/:id/approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: ApproveRefundRequestDto,
  ) {
    return this.refunds.approve(id, user, body);
  }

  /** [Admin] Decline with a note `{ note }` (the buyer is told, and emailed) */
  @Roles(Role.ADMIN)
  @Audit('refund_request.rejected', {
    target: 'refund_request',
    body: ['note'],
  })
  @HttpCode(HttpStatus.OK)
  @Post('admin/refund-requests/:id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: RejectRefundRequestDto,
  ) {
    return this.refunds.reject(id, user, body);
  }
}
