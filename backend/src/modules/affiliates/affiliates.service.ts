import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { createHash, randomInt } from 'crypto';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { Events, OrderEvent } from 'src/common/events';
import { escapeLike, paginate, toSkipTake } from 'src/common/pagination';
import { PaginationQueryDto } from 'src/common/pagination';
import { JobsService } from '../../infra/jobs/jobs.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { NotificationService } from '../notifications/notification.service';
import {
  JoinAffiliateDto,
  ListAffiliatesQuery,
  TrackClickDto,
  UpdateAffiliateDto,
} from './dto/affiliate.dto';
import { AffiliateClick } from './entities/affiliate-click.entity';
import { Affiliate } from './entities/affiliate.entity';

type Row = Record<string, string | number | null>;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const round2 = (n: number) => Math.round(n * 100) / 100;
/** No 0/O, 1/I: codes are read aloud and typed by hand */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEDUPE_MINUTES = 30;

/** Who gets a commission on a checkout, and how much. */
export interface Referral {
  affiliateId: string;
  percent: number;
}

const isUniqueViolation = (error: unknown) =>
  error instanceof QueryFailedError &&
  (error as QueryFailedError & { driverError?: { code?: string } }).driverError
    ?.code === '23505';

/**
 * Affiliate program: any user gets a referral code; purchases made with it
 * pay them a commission (AFFILIATE_COMMISSION_PERCENT, or their own rate) on
 * each course, taken from the sale before the instructor / platform split.
 * Commissions go through the earnings ledger (held for the refund window,
 * reversed on refund) and are withdrawn with the normal payouts.
 *
 * Fraud rules: no commission on your own purchases, nor on courses you
 * teach; suspended or deleted affiliates earn nothing; subscriptions and
 * free items earn nothing.
 */
@Injectable()
export class AffiliatesService implements OnModuleInit {
  private readonly logger = new Logger(AffiliatesService.name);

  constructor(
    @InjectRepository(Affiliate)
    private readonly affiliates: Repository<Affiliate>,
    @InjectRepository(AffiliateClick)
    private readonly clicks: Repository<AffiliateClick>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly config: ConfigService,
    private readonly flags: FeatureFlagsService,
    private readonly notifications: NotificationService,
    private readonly jobs: JobsService,
  ) {}

  get defaultPercent() {
    return this.config.get<number>('AFFILIATE_COMMISSION_PERCENT', 10);
  }

  get attributionDays() {
    return this.config.get<number>('AFFILIATE_ATTRIBUTION_DAYS', 30);
  }

  onModuleInit() {
    this.jobs.every('affiliates.purge-clicks', 24 * 3600_000, async () => {
      await this.purgeClicks();
    });
  }

  // ---------------------------------------------------------------------------
  // Affiliates
  // ---------------------------------------------------------------------------

  /**
   * The program's terms, shown before joining: commission on course sales
   * (not subscriptions, never on one's own courses), how long a click
   * counts, how long commissions are held and the payout minimum.
   */
  program() {
    return {
      commissionPercent: this.defaultPercent,
      attributionDays: this.attributionDays,
      holdDays: this.config.get<number>('EARNINGS_HOLD_DAYS', 14),
      payoutMinimum: this.config.get<number>('PAYOUT_MINIMUM', 100),
    };
  }

  /** Join the program (idempotent: returns the existing profile). */
  async join(user: AuthUser, dto: JoinAffiliateDto) {
    const existing = await this.affiliates.findOne({
      where: { userId: user.id },
    });
    if (existing) return this.me(user);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = dto.code ?? randomCode();
      try {
        await this.affiliates.insert({ userId: user.id, code });
        return this.me(user);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // Joined twice at once: the other call won.
        if (await this.affiliates.exists({ where: { userId: user.id } })) {
          return this.me(user);
        }
        if (dto.code) throw new ConflictException('This code is taken');
      }
    }
    throw new ConflictException('This code is taken');
  }

  /** My code, links, commission rate and results. */
  async me(user: AuthUser) {
    const affiliate = await this.affiliates.findOne({
      where: { userId: user.id },
    });
    if (!affiliate) {
      throw new NotFoundException(
        'You are not an affiliate yet: join the program first',
      );
    }
    const frontend = this.config.get<string>('FRONTEND_URL', '');
    return {
      code: affiliate.code,
      isActive: affiliate.isActive,
      commissionPercent: affiliate.commissionPercent ?? this.defaultPercent,
      attributionDays: this.attributionDays,
      link: `${frontend}/?ref=${affiliate.code}`,
      /** Any page works: add ?ref=CODE to a course or bundle link */
      courseLinkTemplate: `${frontend}/courses/{slug}?ref=${affiliate.code}`,
      joinedAt: affiliate.createdAt,
      stats: await this.stats(user.id),
    };
  }

  /** Purchases made through my links (buyers are never identified). */
  async referrals(user: AuthUser, query: PaginationQueryDto) {
    const { skip, take } = toSkipTake(query);
    const [rows, [{ total }]] = await Promise.all([
      this.db.query<Row[]>(
        `SELECT oi.id, oi."courseId", oi."courseTitle", oi."finalPrice",
                oi."affiliateCommission" AS commission, o.currency,
                o.status, o."paidAt"
           FROM order_items oi
           JOIN orders o ON o.id = oi."orderId"
          WHERE oi."affiliateId" = $1 AND o.status IN ('paid', 'refunded')
          ORDER BY o."paidAt" DESC, oi.id
          LIMIT $2 OFFSET $3`,
        [user.id, take, skip],
      ),
      this.db.query<{ total: number }[]>(
        `SELECT COUNT(*)::int AS total
           FROM order_items oi JOIN orders o ON o.id = oi."orderId"
          WHERE oi."affiliateId" = $1 AND o.status IN ('paid', 'refunded')`,
        [user.id],
      ),
    ]);
    return paginate(
      rows.map((r) => ({
        id: r.id,
        courseId: r.courseId,
        courseTitle: r.courseTitle,
        salePrice: num(r.finalPrice),
        commission: num(r.commission),
        currency: r.currency,
        /** paid, or refunded (commission reversed) */
        status: r.status,
        paidAt: r.paidAt,
      })),
      total,
      query,
    );
  }

  // ---------------------------------------------------------------------------
  // Links & checkout
  // ---------------------------------------------------------------------------

  /**
   * A visit through a referral link (public). The frontend keeps the code
   * for `attributionDays` and sends it as `affiliateCode` at checkout.
   */
  async trackClick(dto: TrackClickDto, ip: string, userAgent: string) {
    const affiliate = await this.affiliates.findOne({
      where: { code: dto.code },
      relations: { user: true },
    });
    if (!affiliate?.isActive || !affiliate.user) {
      throw new NotFoundException('Unknown referral code');
    }
    const visitorHash = createHash('sha256')
      .update(`${ip}|${userAgent}`)
      .digest('hex');
    // Reloads and repeated clicks count once.
    await this.db.query(
      `INSERT INTO affiliate_clicks ("affiliateId", "courseId", "visitorHash")
       SELECT $1::uuid, $2::uuid, $3::varchar
        WHERE NOT EXISTS (
          SELECT 1 FROM affiliate_clicks
           WHERE "affiliateId" = $1::uuid AND "visitorHash" = $3::varchar
             AND "createdAt" > now() - make_interval(mins => $4::int))`,
      [affiliate.userId, dto.courseId ?? null, visitorHash, DEDUPE_MINUTES],
    );
    return { code: affiliate.code, attributionDays: this.attributionDays };
  }

  /**
   * The referral of a checkout, or null when the code can't earn anything
   * (unknown, suspended, the buyer's own code, feature off). Never throws:
   * a bad referral code must not block a purchase.
   */
  async forCheckout(
    code: string | undefined,
    buyer: AuthUser,
  ): Promise<Referral | null> {
    if (!code) return null;
    const affiliate = await this.affiliates.findOne({
      where: { code: code.toUpperCase() },
      relations: { user: true },
    });
    if (
      !affiliate?.isActive ||
      !affiliate.user ||
      affiliate.user.suspendedAt ||
      affiliate.userId === buyer.id
    ) {
      return null;
    }
    const enabled = await this.flags.isEnabled('affiliates', {
      id: affiliate.userId,
      role: affiliate.user.role,
    });
    if (!enabled) return null;
    return {
      affiliateId: affiliate.userId,
      percent: affiliate.commissionPercent ?? this.defaultPercent,
    };
  }

  /** "You earned a commission" once the order is paid. */
  @OnEvent(Events.ORDER_PAID)
  async orderPaid(e: OrderEvent) {
    try {
      const earned = new Map<string, number>();
      for (const item of e.items) {
        if (item.affiliateId && item.affiliateCommission > 0) {
          earned.set(
            item.affiliateId,
            (earned.get(item.affiliateId) ?? 0) + item.affiliateCommission,
          );
        }
      }
      for (const [affiliateId, amount] of earned) {
        await this.notifications.notify(
          affiliateId,
          'You earned a referral commission',
          `A purchase through your link earned you ${round2(amount).toFixed(2)} ${e.currency}.`,
          { type: 'affiliate' },
        );
      }
    } catch (error) {
      this.logger.warn(
        `Could not notify affiliates of order ${e.orderId}: ${(error as Error).message}`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async list(query: ListAffiliatesQuery) {
    const { skip, take } = toSkipTake(query);
    const search = query.search ? `%${escapeLike(query.search.trim())}%` : null;
    const [rows, [{ total }]] = await Promise.all([
      this.db.query<Row[]>(
        `SELECT a."userId", a.code, a."isActive", a."commissionPercent", a.note,
                a."createdAt", u."userName", u.email, u.avatar,
                (SELECT COUNT(*) FROM affiliate_clicks c WHERE c."affiliateId" = a."userId")::int AS clicks,
                (SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id = oi."orderId"
                  WHERE oi."affiliateId" = a."userId" AND o.status = 'paid')::int AS sales
           FROM affiliates a
           JOIN users u ON u.id = a."userId"
          WHERE ($1::text IS NULL OR a.code ILIKE $1 OR u."userName" ILIKE $1)
          ORDER BY a."createdAt" DESC
          LIMIT $2 OFFSET $3`,
        [search, take, skip],
      ),
      this.db.query<{ total: number }[]>(
        `SELECT COUNT(*)::int AS total FROM affiliates a JOIN users u ON u.id = a."userId"
          WHERE ($1::text IS NULL OR a.code ILIKE $1 OR u."userName" ILIKE $1)`,
        [search],
      ),
    ]);
    const earnings = await this.commissionTotals(
      rows.map((r) => r.userId as string),
    );
    return paginate(
      rows.map((r) => ({
        userId: r.userId,
        userName: r.userName,
        email: r.email,
        avatar: r.avatar,
        code: r.code,
        isActive: r.isActive,
        commissionPercent:
          r.commissionPercent === null ? null : num(r.commissionPercent),
        note: r.note,
        clicks: num(r.clicks),
        sales: num(r.sales),
        commissions: earnings.get(r.userId as string) ?? [],
        createdAt: r.createdAt,
      })),
      total,
      query,
    );
  }

  async update(userId: string, dto: UpdateAffiliateDto) {
    const affiliate = await this.affiliates.findOne({ where: { userId } });
    if (!affiliate) throw new NotFoundException('Affiliate not found');
    await this.affiliates.update(userId, {
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      ...(dto.commissionPercent !== undefined && {
        commissionPercent: dto.commissionPercent,
      }),
      ...(dto.note !== undefined && { note: dto.note || null }),
    });
    if (dto.isActive === false) {
      await this.notifications.notify(
        userId,
        'Affiliate account suspended',
        'Your referral links no longer earn commissions. Contact support for details.',
        { type: 'affiliate' },
      );
    }
    return this.affiliates.findOneOrFail({ where: { userId } });
  }

  // ---------------------------------------------------------------------------

  private async stats(userId: string) {
    const [clicks, conversions, money] = await Promise.all([
      this.db.query<Row[]>(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE "createdAt" > now() - interval '30 days')::int AS last30
           FROM affiliate_clicks WHERE "affiliateId" = $1`,
        [userId],
      ),
      this.db.query<Row[]>(
        `SELECT COUNT(DISTINCT o.id)::int AS orders, COUNT(*)::int AS items
           FROM order_items oi JOIN orders o ON o.id = oi."orderId"
          WHERE oi."affiliateId" = $1 AND o.status = 'paid'`,
        [userId],
      ),
      this.commissionTotals([userId]),
    ]);
    const totalClicks = num(clicks[0]?.total);
    const orders = num(conversions[0]?.orders);
    return {
      clicks: totalClicks,
      clicksLast30Days: num(clicks[0]?.last30),
      orders,
      coursesSold: num(conversions[0]?.items),
      /** Paid orders per click, in % (clicks are kept for a limited time) */
      conversionRate: totalClicks
        ? round2(Math.min(100, (orders / totalClicks) * 100))
        : 0,
      /** Per currency; withdraw them from GET /earnings/me like any earnings */
      commissions: money.get(userId) ?? [],
    };
  }

  private async commissionTotals(userIds: string[]) {
    const out = new Map<
      string,
      { currency: string; earned: number; reversed: number; net: number }[]
    >();
    if (!userIds.length) return out;
    const rows = await this.db.query<Row[]>(
      `SELECT "instructorId" AS "userId", currency,
              SUM(net) FILTER (WHERE type = 'affiliate') AS earned,
              -SUM(net) FILTER (WHERE type = 'affiliate_refund') AS reversed,
              SUM(net) AS net
         FROM earnings
        WHERE "instructorId" = ANY($1) AND type IN ('affiliate', 'affiliate_refund')
        GROUP BY "instructorId", currency
        ORDER BY currency`,
      [userIds],
    );
    for (const r of rows) {
      const list = out.get(r.userId as string) ?? [];
      list.push({
        currency: r.currency as string,
        earned: num(r.earned),
        reversed: num(r.reversed),
        net: num(r.net),
      });
      out.set(r.userId as string, list);
    }
    return out;
  }

  private async purgeClicks() {
    const days = this.config.get<number>(
      'AFFILIATE_CLICKS_RETENTION_DAYS',
      180,
    );
    await this.db.query(
      `DELETE FROM affiliate_clicks WHERE "createdAt" < now() - make_interval(days => $1)`,
      [days],
    );
  }
}

function randomCode(length = 8) {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}
