import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Role } from 'src/common/enums/role.enum';
import { CacheService } from 'src/infra/cache/cache.service';
import { EarningsService } from '../payouts/earnings.service';
import { avatarVariants } from '../uploads/image-urls';

type Row = Record<string, string | number | null>;

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Read-only aggregates. Everything is computed in SQL (no N+1). */
@Injectable()
export class DashboardService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly config: ConfigService,
    private readonly earnings: EarningsService,
    private readonly cache: CacheService,
  ) {}

  private get feePercent() {
    return this.config.get<number>('PLATFORM_FEE_PERCENT', 0);
  }

  // ---------------------------------------------------------------------------
  // Instructor
  // ---------------------------------------------------------------------------

  async instructor(teacherId: string) {
    const [byStatus, totals, revenue, courses, monthly, recent, balances] =
      await Promise.all([
        this.db.query<Row[]>(
          `SELECT status, COUNT(*)::int AS count FROM courses
            WHERE "teacherId" = $1 AND "deletedAt" IS NULL GROUP BY status`,
          [teacherId],
        ),
        this.db.query<Row[]>(
          `SELECT COALESCE(SUM("studentsCount"), 0)::int AS students,
                  COALESCE(SUM("ratingCount"), 0)::int AS reviews,
                  ROUND(SUM("ratingAverage" * "ratingCount") / NULLIF(SUM("ratingCount"), 0), 2) AS rating
             FROM courses WHERE "teacherId" = $1 AND "deletedAt" IS NULL`,
          [teacherId],
        ),
        this.db.query<Row[]>(
          `WITH sales AS (
             SELECT o.currency, SUM(oi."finalPrice") AS gross,
                    SUM(oi."affiliateCommission") AS affiliate, COUNT(*) AS sales
               FROM order_items oi JOIN orders o ON o.id = oi."orderId"
              WHERE oi."teacherId" = $1 AND o.status = 'paid'
              GROUP BY o.currency
           ), shares AS (
             SELECT currency, SUM(net) AS shares FROM earnings
              WHERE "instructorId" = $1 AND type IN ('subscription', 'subscription_refund')
              GROUP BY currency
           )
           SELECT COALESCE(s.currency, x.currency) AS currency,
                  COALESCE(s.gross, 0) AS gross, COALESCE(s.affiliate, 0) AS affiliate,
                  COALESCE(s.sales, 0)::int AS sales, COALESCE(x.shares, 0) AS shares
             FROM sales s FULL OUTER JOIN shares x ON x.currency = s.currency
            ORDER BY 1`,
          [teacherId],
        ),
        this.db.query<Row[]>(
          `SELECT c.id, c.title, c.slug, c.status, c.price, c.currency,
                  c."studentsCount", c."ratingAverage", c."ratingCount",
                  COALESCE(r.revenue, 0) AS revenue, COALESCE(r.sales, 0)::int AS sales
             FROM courses c
             LEFT JOIN (
               SELECT oi."courseId", SUM(oi."finalPrice") AS revenue, COUNT(*) AS sales
                 FROM order_items oi JOIN orders o ON o.id = oi."orderId" AND o.status = 'paid'
                GROUP BY oi."courseId"
             ) r ON r."courseId" = c.id
            WHERE c."teacherId" = $1 AND c."deletedAt" IS NULL
            ORDER BY c."createdAt" DESC`,
          [teacherId],
        ),
        this.db.query<Row[]>(
          `WITH months AS (
             SELECT generate_series(date_trunc('month', now()) - interval '11 months',
                                    date_trunc('month', now()), interval '1 month') AS month
           )
           SELECT to_char(m.month, 'YYYY-MM') AS month,
                  (SELECT COUNT(*) FROM enrollments e JOIN courses c ON c.id = e."courseId"
                    WHERE c."teacherId" = $1 AND date_trunc('month', e."enrolledAt") = m.month)::int AS enrollments,
                  (SELECT COALESCE(SUM(oi."finalPrice"), 0) FROM order_items oi JOIN orders o ON o.id = oi."orderId"
                    WHERE oi."teacherId" = $1 AND o.status = 'paid' AND date_trunc('month', o."paidAt") = m.month) AS revenue
             FROM months m ORDER BY m.month`,
          [teacherId],
        ),
        this.db.query<Row[]>(
          `SELECT e.id, e."enrolledAt", e."progressPercent",
                  c.id AS "courseId", c.title AS "courseTitle",
                  u.id AS "studentId", u."userName" AS "studentName", u.avatar AS "studentAvatar"
             FROM enrollments e
             JOIN courses c ON c.id = e."courseId"
             JOIN users u ON u.id = e."studentId"
            WHERE c."teacherId" = $1
            ORDER BY e."enrolledAt" DESC LIMIT 10`,
          [teacherId],
        ),
        this.earnings.balances(teacherId),
      ]);

    const fee = this.feePercent;
    return {
      courses: {
        total: byStatus.reduce((s, r) => s + num(r.count), 0),
        byStatus: Object.fromEntries(
          byStatus.map((r) => [r.status, num(r.count)]),
        ),
      },
      students: num(totals[0]?.students),
      rating: {
        average: totals[0]?.rating === null ? null : num(totals[0]?.rating),
        count: num(totals[0]?.reviews),
      },
      revenue: revenue.map((r) => ({
        currency: r.currency,
        sales: num(r.sales),
        gross: round2(num(r.gross)),
        /** Paid to affiliates for referred sales, before the split */
        affiliateCommissions: round2(num(r.affiliate)),
        platformFeePercent: fee,
        /** Your share of course sales */
        net: round2((num(r.gross) - num(r.affiliate)) * (1 - fee / 100)),
        /** Your shares of subscription periods (earnings ledger) */
        subscriptionEarnings: round2(num(r.shares)),
      })),
      perCourse: courses.map((c) => ({
        ...c,
        price: num(c.price),
        ratingAverage: num(c.ratingAverage),
        revenue: round2(num(c.revenue)),
      })),
      monthly: monthly.map((m) => ({
        month: m.month,
        enrollments: num(m.enrollments),
        revenue: round2(num(m.revenue)),
      })),
      recentEnrollments: recent,
      /** Payable balance from the earnings ledger (see /earnings/me) */
      earnings: balances,
    };
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async admin() {
    const [
      users,
      newUsers,
      courses,
      orders,
      revenue,
      enrollments,
      topCourses,
      monthly,
      payouts,
      reports,
      attention,
    ] = await Promise.all([
      this.db.query<Row[]>(
        `SELECT role, COUNT(*)::int AS count FROM users WHERE "deletedAt" IS NULL GROUP BY role`,
      ),
      this.db.query<Row[]>(
        `SELECT COUNT(*)::int AS count FROM users WHERE "createdAt" > now() - interval '30 days' AND "deletedAt" IS NULL`,
      ),
      this.db.query<Row[]>(
        `SELECT status, COUNT(*)::int AS count FROM courses WHERE "deletedAt" IS NULL GROUP BY status`,
      ),
      this.db.query<Row[]>(
        `SELECT status, COUNT(*)::int AS count FROM orders GROUP BY status`,
      ),
      this.db.query<Row[]>(
        `WITH paid AS (
           SELECT o.currency,
                  SUM(o.total) AS total,
                  SUM(o.total) FILTER (WHERE o."paidAt" > now() - interval '30 days') AS last30,
                  SUM((SELECT COALESCE(SUM(oi."affiliateCommission"), 0)
                         FROM order_items oi WHERE oi."orderId" = o.id)) AS affiliate,
                  SUM((SELECT COALESCE(SUM(oi."finalPrice"), 0)
                         FROM order_items oi WHERE oi."orderId" = o.id AND oi.kind = 'subscription')) AS subscriptions,
                  -- Course sales from before the ledger (EARNINGS_LEDGER_SINCE)
                  SUM((SELECT COALESCE(SUM(oi."finalPrice" - oi."affiliateCommission"), 0)
                         FROM order_items oi WHERE oi."orderId" = o.id AND oi.kind = 'course'))
                    FILTER (WHERE $1::timestamptz IS NOT NULL AND o."paidAt" < $1::timestamptz) AS "preLedger"
             FROM orders o WHERE o.status = 'paid' GROUP BY o.currency
         ), ledger AS (
           SELECT currency,
                  SUM("platformFee") FILTER (WHERE type IN ('sale', 'refund')) AS fees,
                  SUM(net) FILTER (WHERE type IN ('subscription', 'subscription_refund')) AS shares
             FROM earnings GROUP BY currency
         )
         SELECT p.*, COALESCE(l.fees, 0) AS fees, COALESCE(l.shares, 0) AS shares
           FROM paid p LEFT JOIN ledger l ON l.currency = p.currency`,
        [this.config.get<string>('EARNINGS_LEDGER_SINCE') || null],
      ),
      this.db.query<Row[]>(
        `SELECT COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE "enrolledAt" > now() - interval '30 days')::int AS last30,
                  COUNT(*) FILTER (WHERE completed)::int AS completed
             FROM enrollments`,
      ),
      this.db.query<Row[]>(
        `SELECT id, title, slug, "studentsCount", "ratingAverage", "ratingCount"
             FROM courses WHERE status = 'published' AND "deletedAt" IS NULL
            ORDER BY "studentsCount" DESC, "ratingAverage" DESC LIMIT 5`,
      ),
      this.db.query<Row[]>(
        `WITH months AS (
             SELECT generate_series(date_trunc('month', now()) - interval '11 months',
                                    date_trunc('month', now()), interval '1 month') AS month
           )
           SELECT to_char(m.month, 'YYYY-MM') AS month,
                  (SELECT COUNT(*) FROM users u WHERE date_trunc('month', u."createdAt") = m.month)::int AS signups,
                  (SELECT COUNT(*) FROM enrollments e WHERE date_trunc('month', e."enrolledAt") = m.month)::int AS enrollments,
                  (SELECT COALESCE(SUM(o.total), 0) FROM orders o
                    WHERE o.status = 'paid' AND date_trunc('month', o."paidAt") = m.month) AS revenue
             FROM months m ORDER BY m.month`,
      ),
      this.db.query<Row[]>(
        `SELECT currency, COUNT(*)::int AS count, SUM(amount) AS amount
           FROM payouts WHERE status = 'requested' GROUP BY currency`,
      ),
      this.db.query<Row[]>(
        `SELECT COUNT(*)::int AS reports, COUNT(DISTINCT ("targetType", "targetId"))::int AS items
           FROM reports WHERE status = 'open'`,
      ),
      this.db.query<Row[]>(
        `SELECT (SELECT COUNT(*) FROM refund_requests WHERE status = 'pending')::int AS refunds,
                (SELECT COUNT(*) FROM orders WHERE "attentionAt" IS NOT NULL)::int AS orders`,
      ),
    ]);

    const toMap = (rows: Row[]) =>
      Object.fromEntries(rows.map((r) => [r.role ?? r.status, num(r.count)]));
    const coursesByStatus = toMap(courses);
    return {
      users: {
        total: users.reduce((s, r) => s + num(r.count), 0),
        byRole: toMap(users),
        newLast30Days: num(newUsers[0]?.count),
      },
      courses: {
        total: courses.reduce((s, r) => s + num(r.count), 0),
        byStatus: coursesByStatus,
        pendingReview: coursesByStatus.pending_review ?? 0,
      },
      enrollments: {
        total: num(enrollments[0]?.total),
        last30Days: num(enrollments[0]?.last30),
        completed: num(enrollments[0]?.completed),
      },
      orders: { byStatus: toMap(orders) },
      revenue: revenue.map((r) => ({
        currency: r.currency,
        total: round2(num(r.total)),
        last30Days: round2(num(r.last30)),
        affiliateCommissions: round2(num(r.affiliate)),
        /** Platform fees on course sales, net of refunds (earnings ledger; estimated for sales before EARNINGS_LEDGER_SINCE) */
        platformFee: round2(
          num(r.fees) + (num(r.preLedger) * this.feePercent) / 100,
        ),
        /** Subscription plans sold, and what was shared with instructors so far */
        subscriptions: round2(num(r.subscriptions)),
        subscriptionShares: round2(num(r.shares)),
      })),
      topCourses: topCourses.map((c) => ({
        ...c,
        ratingAverage: num(c.ratingAverage),
      })),
      payoutsToProcess: payouts.map((p) => ({
        currency: p.currency,
        count: num(p.count),
        amount: round2(num(p.amount)),
      })),
      openReports: {
        reports: num(reports[0]?.reports),
        items: num(reports[0]?.items),
      },
      /** Refund requests waiting for a decision */
      refundRequestsPending: num(attention[0]?.refunds),
      /** Orders flagged for attention (GET /orders?needsAttention=true) */
      ordersNeedingAttention: num(attention[0]?.orders),
      monthly: monthly.map((m) => ({
        month: m.month,
        signups: num(m.signups),
        enrollments: num(m.enrollments),
        revenue: round2(num(m.revenue)),
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Public instructor profile
  // ---------------------------------------------------------------------------

  instructorProfile(id: string) {
    return this.cache.wrap('catalog', `instructor:${id}`, () =>
      this.loadInstructorProfile(id),
    );
  }

  private async loadInstructorProfile(id: string) {
    const [user] = await this.db.query<Row[]>(
      `SELECT id, "userName", bio, avatar, "createdAt" FROM users
        WHERE id = $1 AND role IN ($2, $3) AND "deletedAt" IS NULL`,
      [id, Role.INSTRUCTOR, Role.ADMIN],
    );
    if (!user) throw new NotFoundException('Instructor not found');

    const courses = await this.db.query<Row[]>(
      `SELECT id, title, slug, subtitle, thumbnail, level, language, price, currency,
              "studentsCount", "ratingAverage", "ratingCount", "lessonsCount", "totalDurationSeconds"
         FROM courses WHERE "teacherId" = $1 AND status = 'published' AND "deletedAt" IS NULL
        ORDER BY "studentsCount" DESC`,
      [id],
    );
    const reviews = courses.reduce((s, c) => s + num(c.ratingCount), 0);
    const weighted = courses.reduce(
      (s, c) => s + num(c.ratingAverage) * num(c.ratingCount),
      0,
    );
    return {
      ...user,
      avatarVariants: avatarVariants(user.avatar as string | null),
      stats: {
        courses: courses.length,
        students: courses.reduce((s, c) => s + num(c.studentsCount), 0),
        reviews,
        rating: reviews ? round2(weighted / reviews) : null,
      },
      courses: courses.map((c) => ({
        ...c,
        price: num(c.price),
        ratingAverage: num(c.ratingAverage),
      })),
    };
  }
}
