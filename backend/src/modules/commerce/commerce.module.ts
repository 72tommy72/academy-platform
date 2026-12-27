import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AffiliatesModule } from '../affiliates/affiliates.module';
import { BundlesModule } from '../bundles/bundles.module';
import { Course } from '../courses/entities/course.entity';
import { SubscriptionPlan } from '../subscriptions/entities/subscription-plan.entity';
import { EnrollmentModule } from '../enrollments/enrollment.module';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { User } from '../users/entities/user.entity';
import {
  CartController,
  CouponsController,
  GiftsController,
  OrdersController,
  WishlistController,
} from './commerce.controller';
import { CouponsService } from './coupons.service';
import { Coupon } from './entities/coupon.entity';
import { OrderItem } from './entities/order-item.entity';
import { Order } from './entities/order.entity';
import { CartItem } from './entities/cart-item.entity';
import { CartService } from './cart.service';
import { Gift } from './entities/gift.entity';
import { GiftsService } from './gifts.service';
import { RefundRequest } from './entities/refund-request.entity';
import { WishlistItem } from './entities/wishlist-item.entity';
import { OrdersService } from './orders.service';
import { PaymentsService } from './payments.service';
import { FakeGateway } from './payments/fake.gateway';
import {
  PAYMENT_GATEWAYS,
  PaymentGateway,
  PaymentGateways,
} from './payments/payment-gateway';
import { PaymobGateway } from './payments/paymob.gateway';
import { StripeGateway } from './payments/stripe.gateway';
import { PricingService } from './pricing.service';
import { RefundRequestsController } from './refund-requests.controller';
import { RefundRequestsService } from './refund-requests.service';
import { WishlistService } from './wishlist.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Order,
      OrderItem,
      RefundRequest,
      CartItem,
      Gift,
      Coupon,
      WishlistItem,
      Course,
      Enrollment,
      User,
      SubscriptionPlan,
    ]),
    EnrollmentModule,
    BundlesModule,
    AffiliatesModule,
  ],
  controllers: [
    OrdersController,
    CouponsController,
    WishlistController,
    RefundRequestsController,
    CartController,
    GiftsController,
  ],
  providers: [
    PricingService,
    OrdersService,
    PaymentsService,
    RefundRequestsService,
    CartService,
    GiftsService,
    CouponsService,
    WishlistService,
    {
      // PAYMENT_PROVIDER: comma separated, the first one is the default.
      provide: PAYMENT_GATEWAYS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new PaymentGateways(
          config
            .get<string>('PAYMENT_PROVIDER', 'disabled')
            .split(',')
            .map((p) => p.trim())
            .flatMap((provider): PaymentGateway[] => {
              switch (provider) {
                case 'paymob':
                  return [new PaymobGateway(config)];
                case 'stripe':
                  return [new StripeGateway(config)];
                case 'fake':
                  return [new FakeGateway(config)];
                default:
                  return [];
              }
            }),
        ),
    },
  ],
  exports: [OrdersService, WishlistService],
})
export class CommerceModule {}
