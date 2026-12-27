import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, Not, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import {
  Events,
  OrderEvent,
  OrderNeedsAttentionEvent,
} from 'src/common/events';
import { Locale } from 'src/common/i18n/locale';
import { isAdmin } from 'src/common/ownership';
import { refundLockKey, withAdvisoryLock } from 'src/common/advisory-lock';
import { escapeLike, paginate, toSkipTake } from 'src/common/pagination';
import { Course } from '../courses/entities/course.entity';
import { EnrollmentService } from '../enrollments/enrollment.service';
import { JobsService } from '../../infra/jobs/jobs.service';
import { User } from '../users/entities/user.entity';
import { OrderStatus, PaymentProvider } from './commerce.enums';
import { Coupon } from './entities/coupon.entity';
import { OrderItem } from './entities/order-item.entity';
import { Order } from './entities/order.entity';
import { Gift, GiftStatus } from './entities/gift.entity';
import { GiftsService } from './gifts.service';
import { PAYMENT_GATEWAYS, PaymentGateways } from './payments/payment-gateway';
import { PricingService, Quote } from './pricing.service';
import {
  AdminListOrdersQuery,
  CheckoutDto,
  GiftDto,
  ListOrdersQuery,
  PlanCheckoutDto,
  QuoteDto,
  RefundOrderDto,
} from './dto/commerce.dto';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { AffiliatesService, Referral } from '../affiliates/affiliates.service';
import { OrderItemKind } from './entities/order-item.entity';
import { renderReceiptPdf } from './receipt-pdf';

/**
 * The affiliate's cut of one item: courses only (not subscriptions or free
 * items), and never on a course the affiliate teaches.
 */
function commission(
  item: Quote['items'][number],
  referral: Referral | null,
): Pick<OrderItem, 'affiliateId' | 'affiliateCommission'> {
  if (
    !referral ||
    item.kind !== OrderItemKind.COURSE ||
    item.finalPrice <= 0 ||
    item.teacherId === referral.affiliateId
  ) {
    return { affiliateId: null, affiliateCommission: 0 };
  }
  const minor = Math.round(
    (Math.round(item.finalPrice * 100) * referral.percent) / 100,
  );
  return minor > 0
    ? { affiliateId: referral.affiliateId, affiliateCommission: minor / 100 }
    : { affiliateId: null, affiliateCommission: 0 };
}

/** Admin notes (why an order needs attention) aren't for the buyer. */
function forBuyer(order: Order): Order {
  const { attentionReason: _reason, attentionAt: _at, ...rest } = order;
  return rest as Order;
}

/** Orders a payment can still complete (a buyer may pay an order they cancelled). */
const PAYABLE = [
  OrderStatus.PENDING,
  OrderStatus.FAILED,
  OrderStatus.CANCELLED,
];

@Injectable()
export class OrdersService implements OnModuleInit {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order) private readonly orders: Repository<Order>,
    @InjectRepository(Coupon) private readonly coupons: Repository<Coupon>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Gift) private readonly gifts: Repository<Gift>,
    @InjectDataSource() private readonly db: DataSource,
    @Inject(PAYMENT_GATEWAYS)
    private readonly gateways: PaymentGateways,
    private readonly pricing: PricingService,
    private readonly enrollments: EnrollmentService,
    private readonly events: EventEmitter2,
    private readonly jobs: JobsService,
    private readonly flags: FeatureFlagsService,
    private readonly affiliates: AffiliatesService,
    private readonly config: ConfigService,
    private readonly giftsService: GiftsService,
  ) {}

  onModuleInit() {
    this.jobs.every('orders.expire-pending', 15 * 60_000, async () => {
      await this.expireStalePending();
    });
  }

  // ---------------------------------------------------------------------------
  // Checkout
  // ---------------------------------------------------------------------------

  async quote(user: AuthUser, dto: QuoteDto) {
    if (dto.bundleIds?.length) await this.flags.assertEnabled('bundles', user);
    if (dto.asGift) {
      await this.flags.assertEnabled('gifts', user);
      if (dto.bundleIds?.length) {
        throw new BadRequestException(
          'Gifts are for single courses: remove the bundles',
        );
      }
    }
    return this.pricing.quote(user, dto, dto.couponCode, {
      forGift: !!dto.asGift,
    });
  }

  /**
   * Freezes the quote into a pending order and opens a hosted checkout.
   * A 100%-discounted order is completed immediately without a payment.
   *
   * Checkouts of the same user are serialised with a Postgres advisory lock,
   * so "one coupon per student" and "no duplicate purchase" can't be raced.
   */
  async checkout(user: AuthUser, dto: CheckoutDto) {
    if (dto.bundleIds?.length) await this.flags.assertEnabled('bundles', user);
    if (dto.gift) {
      await this.flags.assertEnabled('gifts', user);
      if (dto.bundleIds?.length) {
        throw new BadRequestException(
          'Gifts are for single courses: remove the bundles',
        );
      }
      if (dto.gift.recipientEmail === user.email.toLowerCase()) {
        throw new BadRequestException(
          'This is your own email: buy the courses for yourself instead',
        );
      }
    }
    return this.withLock(`checkout:${user.id}`, async () =>
      this.place(
        user,
        await this.pricing.quote(user, dto, dto.couponCode, {
          forGift: !!dto.gift,
        }),
        dto,
        await this.affiliates.forCheckout(dto.affiliateCode, user),
      ),
    );
  }

  /** Buys one period of a subscription plan (see SubscriptionsService). */
  async checkoutPlan(user: AuthUser, dto: PlanCheckoutDto) {
    return this.withLock(`checkout:${user.id}`, async () =>
      this.place(user, await this.pricing.quotePlan(dto.planId), dto),
    );
  }

  private async place(
    user: AuthUser,
    quote: Quote,
    dto: { provider?: PaymentProvider; phone?: string; gift?: GiftDto },
    referral: Referral | null = null,
  ) {
    const free = quote.total === 0;

    const gateway = dto.provider
      ? this.gateways.get(dto.provider)
      : this.gateways.default;
    if (!free && !gateway) {
      if (dto.provider && this.gateways.enabled.length) {
        throw new BadRequestException(
          `This payment method is not available (available: ${this.gateways.enabled.join(', ')})`,
        );
      }
      throw new ServiceUnavailableException('Online payments are not enabled');
    }
    if (!free && gateway?.supportsCurrency?.(quote.currency) === false) {
      throw new BadRequestException(
        `This payment method can't take payments in ${quote.currency}` +
          (this.gateways.enabled.length > 1
            ? ` (other methods: ${this.gateways.enabled.filter((p) => p !== gateway.provider).join(', ')})`
            : ''),
      );
    }

    const buyer = await this.users.findOneOrFail({
      where: { id: user.id },
      select: { id: true, email: true, userName: true, phone: true },
    });
    const phone = dto.phone ?? buyer.phone;
    if (!free && gateway?.requiresPhone && !phone) {
      throw new BadRequestException(
        'A phone number is required to pay (add it to your profile or send "phone")',
      );
    }

    // A new checkout supersedes the user's open orders for the same courses
    // or with the same coupon (e.g. they went back and changed the cart).
    await this.cancelSupersededOrders(user.id, quote);

    // Free orders consume the coupon right now, atomically.
    if (free && quote.coupon && !(await this.reserveCoupon(quote.coupon.id))) {
      throw new BadRequestException('This coupon has been fully redeemed');
    }

    const order = await this.orders.save(
      this.orders.create({
        userId: user.id,
        orderNumber: await this.nextOrderNumber(),
        status: OrderStatus.PENDING,
        currency: quote.currency,
        subtotal: quote.subtotal,
        discount: quote.discount,
        total: quote.total,
        couponId: quote.coupon?.id ?? null,
        couponCode: quote.coupon?.code ?? null,
        provider: free ? PaymentProvider.FREE : gateway!.provider,
        isGift: !!dto.gift,
        items: quote.items.map((i) => ({
          kind: i.kind,
          courseId: i.courseId,
          courseTitle: i.courseTitle,
          teacherId: i.teacherId,
          bundleId: i.bundleId,
          planId: i.planId,
          price: i.price,
          discount: i.discount,
          finalPrice: i.finalPrice,
          ...commission(i, referral),
        })) as OrderItem[],
      }),
    );

    if (dto.gift) {
      await this.gifts.save(
        this.gifts.create({
          orderId: order.id,
          buyerId: user.id,
          recipientEmail: dto.gift.recipientEmail,
          recipientName: dto.gift.recipientName || null,
          message: dto.gift.message || null,
        }),
      );
    }

    if (free) {
      await this.markPaid(order.id, null, { couponReserved: true });
      return { order: await this.findOne(order.id, user), checkoutUrl: null };
    }

    try {
      const session = await gateway!.createCheckout(order, {
        email: buyer.email,
        name: buyer.userName,
        phone: phone ?? null,
      });
      await this.orders.update(order.id, {
        checkoutUrl: session.checkoutUrl,
        providerIntentionId: session.providerIntentionId ?? null,
        providerOrderId: session.providerOrderId ?? null,
      });
      return {
        order: await this.findOne(order.id, user),
        checkoutUrl: session.checkoutUrl,
      };
    } catch (error) {
      await this.markFailed(order.id, 'Could not start the payment');
      throw error;
    }
  }

  // ---------------------------------------------------------------------------
  // Payment results (called by the webhook / simulator)
  // ---------------------------------------------------------------------------

  /**
   * Marks an order paid and grants access to its courses.
   *  - Race-safe: only the call that flips the status counts the coupon and
   *    sends the "paid" event.
   *  - Retryable: access is (re)granted idempotently on every call for a paid
   *    order, so a retry of a half-processed callback completes the job.
   * Returns the order's resulting status.
   */
  async markPaid(
    orderId: string,
    transactionId: string | null,
    options: { couponReserved?: boolean } = {},
  ): Promise<OrderStatus> {
    const flip = await this.orders
      .createQueryBuilder()
      .update(Order)
      .set({
        status: OrderStatus.PAID,
        paidAt: () => 'now()',
        providerTransactionId: transactionId,
        failureReason: null,
      })
      .where('id = :orderId', { orderId })
      .andWhere('status IN (:...payable)', { payable: PAYABLE })
      .returning(['status'])
      .execute();
    const flipped = !!flip.affected;

    const order = await this.orders.findOneOrFail({
      where: { id: orderId },
      relations: { items: true },
    });
    if (order.status !== OrderStatus.PAID) return order.status;

    if (flipped && order.couponId && !options.couponReserved) {
      // The buyer already paid the discounted price: honour it, but record
      // when a coupon limit was overrun by concurrent checkouts.
      if (!(await this.reserveCoupon(order.couponId))) {
        this.logger.warn(
          { orderId, couponId: order.couponId },
          'Coupon limit exceeded by a paid order',
        );
        await this.coupons.increment(
          { id: order.couponId },
          'redemptionsCount',
          1,
        );
      }
    }

    // Two checkouts of the same course can both get paid (the buyer kept an
    // old payment page open): keep the money, but tell the admins.
    // A gift gives the buyer nothing: the recipient redeems it (GiftsService).
    const duplicates =
      flipped && order.userId && !order.isGift
        ? await this.coursesPaidElsewhere(order.userId, order.id, order)
        : new Set<string>();

    const deleted = order.isGift
      ? (await this.coursesOf(order)).filter((c) => c.deletedAt).length
      : await this.grantCourses(order);
    // Every call, not only the first: a retried webhook finishes a delivery
    // that failed half-way.
    if (order.isGift) await this.giftsService.deliver(order.id);

    if (flipped) {
      // One allocation per paid order: the flip above is the only place a
      // status becomes paid, so the series has no duplicates and no gaps.
      if (!order.receiptNumber) {
        order.receiptNumber = await this.assignReceiptNumber(order.id);
      }
      await this.events.emitAsync(Events.ORDER_PAID, this.toEvent(order));
      if (duplicates.size) {
        await this.events.emitAsync(Events.ORDER_NEEDS_ATTENTION, {
          orderId: order.id,
          reason: `paid for ${duplicates.size} course(s) the buyer already owned through another order — consider refunding it`,
        } satisfies OrderNeedsAttentionEvent);
      }
      if (deleted) {
        // The course was deleted while the buyer was on the payment page:
        // access is recorded, but the buyer can't use it until it's recovered.
        await this.events.emitAsync(Events.ORDER_NEEDS_ATTENTION, {
          orderId: order.id,
          reason: `paid for ${deleted} course(s) deleted in the meantime — recover the course or refund the order`,
        } satisfies OrderNeedsAttentionEvent);
      }
    }
    return OrderStatus.PAID;
  }

  /**
   * The next receipt number in the series.
   *
   * Postgres hands out the value, so two workers recording two payments at the
   * same instant cannot receive the same number. A payment that fails before
   * the order is paid never reaches this, which is what keeps the series
   * contiguous.
   */
  private async nextOrderNumber(): Promise<string> {
    const [{ nextval }] = await this.orders.query(
      `SELECT nextval('order_number_seq') AS nextval`,
    );
    return `ORD-${nextval}`;
  }

  /** The order's number, allocated for orders placed before the series existed. */
  private async orderNumberFor(order: Order): Promise<string> {
    if (order.orderNumber) return order.orderNumber;
    const value = await this.nextOrderNumber();
    await this.orders.update({ id: order.id }, { orderNumber: value });
    return value;
  }

  private async assignReceiptNumber(orderId: string): Promise<string> {
    const [{ nextval }] = await this.orders.query(
      `SELECT nextval('order_receipt_number_seq') AS nextval`,
    );
    const value = `RC-${nextval}`;
    await this.orders.update({ id: orderId }, { receiptNumber: value });
    return value;
  }

  /** The number a receipt carries, allocated for orders paid before the series existed. */
  private async receiptNumberFor(order: Order): Promise<string> {
    if (order.receiptNumber) return order.receiptNumber;
    return this.assignReceiptNumber(order.id);
  }

  async markFailed(orderId: string, reason: string) {
    await this.orders.update(
      { id: orderId, status: OrderStatus.PENDING },
      { status: OrderStatus.FAILED, failureReason: reason.slice(0, 500) },
    );
  }

  // ---------------------------------------------------------------------------
  // Reads & lifecycle
  // ---------------------------------------------------------------------------

  async findMine(userId: string, query: ListOrdersQuery) {
    const [data, total] = await this.orders.findAndCount({
      where: { userId, ...(query.status && { status: query.status }) },
      relations: { items: true },
      order: { createdAt: 'DESC' },
      ...toSkipTake(query),
    });
    return paginate(data.map(forBuyer), total, query);
  }

  /** Admin: every order, with its buyer; filters for the orders screen. */
  async findAll(query: AdminListOrdersQuery) {
    const qb = this.orders
      .createQueryBuilder('o')
      .withDeleted() // buyers of deleted (restorable) accounts
      .leftJoinAndSelect('o.items', 'items')
      .leftJoin('o.user', 'user')
      .addSelect(['user.id', 'user.userName', 'user.email', 'user.avatar'])
      .orderBy('o.createdAt', 'DESC');
    if (query.status)
      qb.andWhere('o.status = :status', { status: query.status });
    if (query.userId)
      qb.andWhere('o.userId = :userId', { userId: query.userId });
    if (query.provider) {
      qb.andWhere('o.provider = :provider', { provider: query.provider });
    }
    if (query.needsAttention !== undefined) {
      qb.andWhere(
        query.needsAttention
          ? 'o.attentionAt IS NOT NULL'
          : 'o.attentionAt IS NULL',
      );
    }
    if (query.refundPending !== undefined) {
      const pending = `(o.status = 'paid' AND o.providerRefundId IS NOT NULL)`;
      qb.andWhere(query.refundPending ? pending : `NOT ${pending}`);
    }
    if (query.search) {
      const term = query.search.toLowerCase();
      // A reference (the start of the id), or part of the buyer's email or
      // name ("abed" could be either).
      const reference = /^[0-9a-f-]{4,36}$/.test(term);
      qb.andWhere(
        new Brackets((w) => {
          w.where('user.email ILIKE :term').orWhere(
            'user.userName ILIKE :term',
          );
          // Admins quote the number on the receipt (RC-1004) far more often
          // than the order id; the id stays searchable for old links.
          if (reference) {
            w.orWhere('o.id::text LIKE :reference').orWhere(
              'o."receiptNumber" ILIKE :reference',
            );
          }
        }),
        {
          term: `%${escapeLike(term)}%`,
          reference: `${escapeLike(term)}%`,
        },
      );
    }
    const { skip, take } = toSkipTake(query);
    const [data, total] = await qb.skip(skip).take(take).getManyAndCount();
    return paginate(data, total, query);
  }

  /** An order an admin should look at (listed with ?needsAttention=true). */
  @OnEvent(Events.ORDER_NEEDS_ATTENTION)
  async flagForAttention(e: OrderNeedsAttentionEvent) {
    try {
      // Several reasons at once (paid twice for a course deleted meanwhile)
      // are all kept; a new flag after a resolution starts over.
      await this.orders.query(
        `UPDATE orders
            SET "attentionReason" = LEFT(CASE WHEN "attentionAt" IS NOT NULL
                                               AND "attentionReason" IS NOT NULL
                                              THEN "attentionReason" || E'\n' || $2
                                              ELSE $2 END, 2000),
                "attentionAt" = COALESCE("attentionAt", now())
          WHERE id = $1`,
        [e.orderId, e.reason],
      );
    } catch (error) {
      this.logger.error(
        `Could not flag order ${e.orderId}: ${(error as Error).message}`,
      );
    }
  }

  /** Admin: dealt with (the reason stays on the order for the record). */
  async resolveAttention(id: string, admin: AuthUser) {
    const order = await this.findOne(id, admin);
    if (!order.attentionAt) {
      throw new ConflictException('This order does not need attention');
    }
    await this.orders.update(id, { attentionAt: null });
    return this.findOne(id, admin);
  }

  async findOne(id: string, user: AuthUser) {
    const order = await this.orders.findOne({
      where: { id },
      relations: { items: true },
    });
    if (!order || (!isAdmin(user) && order.userId !== user.id)) {
      throw new NotFoundException('Order not found');
    }
    return isAdmin(user) ? order : forBuyer(order);
  }

  /**
   * PDF receipt of a paid (or refunded) order, for its buyer or an admin, in
   * the reader's language; dates in `timeZone` (IANA, default UTC).
   */
  async receipt(id: string, user: AuthUser, locale: Locale, timeZone = 'UTC') {
    const order = await this.findOne(id, user);
    if (
      order.status !== OrderStatus.PAID &&
      order.status !== OrderStatus.REFUNDED
    ) {
      throw new ConflictException(
        'A receipt is available once the order is paid',
      );
    }
    // Deleted accounts can be restored: the receipt keeps their name.
    const buyer = order.userId
      ? await this.users.findOne({
          where: { id: order.userId },
          select: { id: true, userName: true, email: true },
          withDeleted: true,
        })
      : null;
    // The receipt's own series, not the tail of an order id: a number the
    // buyer can read out, and one document per number.
    const reference = await this.receiptNumberFor(order);
    const issuer = this.config.get<string>('RECEIPT_ISSUER', '');
    const pdf = await renderReceiptPdf({
      locale,
      timeZone,
      // An Arabic name for the Arabic document, when the owner sets one; the
      // brand name otherwise.
      appName:
        locale === 'ar'
          ? (this.config.get<string>('APP_NAME_AR') ||
            this.config.get<string>('APP_NAME', 'Online Learning Platform'))
          : this.config.get<string>('APP_NAME', 'Online Learning Platform'),
      issuer: issuer
        .split('|')
        .map((line) => line.trim())
        .filter(Boolean),
      website: this.config.get<string>('FRONTEND_URL') ?? null,
      reference,
      orderNumber: await this.orderNumberFor(order),
      paidAt: order.paidAt ?? order.createdAt,
      refundedAt:
        order.status === OrderStatus.REFUNDED
          ? (order.refundedAt ?? order.updatedAt)
          : null,
      provider: order.provider,
      transactionId: order.providerTransactionId,
      buyer: buyer ? { name: buyer.userName, email: buyer.email } : null,
      currency: order.currency,
      subtotal: order.subtotal,
      discount: order.discount,
      total: order.total,
      couponCode: order.couponCode,
      items: [...order.items]
        .sort(
          (a, b) =>
            Number(a.kind === OrderItemKind.SUBSCRIPTION) -
              Number(b.kind === OrderItemKind.SUBSCRIPTION) ||
            a.courseTitle.localeCompare(b.courseTitle),
        )
        .map((item) => ({
          title: item.courseTitle,
          subscription: item.kind === OrderItemKind.SUBSCRIPTION,
          bundle: !!item.bundleId,
          price: item.price,
          discount: item.discount,
          finalPrice: item.finalPrice,
        })),
      generatedAt: new Date(),
    });
    return { pdf, filename: `receipt-${reference}.pdf` };
  }

  /** The buyer abandons a pending order (conditional: never overwrites a payment). */
  async cancel(id: string, user: AuthUser) {
    await this.findOne(id, user);
    const result = await this.orders.update(
      { id, status: OrderStatus.PENDING },
      { status: OrderStatus.CANCELLED },
    );
    if (!result.affected) {
      const current = await this.findOne(id, user);
      throw new ConflictException(
        `A ${current.status} order cannot be cancelled`,
      );
    }
    return this.findOne(id, user);
  }

  /**
   * Admin: refunds a paid order through its payment provider (or only records
   * it with `manual`, when the money was returned elsewhere) and removes access
   * to the purchased courses. Serialised per order (shared with the provider
   * webhook), so a double click can't refund twice.
   *
   * When the provider accepts the refund but hasn't settled it yet, the order
   * stays paid with the refund id recorded; the provider's confirmation (or a
   * later `manual` call) completes it.
   */
  async refund(id: string, admin: AuthUser, dto: RefundOrderDto = {}) {
    return this.withLock(refundLockKey(id), async () => {
      const order = await this.findOne(id, admin);
      if (order.status !== OrderStatus.PAID) {
        throw new ConflictException('Only paid orders can be refunded');
      }
      // A refund left pending at the provider keeps its original reason.
      const reason = dto.reason ?? order.refundReason ?? null;

      if (dto.manual || order.total === 0) {
        await this.markRefunded(id, { reason });
        return this.findOne(id, admin);
      }

      if (order.providerRefundId) {
        throw new ConflictException(
          'A refund is already in progress at the payment provider. Once it shows as refunded there, record it with "manual": true',
        );
      }
      const gateway = this.gateways.get(order.provider);
      if (!gateway || !order.providerTransactionId) {
        throw new ConflictException(
          'This order can\'t be refunded automatically. Refund it with the payment provider, then record it with "manual": true',
        );
      }

      const result = await gateway.refund(order);
      const providerRefundId = result.transactionId || null;
      if (result.pending) {
        await this.orders.update(
          { id, status: OrderStatus.PAID },
          { providerRefundId, refundReason: reason },
        );
        this.logger.warn(
          { orderId: id, providerRefundId },
          'Refund accepted but still pending at the provider',
        );
        return { ...(await this.findOne(id, admin)), refundPending: true };
      }

      await this.markRefunded(id, { reason, providerRefundId });
      this.logger.log(`Order ${id} refunded by admin ${admin.id}`);
      return this.findOne(id, admin);
    });
  }

  /**
   * A refund/void confirmed by the payment provider (webhook). Takes the same
   * lock as admin refunds, so the two never interleave.
   */
  applyProviderRefund(orderId: string, reason: string) {
    return this.withLock(refundLockKey(orderId), async () => {
      // Keep the admin's reason of a refund started from the API.
      const current = await this.orders.findOne({
        where: { id: orderId },
        select: { id: true, refundReason: true },
      });
      return this.markRefunded(orderId, {
        reason: current?.refundReason ?? reason,
      });
    });
  }

  /**
   * Moves a paid order to refunded and removes the access it paid for — except
   * courses the buyer also paid for in another order.
   *  - Race-safe: only the call that flips the status sends the event.
   *  - Retryable: access removal is recorded (`accessRevokedAt`), so a retry
   *    after a failure half-way finishes the job.
   * Returns whether this call refunded the order.
   */
  async markRefunded(
    orderId: string,
    details: { reason?: string | null; providerRefundId?: string | null },
  ) {
    const flip = await this.orders.update(
      { id: orderId, status: OrderStatus.PAID },
      {
        status: OrderStatus.REFUNDED,
        refundedAt: new Date(),
        attentionAt: null, // a refund settles whatever needed attention
        ...(details.reason !== undefined && {
          refundReason: details.reason?.slice(0, 500) ?? null,
        }),
        ...(details.providerRefundId && {
          providerRefundId: details.providerRefundId,
        }),
      },
    );
    const flipped = !!flip.affected;

    const order = await this.orders.findOneOrFail({
      where: { id: orderId },
      relations: { items: true },
    });
    if (order.status !== OrderStatus.REFUNDED) return false;

    if (!order.accessRevokedAt) {
      // A gift's courses belong to whoever redeemed it; its code stops working.
      const holder = order.isGift
        ? await this.revokeGift(order.id)
        : order.userId;
      if (holder) {
        const keep = await this.coursesPaidElsewhere(holder, order.id, order);
        for (const course of await this.coursesOf(order)) {
          const item = order.items.find((i) => i.courseId === course.id);
          // Not given by this order (a gift's course the redeemer had), or
          // also paid for elsewhere: theirs to keep.
          if (item?.accessGranted === false || keep.has(course.id)) continue;
          if (item?.restoreSubscription) {
            await this.enrollments.backToSubscription(holder, course.id);
          } else {
            await this.enrollments.revokeAccess(holder, course);
          }
        }
      }
      await this.orders.update(order.id, { accessRevokedAt: new Date() });
    }

    if (flipped) {
      await this.events.emitAsync(Events.ORDER_REFUNDED, this.toEvent(order));
    }
    return flipped;
  }

  /**
   * Maintenance: pending orders nobody paid are closed after a day (the
   * payment link expires long before). A late payment still completes them.
   */
  async expireStalePending(olderThanHours = 24) {
    const result = await this.orders
      .createQueryBuilder()
      .update(Order)
      .set({
        status: OrderStatus.CANCELLED,
        failureReason: 'Expired: not paid in time',
      })
      .where('status = :pending', { pending: OrderStatus.PENDING })
      .andWhere(`"createdAt" < now() - make_interval(hours => :hours)`, {
        hours: olderThanHours,
      })
      .execute();
    if (result.affected) {
      this.logger.log(`Expired ${result.affected} unpaid order(s)`);
    }
    return result.affected ?? 0;
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /** Enrolls the buyer; returns how many of the courses are (soft) deleted. */
  private async grantCourses(order: Order) {
    if (!order.userId) return 0;
    await this.rememberSubscriptionAccess(order, order.userId);
    let deleted = 0;
    for (const course of await this.coursesOf(order)) {
      await this.enrollments.ensureAccess(order.userId, course);
      if (course.deletedAt) deleted++;
    }
    return deleted;
  }

  /**
   * Courses of `order` the holder had through their subscription before: a
   * refund gives them back to the subscription instead of removing them.
   */
  async rememberSubscriptionAccess(order: Order, holderId: string) {
    const ids = order.items.flatMap((i) => (i.courseId ? [i.courseId] : []));
    if (!ids.length) return;
    const subscribed = await this.db.query<{ courseId: string }[]>(
      `SELECT "courseId" FROM enrollments
        WHERE "studentId" = $1 AND "courseId" = ANY($2::uuid[]) AND "viaSubscription"`,
      [holderId, ids],
    );
    if (!subscribed.length) return;
    await this.db
      .getRepository(OrderItem)
      .update(
        { orderId: order.id, courseId: In(subscribed.map((r) => r.courseId)) },
        { restoreSubscription: true },
      );
  }

  /**
   * Courses of `order` the user also has through another, still paid, order:
   * one they bought for themselves, or a gift they redeemed.
   */
  private async coursesPaidElsewhere(
    userId: string,
    orderId: string,
    order: Order,
  ) {
    const ids = order.items.map((i) => i.courseId).filter(Boolean) as string[];
    if (!ids.length) return new Set<string>();
    const rows = await this.orders
      .createQueryBuilder('o')
      .innerJoin('o.items', 'item')
      .select('DISTINCT item.courseId', 'courseId')
      .where(
        new Brackets((w) => {
          w.where('o.userId = :userId AND o.isGift = false').orWhere(
            `EXISTS (SELECT 1 FROM gifts g WHERE g."orderId" = o.id
                       AND g."redeemedById" = :userId AND g.status = :redeemed)`,
          );
        }),
        { userId, redeemed: GiftStatus.REDEEMED },
      )
      .andWhere('o.id <> :orderId', { orderId })
      .andWhere('o.status = :paid', { paid: OrderStatus.PAID })
      .andWhere('item.courseId IN (:...ids)', { ids })
      .getRawMany<{ courseId: string }>();
    return new Set(rows.map((r) => r.courseId));
  }

  /**
   * A refunded gift can't be redeemed any more; returns who had redeemed it
   * (runs under the order's refund lock, which redeeming takes too).
   */
  private async revokeGift(orderId: string) {
    const gift = await this.gifts.findOne({
      where: { orderId },
      select: { id: true, status: true, redeemedById: true },
    });
    if (!gift) return null;
    await this.gifts.update(
      { id: gift.id, status: Not(GiftStatus.REVOKED) },
      { status: GiftStatus.REVOKED, revokedAt: new Date() },
    );
    // Set only by a redemption: a retry after a failure finds it again.
    return gift.redeemedById;
  }

  private coursesOf(order: Order) {
    const ids = order.items.map((i) => i.courseId).filter(Boolean) as string[];
    if (!ids.length) return Promise.resolve([]);
    // Deleted courses included: access must follow the money even while a
    // course is deleted (it can be recovered).
    return this.courses.find({
      where: { id: In(ids) },
      select: { id: true, title: true, teacherId: true, deletedAt: true },
      withDeleted: true,
    });
  }

  /** Atomically takes one use of a coupon; false when the limit is reached. */
  private async reserveCoupon(couponId: string) {
    const result = await this.coupons
      .createQueryBuilder()
      .update(Coupon)
      .set({ redemptionsCount: () => '"redemptionsCount" + 1' })
      .where('id = :couponId', { couponId })
      .andWhere(
        '("maxRedemptions" IS NULL OR "redemptionsCount" < "maxRedemptions")',
      )
      .execute();
    return !!result.affected;
  }

  /**
   * A new checkout supersedes the user's open orders for the same courses,
   * plan or coupon (e.g. they went back and changed the cart).
   */
  private async cancelSupersededOrders(userId: string, quote: Quote) {
    const courseIds = quote.items
      .map((i) => i.courseId)
      .filter((id): id is string => !!id);
    const planIds = quote.items
      .map((i) => i.planId)
      .filter((id): id is string => !!id);
    const conditions = [
      courseIds.length && 'item.courseId IN (:...courseIds)',
      planIds.length && 'item.planId IN (:...planIds)',
      quote.coupon && 'o.couponId = :couponId',
    ].filter(Boolean);
    if (!conditions.length) return;
    const ids = (
      await this.orders
        .createQueryBuilder('o')
        .select('o.id', 'id')
        .leftJoin('o.items', 'item')
        .where('o.userId = :userId', { userId })
        .andWhere('o.status = :pending', { pending: OrderStatus.PENDING })
        .andWhere(`(${conditions.join(' OR ')})`, {
          courseIds,
          planIds,
          couponId: quote.coupon?.id,
        })
        .getRawMany<{ id: string }>()
    ).map((r) => r.id);
    if (ids.length) {
      await this.orders.update(
        { id: In([...new Set(ids)]), status: OrderStatus.PENDING },
        { status: OrderStatus.CANCELLED },
      );
    }
  }

  /** Runs `fn` while holding a Postgres advisory lock on `key`. */
  private withLock<T>(key: string, fn: () => Promise<T>) {
    return withAdvisoryLock(this.db, key, fn);
  }

  private toEvent(order: Order): OrderEvent {
    return {
      orderId: order.id,
      reference: order.receiptNumber ?? order.id.slice(0, 8).toUpperCase(),
      orderNumber: order.orderNumber ?? order.id.slice(0, 8).toUpperCase(),
      userId: order.userId,
      gift: order.isGift,
      currency: order.currency,
      subtotal: order.subtotal,
      discount: order.discount,
      total: order.total,
      couponCode: order.couponCode,
      provider: order.provider,
      paidAt: order.paidAt,
      items: order.items.map((i) => ({
        itemId: i.id,
        kind: i.kind,
        bundleId: i.bundleId,
        planId: i.planId,
        courseId: i.courseId,
        courseTitle: i.courseTitle,
        teacherId: i.teacherId,
        price: i.price,
        finalPrice: i.finalPrice,
        affiliateId: i.affiliateId,
        affiliateCommission: i.affiliateCommission,
      })),
    };
  }
}
