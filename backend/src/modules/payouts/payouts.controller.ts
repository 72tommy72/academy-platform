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
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { PaginationQueryDto } from 'src/common/pagination';
import { Audit } from '../audit/audit.decorator';
import { EarningsService } from './earnings.service';
import { PayoutsService } from './payouts.service';
import {
  ListPayoutsQuery,
  PayoutAccountDto,
  PayPayoutDto,
  RejectPayoutDto,
  RequestPayoutDto,
} from './dto/payouts.dto';

/**
 * Anyone with earnings (instructors, affiliates) sees their balance and
 * withdraws it; the admin routes are marked one by one.
 */
@ApiTags('Earnings & payouts')
@Controller()
export class PayoutsController {
  constructor(
    private readonly payouts: PayoutsService,
    private readonly earnings: EarningsService,
  ) {}

  /** [Instructor/affiliate] Balances (pending / available / in payout / paid out) and payout rules */
  @Get('earnings/me')
  summary(@CurrentUser() user: AuthUser) {
    return this.payouts.summary(user);
  }

  /** [Instructor/affiliate] Earnings ledger: sales, commissions, subscription shares; negative rows for refunds */
  @Get('earnings/me/entries')
  entries(
    @CurrentUser('id') userId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.earnings.entries(userId, query);
  }

  /** [Instructor/affiliate] Where payouts are sent */
  @Get('payouts/account')
  getAccount(@CurrentUser('id') userId: string) {
    return this.payouts.getAccount(userId);
  }

  /** [Instructor/affiliate] Set payout details: bank transfer (IBAN), InstaPay or mobile wallet */
  @Audit('payout_account.updated', {
    target: 'user',
    targetId: 'actor',
    body: ['method', 'bankName'],
  })
  @Put('payouts/account')
  saveAccount(
    @CurrentUser('id') userId: string,
    @Body() body: PayoutAccountDto,
  ) {
    return this.payouts.saveAccount(userId, body);
  }

  /** [Instructor/affiliate] Withdraw the whole available balance (minimum PAYOUT_MINIMUM) */
  @Idempotent()
  @Post('payouts')
  request(@CurrentUser() user: AuthUser, @Body() body: RequestPayoutDto) {
    return this.payouts.request(user, body);
  }

  /** [Instructor/affiliate] My payouts */
  @Get('payouts/me')
  findMine(@CurrentUser() user: AuthUser, @Query() query: ListPayoutsQuery) {
    return this.payouts.findMine(user, query);
  }

  /** [Instructor/affiliate] Withdraw a payout request no admin has started processing */
  @HttpCode(HttpStatus.OK)
  @Post('payouts/:id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.payouts.cancel(id, user);
  }

  // ----- Admin -----

  /** [Admin] Payout requests (oldest first) */
  @Roles(Role.ADMIN)
  @Get('admin/payouts')
  findAll(@Query() query: ListPayoutsQuery) {
    return this.payouts.findAll(query);
  }

  /** [Admin] A payout, its destination and the earnings it covers */
  @Roles(Role.ADMIN)
  @Get('admin/payouts/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.findOne(id);
  }

  /**
   * [Admin] Take the payout to send the money. Freezes the amount (refunds
   * since the request are deducted) and stops the instructor from cancelling.
   * Send exactly the returned `amount`, then call `pay`.
   */
  @Roles(Role.ADMIN)
  @Audit('payout.started', { target: 'payout' })
  @HttpCode(HttpStatus.OK)
  @Idempotent()
  @Post('admin/payouts/:id/start')
  start(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.payouts.start(id, admin);
  }

  /** [Admin] Record that the money was sent (with the transfer reference) */
  @Roles(Role.ADMIN)
  @Audit('payout.paid', { target: 'payout', body: ['reference', 'note'] })
  @HttpCode(HttpStatus.OK)
  @Idempotent()
  @Post('admin/payouts/:id/pay')
  pay(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Body() body: PayPayoutDto,
  ) {
    return this.payouts.pay(id, admin, body);
  }

  /** [Admin] Refuse a payout: its earnings become available again */
  @Roles(Role.ADMIN)
  @Audit('payout.rejected', { target: 'payout', body: ['reason'] })
  @HttpCode(HttpStatus.OK)
  @Idempotent()
  @Post('admin/payouts/:id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Body() body: RejectPayoutDto,
  ) {
    return this.payouts.reject(id, admin, body);
  }
}
