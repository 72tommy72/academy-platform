import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
import { Audit } from '../audit/audit.decorator';
import { PlanCheckoutDto } from '../commerce/dto/commerce.dto';
import { OrdersService } from '../commerce/orders.service';
import { RequireFeature } from '../feature-flags/require-feature.decorator';
import { CreatePlanDto, UpdatePlanDto } from './dto/subscription.dto';
import { SubscriptionsService } from './subscriptions.service';

@ApiTags('Subscriptions')
@RequireFeature('subscriptions')
@Controller()
export class SubscriptionsController {
  constructor(
    private readonly subscriptions: SubscriptionsService,
    private readonly orders: OrdersService,
  ) {}

  /** Plans on sale. Included courses: GET /courses?includedInSubscription=true */
  @Public()
  @Get('subscriptions/plans')
  plans() {
    return this.subscriptions.listPlans();
  }

  /** Am I a subscriber, until when, and my periods */
  @Get('subscriptions/me')
  mine(@CurrentUser('id') userId: string) {
    return this.subscriptions.status(userId);
  }

  /**
   * Buy one period (month or year) of a plan: an order like a course purchase
   * (same providers, receipts, refunds). Buying while subscribed extends the
   * subscription.
   */
  @Idempotent()
  @Post('subscriptions/checkout')
  checkout(@CurrentUser() user: AuthUser, @Body() body: PlanCheckoutDto) {
    return this.orders.checkoutPlan(user, body);
  }

  // ----- Admin -----

  /** [Admin] Every plan, active or not, with its subscribers and whether it was sold */
  @Roles(Role.ADMIN)
  @Get('admin/subscription-plans')
  allPlans() {
    return this.subscriptions.adminPlans();
  }

  @Audit('subscription_plan.created', {
    target: 'subscription_plan',
    targetId: 'response',
    body: ['name', 'interval', 'price', 'currency'],
  })
  @Roles(Role.ADMIN)
  @Post('admin/subscription-plans')
  createPlan(@Body() body: CreatePlanDto) {
    return this.subscriptions.createPlan(body);
  }

  /** [Admin] Rename, describe, or stop selling a plan (price and interval are frozen once sold) */
  @Audit('subscription_plan.updated', {
    target: 'subscription_plan',
    body: ['name', 'isActive', 'price', 'interval'],
  })
  @Roles(Role.ADMIN)
  @Patch('admin/subscription-plans/:id')
  updatePlan(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdatePlanDto,
  ) {
    return this.subscriptions.updatePlan(id, body);
  }
}
