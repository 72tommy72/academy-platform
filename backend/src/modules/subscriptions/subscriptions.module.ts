import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommerceModule } from '../commerce/commerce.module';
import { NotificationModule } from '../notifications/notification.module';
import { PayoutsModule } from '../payouts/payouts.module';
import { SubscriptionPeriod } from './entities/subscription-period.entity';
import { SubscriptionPlan } from './entities/subscription-plan.entity';
import { SubscriptionUsage } from './entities/subscription-usage.entity';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SubscriptionPlan,
      SubscriptionPeriod,
      SubscriptionUsage,
    ]),
    CommerceModule,
    PayoutsModule,
    NotificationModule,
  ],
  controllers: [SubscriptionsController],
  providers: [SubscriptionsService],
  exports: [SubscriptionsService],
})
export class SubscriptionsModule {}
