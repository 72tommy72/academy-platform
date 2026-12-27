import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Ip,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { PaginationQueryDto } from 'src/common/pagination';
import { Audit } from '../audit/audit.decorator';
import { RequireFeature } from '../feature-flags/require-feature.decorator';
import { AffiliatesService } from './affiliates.service';
import {
  JoinAffiliateDto,
  ListAffiliatesQuery,
  TrackClickDto,
  UpdateAffiliateDto,
} from './dto/affiliate.dto';

@ApiTags('Affiliates')
@RequireFeature('affiliates')
@Controller()
export class AffiliatesController {
  constructor(private readonly affiliates: AffiliatesService) {}

  /** Public: the program's terms (commission rate, attribution window, hold period, payout minimum) */
  @Public()
  @Get('affiliates/program')
  program() {
    return this.affiliates.program();
  }

  /** Join the affiliate program (any user); optional custom `code` */
  @Audit('affiliate.joined', {
    target: 'user',
    targetId: 'actor',
    body: ['code'],
  })
  @HttpCode(200)
  @Post('affiliates/me')
  join(@CurrentUser() user: AuthUser, @Body() body: JoinAffiliateDto) {
    return this.affiliates.join(user, body);
  }

  /** My code, referral links, commission rate and stats (clicks, sales, commissions) */
  @Get('affiliates/me')
  me(@CurrentUser() user: AuthUser) {
    return this.affiliates.me(user);
  }

  /** Purchases made through my links, newest first (buyers stay anonymous) */
  @Get('affiliates/me/referrals')
  referrals(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.affiliates.referrals(user, query);
  }

  /**
   * A visit through a referral link: counts the click and confirms the code.
   * Keep the code for `attributionDays` and send it as `affiliateCode` at
   * checkout.
   */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  @Post('affiliates/clicks')
  click(
    @Body() body: TrackClickDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent = '',
  ) {
    return this.affiliates.trackClick(body, ip, userAgent);
  }

  // ----- Admin -----

  /** [Admin] Affiliates with their clicks, sales and commissions */
  @Roles(Role.ADMIN)
  @Get('admin/affiliates')
  list(@Query() query: ListAffiliatesQuery) {
    return this.affiliates.list(query);
  }

  /** [Admin] Suspend / reactivate an affiliate or give them their own commission rate */
  @Audit('affiliate.updated', {
    target: 'user',
    targetId: 'userId',
    body: ['isActive', 'commissionPercent', 'note'],
  })
  @Roles(Role.ADMIN)
  @Patch('admin/affiliates/:userId')
  update(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: UpdateAffiliateDto,
  ) {
    return this.affiliates.update(userId, body);
  }
}
