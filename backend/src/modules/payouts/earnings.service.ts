import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Events, OrderEvent } from 'src/common/events';
import { allocate } from 'src/common/money';
import {
  paginate,
  PaginationQueryDto,
  toSkipTake,
} from 'src/common/pagination';
import { OrderStatus } from '../commerce/commerce.enums';
import { JobsService } from '../../infra/jobs/jobs.service';
import { Earning } from './entities/earning.entity';
import { PayoutStatus } from './payouts.enums';

type Row = Record<string, string | number | null>;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export type EarningState =
  | 'pending'
  | 'available'
  | 'in_payout'
  | 'paid_out'
  | 'on_hold';

/**
 * SQL predicate for ledger rows that can go into a payout right now. Needs
 * `earnings e LEFT JOIN orders o ON o.id = e."orderId"` in the query.
 * A sale whose order has a refund in progress at the provider (or waiting for
 * an admin to confirm one) stays on hold, even after the refund window.
 */
export const PAYABLE_EARNINGS = `e."payoutId" IS NULL
  AND e."availableAt" <= now()
  AND NOT (o.status = 'paid' AND o."providerRefundId" IS NOT NULL)`;

/**
 * The earnings ledger (instructors and affiliates).
 *  - A paid order adds one `sale` row per course: the instructor's share after
 *    PLATFORM_FEE_PERCENT, payable once the refund window
 *    (EARNINGS_HOLD_DAYS) is over. A referred sale also adds the affiliate's
 *    `affiliate` row; the split applies to the price minus that commission.
 *  - A refund adds the matching negative `refund` / `affiliate_refund` rows.
 * Everything is idempotent (unique per order item and type) and reconciled
 * hourly from the orders table, so a missed event never loses money.
 */
@Injectable()
export class EarningsService implements OnModuleInit {
  private readonly logger = new Logger(EarningsService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(Earning) private readonly earnings: Repository<Earning>,
    private readonly config: ConfigService,
    private readonly jobs: JobsService,
  ) {}

  get feePercent() {
    return this.config.get<number>('PLATFORM_FEE_PERCENT', 0);
  }

  get holdDays() {
    return this.config.get<number>('EARNINGS_HOLD_DAYS', 14);
  }

  /** Orders paid before this date are not in the ledger (settled elsewhere) */
  get since(): Date | null {
    const value = this.config.get<string>('EARNINGS_LEDGER_SINCE', '');
    return value ? new Date(value) : null;
  }

  onModuleInit() {
    this.jobs.every('earnings.reconcile', 3600_000, async () => {
      await this.sync();
    });
  }

  // ---------------------------------------------------------------------------
  // Ledger
  // ---------------------------------------------------------------------------

  @OnEvent(Events.ORDER_PAID)
  async orderPaid(e: OrderEvent) {
    await this.safeSync(e.orderId);
  }

  @OnEvent(Events.ORDER_REFUNDED)
  async orderRefunded(e: OrderEvent) {
    await this.safeSync(e.orderId);
  }

  /**
   * Brings the ledger in line with the orders (one order, or all of them).
   * Returns how many rows were added.
   */
  async sync(orderId: string | null = null) {
    const sales = await this.db.query<Row[]>(
      `INSERT INTO earnings ("instructorId", "type", "orderId", "orderItemId", "courseId",
                             "courseTitle", "currency", "gross", "platformFee", "net",
                             "feePercent", "availableAt")
       SELECT oi."teacherId", 'sale', o.id, oi.id, oi."courseId", oi."courseTitle", o.currency,
              s.amount,
              ROUND(s.amount * $2 / 100, 2),
              s.amount - ROUND(s.amount * $2 / 100, 2),
              $2,
              COALESCE(o."paidAt", now()) + make_interval(days => $3)
         FROM order_items oi
         JOIN orders o ON o.id = oi."orderId"
         -- The affiliate's commission comes off the top: the instructor and
         -- the platform share what is left.
         CROSS JOIN LATERAL (SELECT oi."finalPrice" - oi."affiliateCommission" AS amount) s
        WHERE ($1::uuid IS NULL OR o.id = $1)
          AND o.status IN ('paid', 'refunded')
          AND ($4::timestamptz IS NULL OR o."paidAt" >= $4)
          AND oi."teacherId" IS NOT NULL
          AND s.amount > 0
          AND NOT EXISTS (SELECT 1 FROM earnings e WHERE e."orderItemId" = oi.id AND e.type = 'sale')
       ON CONFLICT ("orderItemId", "type") DO NOTHING
       RETURNING id`,
      [orderId, this.feePercent, this.holdDays, this.since],
    );

    // Affiliates' commissions: all theirs (no platform fee), same hold.
    const commissions = await this.db.query<Row[]>(
      `INSERT INTO earnings ("instructorId", "type", "orderId", "orderItemId", "courseId",
                             "courseTitle", "currency", "gross", "platformFee", "net",
                             "feePercent", "availableAt")
       SELECT oi."affiliateId", 'affiliate', o.id, oi.id, oi."courseId", oi."courseTitle", o.currency,
              oi."affiliateCommission", 0, oi."affiliateCommission", 0,
              COALESCE(o."paidAt", now()) + make_interval(days => $2)
         FROM order_items oi
         JOIN orders o ON o.id = oi."orderId"
        WHERE ($1::uuid IS NULL OR o.id = $1)
          AND o.status IN ('paid', 'refunded')
          AND ($3::timestamptz IS NULL OR o."paidAt" >= $3)
          AND oi."affiliateId" IS NOT NULL
          AND oi."affiliateCommission" > 0
          AND NOT EXISTS (SELECT 1 FROM earnings e WHERE e."orderItemId" = oi.id AND e.type = 'affiliate')
       ON CONFLICT ("orderItemId", "type") DO NOTHING
       RETURNING id`,
      [orderId, this.holdDays, this.since],
    );

    // A refund cancels the sale: while the sale is still on hold both rows
    // stay pending together; otherwise the refund is deducted right away.
    const refunds = await this.db.query<Row[]>(
      `INSERT INTO earnings ("instructorId", "type", "orderId", "orderItemId", "courseId",
                             "courseTitle", "currency", "gross", "platformFee", "net",
                             "feePercent", "availableAt")
       SELECT s."instructorId", 'refund', s."orderId", s."orderItemId", s."courseId",
              s."courseTitle", s.currency, -s.gross, -s."platformFee", -s.net,
              s."feePercent", GREATEST(s."availableAt", now())
         FROM earnings s
         JOIN orders o ON o.id = s."orderId"
        WHERE ($1::uuid IS NULL OR o.id = $1)
          AND s.type = 'sale'
          AND o.status = 'refunded'
          AND NOT EXISTS (SELECT 1 FROM earnings r WHERE r."orderItemId" = s."orderItemId" AND r.type = 'refund')
       ON CONFLICT ("orderItemId", "type") DO NOTHING
       RETURNING id`,
      [orderId],
    );

    // ...and takes the affiliate's commission back.
    const commissionRefunds = await this.db.query<Row[]>(
      `INSERT INTO earnings ("instructorId", "type", "orderId", "orderItemId", "courseId",
                             "courseTitle", "currency", "gross", "platformFee", "net",
                             "feePercent", "availableAt")
       SELECT s."instructorId", 'affiliate_refund', s."orderId", s."orderItemId", s."courseId",
              s."courseTitle", s.currency, -s.gross, -s."platformFee", -s.net,
              s."feePercent", GREATEST(s."availableAt", now())
         FROM earnings s
         JOIN orders o ON o.id = s."orderId"
        WHERE ($1::uuid IS NULL OR o.id = $1)
          AND s.type = 'affiliate'
          AND o.status = 'refunded'
          AND NOT EXISTS (SELECT 1 FROM earnings r WHERE r."orderItemId" = s."orderItemId" AND r.type = 'affiliate_refund')
       ON CONFLICT ("orderItemId", "type") DO NOTHING
       RETURNING id`,
      [orderId],
    );

    // A refunded subscription period takes back the shares it paid out.
    const subscriptionRefunds = await this.db.query<Row[]>(
      `INSERT INTO earnings ("instructorId", "type", "orderId", "orderItemId", "courseId",
                             "courseTitle", "currency", "gross", "platformFee", "net",
                             "feePercent", "availableAt", "subscriptionPeriodId")
       SELECT s."instructorId", 'subscription_refund', s."orderId", NULL, s."courseId",
              s."courseTitle", s.currency, -s.gross, -s."platformFee", -s.net,
              s."feePercent", GREATEST(s."availableAt", now()), s."subscriptionPeriodId"
         FROM earnings s
         JOIN subscription_periods p ON p.id = s."subscriptionPeriodId"
        WHERE ($1::uuid IS NULL OR s."orderId" = $1)
          AND s.type = 'subscription'
          AND p."refundedAt" IS NOT NULL
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [orderId],
    );

    const added =
      sales.length +
      commissions.length +
      refunds.length +
      commissionRefunds.length +
      subscriptionRefunds.length;
    if (added && !orderId) {
      this.logger.log(`Reconciled the earnings ledger: ${added} row(s) added`);
    }
    return added;
  }

  /**
   * Shares a finished subscription period between the instructors whose
   * included courses the subscriber worked on during it:
   * SUBSCRIPTION_INSTRUCTOR_SHARE_PERCENT of what was paid, split by the
   * number of lessons worked on per course (recorded as it happened in
   * subscription_usage, so the result never depends on when this runs).
   * Nothing when there was no activity, or when the period was paid before
   * EARNINGS_LEDGER_SINCE. Idempotent (one row per period and course); run it
   * in the transaction that marks the period distributed (`db`).
   */
  async distributeSubscription(
    period: {
      id: string;
      userId: string;
      orderId: string | null;
      amount: number;
      currency: string;
      startsAt: Date;
      endsAt: Date;
    },
    db: Pick<DataSource, 'query'> = this.db,
  ) {
    const share = this.config.get<number>(
      'SUBSCRIPTION_INSTRUCTOR_SHARE_PERCENT',
      50,
    );
    if (share <= 0 || period.amount <= 0) return 0;
    if (this.since && period.orderId) {
      const [order] = await db.query<{ paidAt: Date | null }[]>(
        `SELECT "paidAt" FROM orders WHERE id = $1`,
        [period.orderId],
      );
      if (order?.paidAt && new Date(order.paidAt) < this.since) return 0;
    }
    type Usage = {
      courseId: string;
      courseTitle: string;
      teacherId: string;
      weight: string;
    };
    let usage = await db.query<Usage[]>(
      `SELECT u."courseId", c.title AS "courseTitle", c."teacherId",
              COUNT(*) AS weight
         FROM subscription_usage u
         JOIN courses c ON c.id = u."courseId"
        WHERE u."periodId" = $1 AND c."teacherId" IS NOT NULL
        GROUP BY u."courseId", c.title, c."teacherId"
        ORDER BY u."courseId"`,
      [period.id],
    );
    if (!usage.length) {
      // Periods from before usage was recorded: progress touched during it.
      usage = await db.query<Usage[]>(
        `SELECT lp."courseId", c.title AS "courseTitle", c."teacherId",
                COUNT(DISTINCT lp."lessonId") AS weight
           FROM lesson_progress lp
           JOIN enrollments en ON en."studentId" = lp."studentId"
                              AND en."courseId" = lp."courseId"
                              AND en."viaSubscription" = true
           JOIN courses c ON c.id = lp."courseId"
          WHERE lp."studentId" = $1
            AND c."teacherId" IS NOT NULL
            AND $4::boolean
            AND ((lp."updatedAt" >= $2 AND lp."updatedAt" < $3)
              OR (lp."completedAt" >= $2 AND lp."completedAt" < $3))
          GROUP BY lp."courseId", c.title, c."teacherId"
          ORDER BY lp."courseId"`,
        [
          period.userId,
          period.startsAt,
          period.endsAt,
          !(await this.usageTracked(db, period.startsAt)),
        ],
      );
    }
    if (!usage.length) return 0;

    const weights = usage.map((u) => Number(u.weight));
    const amount = Math.round(period.amount * 100);
    const gross = allocate(amount, weights);
    const net = allocate(Math.round((amount * share) / 100), weights);
    let added = 0;
    for (const [i, u] of usage.entries()) {
      const rows = await db.query<Row[]>(
        `INSERT INTO earnings ("instructorId", "type", "orderId", "orderItemId", "courseId",
                               "courseTitle", "currency", "gross", "platformFee", "net",
                               "feePercent", "availableAt", "subscriptionPeriodId")
         VALUES ($1, 'subscription', $2, NULL, $3, $4, $5, $6, $7, $8, $9,
                 GREATEST(now(), COALESCE((SELECT "paidAt" FROM orders WHERE id = $2), now())
                   + make_interval(days => $10)), $11)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          u.teacherId,
          period.orderId,
          u.courseId,
          u.courseTitle.slice(0, 200),
          period.currency,
          gross[i] / 100,
          (gross[i] - net[i]) / 100,
          net[i] / 100,
          100 - share,
          this.holdDays,
          period.id,
        ],
      );
      added += rows.length;
    }
    return added;
  }

  /** Usage was being recorded when a period started (see subscription_usage). */
  private async usageTracked(db: Pick<DataSource, 'query'>, startsAt: Date) {
    const [row] = await db.query<{ since: Date | null }[]>(
      `SELECT MIN("createdAt") AS since FROM subscription_usage`,
    );
    return !!row?.since && new Date(row.since) <= startsAt;
  }

  /** Listeners must never throw; the hourly reconcile catches up. */
  private async safeSync(orderId: string) {
    try {
      await this.sync(orderId);
    } catch (error) {
      this.logger.error(
        { orderId },
        `Could not update the earnings ledger: ${(error as Error).message}`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------

  /** Balances of an instructor, per currency. */
  async balances(instructorId: string) {
    const rows = await this.db.query<Row[]>(
      `SELECT e.currency,
              SUM(e.net) FILTER (WHERE e."payoutId" IS NULL AND NOT (${PAYABLE_EARNINGS})) AS pending,
              SUM(e.net) FILTER (WHERE ${PAYABLE_EARNINGS}) AS available,
              SUM(e.net) FILTER (WHERE p.status IN ('requested', $2)) AS "inPayout",
              SUM(e.net) FILTER (WHERE p.status = $3) AS "paidOut",
              SUM(e.gross) FILTER (WHERE e.type = 'sale') AS "grossSales",
              -SUM(e.gross) FILTER (WHERE e.type = 'refund') AS refunded,
              SUM(e.net) FILTER (WHERE e.type IN ('affiliate', 'affiliate_refund')) AS "affiliateCommissions",
              SUM(e.net) FILTER (WHERE e.type IN ('subscription', 'subscription_refund')) AS "subscriptionShares",
              SUM(oi."affiliateCommission") FILTER (WHERE e.type = 'sale')
                - COALESCE(SUM(oi."affiliateCommission") FILTER (WHERE e.type = 'refund'), 0)
                AS "affiliateCommissionsOnSales",
              SUM(e."platformFee") AS "platformFees",
              SUM(e.net) AS "netEarnings",
              MIN(e."availableAt") FILTER (WHERE e."payoutId" IS NULL AND e."availableAt" > now()) AS "nextAvailableAt"
         FROM earnings e
         LEFT JOIN payouts p ON p.id = e."payoutId"
         LEFT JOIN orders o ON o.id = e."orderId"
         LEFT JOIN order_items oi ON oi.id = e."orderItemId"
        WHERE e."instructorId" = $1
        GROUP BY e.currency
        ORDER BY e.currency`,
      [instructorId, PayoutStatus.PROCESSING, PayoutStatus.PAID],
    );
    return rows.map((r) => ({
      currency: r.currency as string,
      pending: num(r.pending),
      available: num(r.available),
      inPayout: num(r.inPayout),
      paidOut: num(r.paidOut),
      grossSales: num(r.grossSales),
      refunded: num(r.refunded),
      /** Net referral commissions (included in the balances above) */
      affiliateCommissions: num(r.affiliateCommissions),
      /** Net shares of subscription revenue (included in the balances above) */
      subscriptionShares: num(r.subscriptionShares),
      /** Paid to affiliates out of my course sales (already left out of grossSales) */
      affiliateCommissionsOnSales: num(r.affiliateCommissionsOnSales),
      platformFees: num(r.platformFees),
      netEarnings: num(r.netEarnings),
      nextAvailableAt: r.nextAvailableAt
        ? new Date(r.nextAvailableAt as string)
        : null,
    }));
  }

  /** Ledger rows of an instructor, newest first, with their state. */
  async entries(instructorId: string, query: PaginationQueryDto) {
    const [rows, total] = await this.earnings.findAndCount({
      where: { instructorId },
      relations: { payout: true, order: true },
      select: {
        order: { id: true, status: true, providerRefundId: true },
      },
      order: { createdAt: 'DESC' },
      ...toSkipTake(query),
    });
    const now = Date.now();
    const data = rows.map(({ payout, order, instructorId: _i, ...entry }) => {
      const refundInProgress =
        order?.status === OrderStatus.PAID && !!order.providerRefundId;
      const state: EarningState = payout
        ? payout.status === PayoutStatus.PAID
          ? 'paid_out'
          : 'in_payout'
        : entry.availableAt.getTime() > now
          ? 'pending'
          : refundInProgress
            ? 'on_hold'
            : 'available';
      return { ...entry, state };
    });
    return paginate(data, total, query);
  }
}
