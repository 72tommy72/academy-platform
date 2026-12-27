import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  RawBodyRequest,
  Req,
  Headers,
  Header,
  StreamableFile,
} from '@nestjs/common';
import { Request } from 'express';
import { ApiExcludeEndpoint, ApiProduces, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { Locale } from 'src/common/i18n/locale';
import { RequestLocale } from 'src/common/i18n/locale.decorator';
import { PaginationQueryDto } from 'src/common/pagination';
import { CouponsService } from './coupons.service';
import { OrdersService } from './orders.service';
import { PaymentsService } from './payments.service';
import { RefundRequestsService } from './refund-requests.service';
import {
  AddToWishlistDto,
  AdminListOrdersQuery,
  CheckoutDto,
  CreateCouponDto,
  FakePaymentQuery,
  ListCouponsQuery,
  ListOrdersQuery,
  QuoteDto,
  ReceiptQuery,
  RefundOrderDto,
  ResolveAttentionDto,
  UpdateCouponDto,
} from './dto/commerce.dto';
import { WishlistService } from './wishlist.service';
import { CartService } from './cart.service';
import { GiftCodeDto, ResendGiftDto } from './dto/gift.dto';
import { GiftsService } from './gifts.service';
import { AddToCartDto, MergeCartDto } from './dto/cart.dto';
import { Audit } from '../audit/audit.decorator';

@ApiTags('Orders & payments')
@Controller()
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly refunds: RefundRequestsService,
    private readonly giftsService: GiftsService,
  ) {}

  /** Price a cart (with an optional coupon) before paying */
  @HttpCode(HttpStatus.OK)
  @Post('orders/quote')
  quote(@CurrentUser() user: AuthUser, @Body() body: QuoteDto) {
    return this.orders.quote(user, body);
  }

  /** Create an order and get the hosted payment page URL (`checkoutUrl`) */
  @Idempotent()
  @Post('orders/checkout')
  checkout(@CurrentUser() user: AuthUser, @Body() body: CheckoutDto) {
    return this.orders.checkout(user, body);
  }

  /** My orders; `refundRequestStatus` is the status of the latest refund request (null: none) */
  @Get('orders/me')
  async findMine(
    @CurrentUser('id') userId: string,
    @Query() query: ListOrdersQuery,
  ) {
    const page = await this.orders.findMine(userId, query);
    const status = await this.refunds.statusOf(page.data.map((o) => o.id));
    return {
      ...page,
      data: page.data.map((order) => ({
        ...order,
        refundRequestStatus: status.get(order.id) ?? null,
      })),
    };
  }

  /** [Admin] All orders with their buyer: filter by status, buyer, provider, attention; search by reference, email or name */
  @Roles(Role.ADMIN)
  @Get('orders')
  findAll(@Query() query: AdminListOrdersQuery) {
    return this.orders.findAll(query);
  }

  /**
   * One of my orders (admins: any), with `refund { canRequest, blockedBy,
   * deadline, request }` for the "Request a refund" button, and `gift` for
   * gift orders
   */
  @Get('orders/:id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    const order = await this.orders.findOne(id, user);
    const [refund, gift] = await Promise.all([
      this.refunds.forOrder(order, user),
      order.isGift ? this.giftsService.forOrder(order.id) : null,
    ]);
    return { ...order, refund, gift };
  }

  /**
   * Download the PDF receipt of a paid (or refunded) order, in the request
   * language (`?lang=` / Accept-Language); `tz` sets the time zone of its dates
   */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('orders/:id/receipt')
  @ApiProduces('application/pdf')
  @Header('Content-Type', 'application/pdf')
  @Header('Cache-Control', 'private, no-store')
  async receipt(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Query() query: ReceiptQuery,
    @RequestLocale() locale: Locale,
  ) {
    const { pdf, filename } = await this.orders.receipt(
      id,
      user,
      locale,
      query.tz,
    );
    return new StreamableFile(pdf, {
      disposition: `attachment; filename="${filename}"`,
    });
  }

  /** [Admin] Mark an order flagged for attention as dealt with */
  @Roles(Role.ADMIN)
  @Audit('order.attention_resolved', { target: 'order', body: ['note'] })
  @HttpCode(HttpStatus.OK)
  @Post('orders/:id/attention/resolve')
  resolveAttention(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() _body: ResolveAttentionDto,
  ) {
    return this.orders.resolveAttention(id, user);
  }

  /** Cancel a pending order */
  @HttpCode(HttpStatus.OK)
  @Post('orders/:id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orders.cancel(id, user);
  }

  /**
   * [Admin] Refund a paid order through the payment provider and remove course
   * access. With `manual: true` the refund is only recorded (money returned
   * outside the API).
   */
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @Audit('order.refund_issued', {
    target: 'order',
    body: ['reason', 'manual'],
  })
  @Idempotent()
  @Post('orders/:id/refund')
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: RefundOrderDto,
  ) {
    return this.orders.refund(id, user, body);
  }

  /** Paymob "transaction processed" callback (HMAC-verified) */
  @Public()
  @SkipThrottle()
  @HttpCode(HttpStatus.OK)
  @Post('payments/paymob/webhook')
  paymobWebhook(
    @Body() body: Record<string, unknown>,
    @Query('hmac') hmac?: string,
  ) {
    return this.payments.handlePaymobCallback(body, hmac);
  }

  /** Stripe webhook (signature-verified on the raw body) */
  @Public()
  @SkipThrottle()
  @HttpCode(HttpStatus.OK)
  @Post('payments/stripe/webhook')
  stripeWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string,
  ) {
    return this.payments.handleStripeWebhook(req.rawBody, signature);
  }

  /** Payment methods enabled for checkout (`provider` in POST /orders/checkout) */
  @Public()
  @Get('payments/providers')
  providers() {
    return this.payments.providers();
  }

  /** Development only (PAYMENT_PROVIDER=fake): complete a pending order */
  @ApiExcludeEndpoint()
  @Public()
  @Get('payments/fake/:orderId/complete')
  completeFake(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Query() query: FakePaymentQuery,
  ) {
    return this.payments.completeFakePayment(
      orderId,
      query.result ?? 'success',
    );
  }
}

@ApiTags('Coupons')
@Controller('coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  /** [Instructor] Create a coupon for one of my courses ([Admin] or site-wide) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Audit('coupon.created', {
    target: 'coupon',
    targetId: 'response',
    body: ['code', 'type', 'value', 'courseId', 'maxRedemptions', 'expiresAt'],
  })
  @Idempotent()
  @Post()
  create(@Body() body: CreateCouponDto, @CurrentUser() user: AuthUser) {
    return this.coupons.create(body, user);
  }

  /** [Instructor] Coupons of my courses ([Admin] all) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Get()
  findAll(@Query() query: ListCouponsQuery, @CurrentUser() user: AuthUser) {
    return this.coupons.findAll(query, user);
  }

  /** [Instructor] Activate/deactivate, change limits */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Audit('coupon.updated', {
    target: 'coupon',
    body: ['isActive', 'maxRedemptions', 'expiresAt'],
  })
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCouponDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.coupons.update(id, body, user);
  }

  /** [Instructor] Delete a coupon that was never used */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Audit('coupon.deleted', { target: 'coupon' })
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.coupons.remove(id, user);
  }
}

@ApiTags('Wishlist')
@Controller('wishlist')
export class WishlistController {
  constructor(private readonly wishlist: WishlistService) {}

  /** My wishlist */
  @Get()
  list(@CurrentUser('id') userId: string, @Query() query: PaginationQueryDto) {
    return this.wishlist.list(userId, query);
  }

  /** Add a course (idempotent) */
  @Post()
  add(@CurrentUser('id') userId: string, @Body() body: AddToWishlistDto) {
    return this.wishlist.add(userId, body.courseId);
  }

  /** Remove a course */
  @Delete(':courseId')
  remove(
    @CurrentUser('id') userId: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.wishlist.remove(userId, courseId);
  }
}

@ApiTags('Cart')
@Controller('cart')
export class CartController {
  constructor(private readonly cart: CartService) {}

  /**
   * My cart (the same on every device): items with `available` / `problem`,
   * `checkout` (the ids to send to POST /orders/checkout) and their `quote`
   */
  @Get()
  get(@CurrentUser() user: AuthUser, @RequestLocale() locale: Locale) {
    return this.cart.get(user, locale);
  }

  /** Add a course or a bundle `{ courseId }` / `{ bundleId }` (idempotent) */
  @Post('items')
  add(
    @CurrentUser() user: AuthUser,
    @Body() body: AddToCartDto,
    @RequestLocale() locale: Locale,
  ) {
    return this.cart.add(user, body, locale);
  }

  /** What a visitor put in the cart before logging in `{ courseIds, bundleIds }` */
  @HttpCode(HttpStatus.OK)
  @Post('merge')
  merge(
    @CurrentUser() user: AuthUser,
    @Body() body: MergeCartDto,
    @RequestLocale() locale: Locale,
  ) {
    return this.cart.merge(user, body, locale);
  }

  @Delete('items/:id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @RequestLocale() locale: Locale,
  ) {
    return this.cart.remove(user, id, locale);
  }

  /** Empty the cart */
  @Delete()
  clear(@CurrentUser() user: AuthUser, @RequestLocale() locale: Locale) {
    return this.cart.clear(user, locale);
  }
}

@ApiTags('Gifts')
@Controller('gifts')
export class GiftsController {
  constructor(private readonly gifts: GiftsService) {}

  /** Gifts I bought (buy one: POST /orders/checkout with `gift`) */
  @Get('sent')
  sent(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.gifts.sent(user, query);
  }

  /** Email the gift again with a new code, optionally to a corrected address */
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post(':id/resend')
  resend(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: ResendGiftDto,
  ) {
    return this.gifts.resend(id, user, body);
  }

  /** What a gift code holds, before redeeming it `{ code }` (from, message, courses) */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('preview')
  preview(@Body() body: GiftCodeDto) {
    return this.gifts.preview(body.code);
  }

  /** Redeem a gift `{ code }`: its courses (those I don't have yet) are mine */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('redeem')
  redeem(@CurrentUser() user: AuthUser, @Body() body: GiftCodeDto) {
    return this.gifts.redeem(body.code, user);
  }
}
