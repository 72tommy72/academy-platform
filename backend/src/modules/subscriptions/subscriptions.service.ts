import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { Events, OrderEvent } from 'src/common/events';
import { JobsService } from '../../infra/jobs/jobs.service';
import { MailService } from '../../infra/mail/mail.service';
import { NotificationService } from '../notifications/notification.service';
import { NotificationSettingsService } from '../notifications/notification-settings.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { EarningsService } from '../payouts/earnings.service';
import { CreatePlanDto, UpdatePlanDto } from './dto/subscription.dto';
import { SubscriptionPeriod } from './entities/subscription-period.entity';
import {
  PlanInterval,
  SubscriptionPlan,
} from './entities/subscription-plan.entity';

const REMIND_BEFORE_DAYS = 3;

/**
 * Prepaid subscriptions: every paid plan order adds a period (a month or a
 * year) starting when the previous one ends. Subscribers enroll in the
 * courses their instructors included; access pauses when no period covers
 * "now" and comes back on renewal. Renewal is manual: a reminder goes out
 * a few days before the end.
 */
@Injectable()
export class SubscriptionsService implements OnModuleInit {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    @InjectRepository(SubscriptionPlan)
    private readonly plans: Repository<SubscriptionPlan>,
    @InjectRepository(SubscriptionPeriod)
    private readonly periods: Repository<SubscriptionPeriod>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly jobs: JobsService,
    private readonly notifications: NotificationService,
    private readonly mail: MailService,
    private readonly earnings: EarningsService,
    private readonly flags: FeatureFlagsService,
    private readonly settings: NotificationSettingsService,
  ) {}

  onModuleInit() {
    this.jobs.every('subscriptions.remind', 6 * 3600_000, async () => {
      await this.sendReminders();
    });
    this.jobs.every('subscriptions.distribute', 3600_000, async () => {
      await this.distributeFinished();
    });
  }

  // ---------------------------------------------------------------------------
  // Plans
  // ---------------------------------------------------------------------------

  listPlans(includeInactive = false) {
    return this.plans.find({
      where: includeInactive ? {} : { isActive: true },
      order: { price: 'ASC' },
    });
  }

  /**
   * Admin view: every plan with its subscribers (current paid period, not
   * refunded) and whether it was ever ordered (then price and interval are
   * frozen).
   */
  async adminPlans() {
    const plans = await this.listPlans(true);
    if (!plans.length) return [];
    const stats = await this.db.query<
      {
        id: string;
        active: number;
        total: number;
        sold: boolean;
      }[]
    >(
      `SELECT p.id,
              (SELECT COUNT(DISTINCT s."userId") FROM subscription_periods s
                WHERE s."planId" = p.id AND s."refundedAt" IS NULL
                  AND s."startsAt" <= now() AND s."endsAt" > now())::int AS active,
              (SELECT COUNT(DISTINCT s."userId") FROM subscription_periods s
                WHERE s."planId" = p.id AND s."refundedAt" IS NULL)::int AS total,
              (EXISTS (SELECT 1 FROM order_items oi WHERE oi."planId" = p.id)
                OR EXISTS (SELECT 1 FROM subscription_periods s
                            WHERE s."planId" = p.id)) AS sold
         FROM subscription_plans p
        WHERE p.id = ANY($1::uuid[])`,
      [plans.map((p) => p.id)],
    );
    const byId = new Map(stats.map((row) => [row.id, row]));
    return plans.map((plan) => ({
      ...plan,
      /** Subscribed right now */
      activeSubscribers: byId.get(plan.id)?.active ?? 0,
      /** Ever subscribed (refunded periods excluded) */
      totalSubscribers: byId.get(plan.id)?.total ?? 0,
      /** Ordered at least once: price, interval and currency can't change */
      sold: byId.get(plan.id)?.sold ?? false,
    }));
  }

  createPlan(dto: CreatePlanDto) {
    return this.plans.save(
      this.plans.create({
        ...dto,
        description: dto.description ?? null,
        currency: (dto.currency ?? 'EGP').toUpperCase(),
      }),
    );
  }

  async updatePlan(id: string, dto: UpdatePlanDto) {
    const plan = await this.plans.findOne({ where: { id } });
    if (!plan) throw new NotFoundException('Subscription plan not found');
    // Frozen once anyone ordered it (even unpaid): a pending order must get
    // what it was priced for.
    const [ordered] = await this.db.query<unknown[]>(
      'SELECT 1 FROM order_items WHERE "planId" = $1 LIMIT 1',
      [id],
    );
    const sold =
      !!ordered || (await this.periods.exists({ where: { planId: id } }));
    if (
      sold &&
      ((dto.price !== undefined && dto.price !== plan.price) ||
        (dto.interval !== undefined && dto.interval !== plan.interval) ||
        (dto.currency !== undefined &&
          dto.currency.toUpperCase() !== plan.currency))
    ) {
      throw new BadRequestException(
        'This plan was already sold: create a new plan to change its price or interval',
      );
    }
    await this.plans.update(id, {
      ...dto,
      ...(dto.currency && { currency: dto.currency.toUpperCase() }),
    });
    return this.plans.findOneByOrFail({ id });
  }

  // ---------------------------------------------------------------------------
  // Status
  // ---------------------------------------------------------------------------

  /** Whether the user is a subscriber, until when, and their periods. */
  async status(userId: string) {
    const history = await this.periods.find({
      where: { userId },
      order: { startsAt: 'DESC' },
      take: 50,
    });
    const now = Date.now();
    const valid = history.filter((p) => !p.refundedAt);
    const current =
      valid.find(
        (p) => p.startsAt.getTime() <= now && p.endsAt.getTime() > now,
      ) ?? null;
    // Paid time runs until the end of the chain of back-to-back periods.
    let activeUntil = current?.endsAt ?? null;
    if (activeUntil) {
      for (const p of [...valid].sort(
        (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
      )) {
        if (
          p.startsAt.getTime() <= activeUntil.getTime() &&
          p.endsAt > activeUntil
        ) {
          activeUntil = p.endsAt;
        }
      }
    }
    return {
      active: !!current,
      activeUntil,
      currentPlan: current
        ? { id: current.planId, name: current.planName }
        : null,
      periods: history.map((p) => ({
        id: p.id,
        planId: p.planId,
        planName: p.planName,
        startsAt: p.startsAt,
        endsAt: p.endsAt,
        amount: p.amount,
        currency: p.currency,
        orderId: p.orderId,
        refunded: !!p.refundedAt,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Orders
  // ---------------------------------------------------------------------------

  @OnEvent(Events.ORDER_PAID)
  async orderPaid(e: OrderEvent) {
    const items = e.items.filter((i) => i.kind === 'subscription');
    if (!items.length || !e.userId) return;
    try {
      for (const item of items) await this.addPeriod(e, item);
    } catch (error) {
      this.logger.error(
        { orderId: e.orderId },
        `Could not record the subscription: ${(error as Error).message}`,
      );
    }
  }

  @OnEvent(Events.ORDER_REFUNDED)
  async orderRefunded(e: OrderEvent) {
    if (!e.items.some((i) => i.kind === 'subscription')) return;
    try {
      await this.periods.update(
        { orderId: e.orderId, refundedAt: IsNull() },
        { refundedAt: new Date() },
      );
      // Shares already paid to instructors are taken back.
      await this.earnings.sync(e.orderId);
    } catch (error) {
      this.logger.error(
        { orderId: e.orderId },
        `Could not refund the subscription: ${(error as Error).message}`,
      );
    }
  }

  /** One period per paid item, after the user's last paid period (idempotent). */
  private async addPeriod(
    e: Pick<OrderEvent, 'orderId' | 'userId' | 'currency'>,
    item: Pick<
      OrderEvent['items'][number],
      'itemId' | 'planId' | 'courseTitle' | 'finalPrice'
    >,
  ) {
    await this.db.transaction(async (em) => {
      // Serialise per user so stacked purchases don't overlap.
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `subscription:${e.userId}`,
      ]);
      if (
        await em.exists(SubscriptionPeriod, {
          where: { orderItemId: item.itemId },
        })
      ) {
        return;
      }
      const plan = item.planId
        ? await em.findOne(SubscriptionPlan, { where: { id: item.planId } })
        : null;
      const [last] = await em.query<{ endsAt: Date | null }[]>(
        `SELECT MAX("endsAt") AS "endsAt" FROM subscription_periods
          WHERE "userId" = $1 AND "refundedAt" IS NULL`,
        [e.userId],
      );
      const now = new Date();
      const startsAt =
        last?.endsAt && new Date(last.endsAt) > now
          ? new Date(last.endsAt)
          : now;
      await em.insert(SubscriptionPeriod, {
        userId: e.userId!,
        planId: item.planId,
        planName: item.courseTitle,
        orderId: e.orderId,
        orderItemId: item.itemId,
        startsAt,
        endsAt: addInterval(startsAt, plan?.interval ?? PlanInterval.MONTH),
        amount: item.finalPrice,
        currency: e.currency,
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Jobs
  // ---------------------------------------------------------------------------

  /** "Your subscription ends in N days" for periods nothing follows. */
  async sendReminders() {
    // No "renew" reminders while nobody can renew (the flag is off).
    const flag = await this.flags.state('subscriptions');
    if (!flag.enabled && !flag.userIds.length) return 0;
    const soon = await this.db.query<
      {
        id: string;
        userId: string;
        endsAt: Date;
        email: string;
        userName: string;
      }[]
    >(
      `SELECT p.id, p."userId", p."endsAt", u.email, u."userName"
         FROM subscription_periods p
         JOIN users u ON u.id = p."userId" AND u."deletedAt" IS NULL
        WHERE p."refundedAt" IS NULL AND p."reminderSentAt" IS NULL
          AND p."endsAt" > now() AND p."endsAt" <= now() + make_interval(days => $1)
          AND NOT EXISTS (
            SELECT 1 FROM subscription_periods n
             WHERE n."userId" = p."userId" AND n."refundedAt" IS NULL
               AND n."endsAt" > p."endsAt")`,
      [REMIND_BEFORE_DAYS],
    );
    for (const p of soon) {
      const claimed = await this.periods.update(
        { id: p.id, reminderSentAt: IsNull() },
        { reminderSentAt: new Date() },
      );
      if (!claimed.affected) continue;
      const date = new Date(p.endsAt).toISOString().slice(0, 10);
      await this.notifications.notify(
        p.userId,
        'Your subscription ends soon',
        `Your subscription ends on ${date}. Renew it to keep your subscription courses.`,
        { type: 'subscription' },
      );
      if (await this.settings.wantsEmail(p.userId, 'purchases')) {
        await this.mail.sendSubscriptionEnding(
          p.email,
          p.userName,
          new Date(p.endsAt),
        );
      }
    }
    return soon.length;
  }

  /**
   * Instructors' shares of periods that are over (see EarningsService). Each
   * period is claimed and shared in one transaction: all its rows or none.
   */
  async distributeFinished() {
    await this.reconcile();
    const finished = await this.db.query<SubscriptionPeriod[]>(
      `SELECT p.* FROM subscription_periods p
         LEFT JOIN orders o ON o.id = p."orderId"
        WHERE p."endsAt" < now() AND p."distributedAt" IS NULL
          AND p."refundedAt" IS NULL
          AND (p."orderId" IS NULL OR o.status = 'paid')
        ORDER BY p."endsAt"
        LIMIT 500`,
    );
    let rows = 0;
    for (const period of finished) {
      try {
        rows += await this.db.transaction(async (em) => {
          const claimed = await em
            .createQueryBuilder()
            .update(SubscriptionPeriod)
            .set({ distributedAt: () => 'now()' })
            .where(
              'id = :id AND "distributedAt" IS NULL AND "refundedAt" IS NULL',
              { id: period.id },
            )
            .execute();
          if (!claimed.affected) return 0;
          return this.earnings.distributeSubscription(
            {
              ...period,
              amount: Number(period.amount),
              startsAt: new Date(period.startsAt),
              endsAt: new Date(period.endsAt),
            },
            em,
          );
        });
      } catch (error) {
        this.logger.error(
          { periodId: period.id },
          `Could not share the subscription: ${(error as Error).message}`,
        );
      }
    }
    if (rows)
      this.logger.log(`Subscription shares: ${rows} earning row(s) added`);
    return rows;
  }

  /**
   * Catches up with orders whose event was missed (a crash, a database
   * blip): paid plan orders get their period, refunded ones lose it (and
   * the ledger takes the shares back).
   */
  async reconcile() {
    const missing = await this.db.query<
      {
        orderId: string;
        userId: string;
        currency: string;
        itemId: string;
        planId: string | null;
        planName: string;
        finalPrice: string;
      }[]
    >(
      `SELECT o.id AS "orderId", o."userId", o.currency, oi.id AS "itemId",
              oi."planId", oi."courseTitle" AS "planName", oi."finalPrice"
         FROM order_items oi
         JOIN orders o ON o.id = oi."orderId"
        WHERE oi.kind = 'subscription' AND o.status = 'paid' AND o."userId" IS NOT NULL
          AND o."paidAt" < now() - interval '5 minutes'
          AND NOT EXISTS (SELECT 1 FROM subscription_periods p WHERE p."orderItemId" = oi.id)
        LIMIT 500`,
    );
    for (const m of missing) {
      try {
        await this.addPeriod(
          { orderId: m.orderId, userId: m.userId, currency: m.currency },
          {
            itemId: m.itemId,
            planId: m.planId,
            courseTitle: m.planName,
            finalPrice: Number(m.finalPrice),
          },
        );
        this.logger.warn(
          `Subscription period added late for order ${m.orderId}`,
        );
      } catch (error) {
        this.logger.error(
          { orderId: m.orderId },
          `Could not add the subscription period: ${(error as Error).message}`,
        );
      }
    }
    const refunded = await this.periods
      .createQueryBuilder()
      .update(SubscriptionPeriod)
      .set({ refundedAt: () => 'now()' })
      .where('"refundedAt" IS NULL')
      .andWhere(
        `"orderId" IN (SELECT id FROM orders WHERE status = 'refunded')`,
      )
      .execute();
    if (refunded.affected) {
      this.logger.warn(
        `${refunded.affected} subscription period(s) marked refunded late`,
      );
      await this.earnings.sync();
    }
    return missing.length + (refunded.affected ?? 0);
  }
}

/** One month or year later; Jan 31 + 1 month = Feb 28/29 (never March). */
export function addInterval(from: Date, interval: PlanInterval) {
  const to = new Date(from);
  const day = to.getUTCDate();
  if (interval === PlanInterval.YEAR)
    to.setUTCFullYear(to.getUTCFullYear() + 1);
  else to.setUTCMonth(to.getUTCMonth() + 1);
  if (to.getUTCDate() < day) to.setUTCDate(0); // overflowed: last day of the month
  return to;
}
