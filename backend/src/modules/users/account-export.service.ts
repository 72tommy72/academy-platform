import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/**
 * Everything the platform keeps about one person, as JSON (the right to get
 * a copy of your data). Only their own records: other people appear by name
 * at most, and secrets (password, tokens, codes, full account numbers) are
 * never included.
 */
@Injectable()
export class AccountExportService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  /**
   * One query after the other on the pool: an export (a few dozen queries)
   * never takes every connection from the requests being served.
   */
  private async oneByOne<T>(steps: (() => Promise<T>)[]) {
    const results: T[] = [];
    for (const step of steps) results.push(await step());
    return results;
  }

  async export(userId: string) {
    const q = <T = Record<string, unknown>>(sql: string) =>
      this.db.query<T[]>(sql, [userId]);

    const [account] = await q(
      `SELECT id, email, "userName", role, phone, bio, locale, avatar,
              "isConfirmed", "twoFactorEnabledAt" IS NOT NULL AS "twoFactorEnabled",
              "notificationSettings", "createdAt", "lastLogin"
         FROM users WHERE id = $1 AND "deletedAt" IS NULL`,
    );
    if (!account) throw new NotFoundException('User not found');

    const [
      sessions,
      devices,
      enrollments,
      lessonProgress,
      notes,
      quizAttempts,
      submissions,
      reviews,
      questions,
      answers,
      certificates,
      orders,
      refundRequests,
      giftsSent,
      giftsReceived,
      wishlist,
      cart,
      subscriptions,
      affiliate,
      payoutAccount,
      payouts,
      earnings,
      coursesTaught,
      reports,
      liveSessions,
      notifications,
    ] = await this.oneByOne([
      () =>
        q(`SELECT "deviceName", "userAgent", ip, "createdAt", "lastUsedAt"
           FROM auth_sessions WHERE "userId" = $1 ORDER BY "lastUsedAt" DESC`),
      () =>
        q(`SELECT platform, "createdAt", "lastSeenAt"
           FROM push_devices WHERE "userId" = $1`),
      () =>
        q(`SELECT e."courseId", c.title AS "courseTitle", e."enrolledAt",
                e."progressPercent", e.completed, e."completedAt", e."viaSubscription"
           FROM enrollments e LEFT JOIN courses c ON c.id = e."courseId"
          WHERE e."studentId" = $1 ORDER BY e."enrolledAt"`),
      () =>
        q(`SELECT p."lessonId", l.title AS "lessonTitle", p."courseId", p.completed,
                p."completedAt", p."lastPositionSeconds", p."updatedAt"
           FROM lesson_progress p LEFT JOIN lessons l ON l.id = p."lessonId"
          WHERE p."studentId" = $1 ORDER BY p."updatedAt"`),
      () =>
        q(`SELECT n."lessonId", l.title AS "lessonTitle", n."positionSeconds", n.body,
                n."createdAt", n."updatedAt"
           FROM lesson_notes n LEFT JOIN lessons l ON l.id = n."lessonId"
          WHERE n."userId" = $1 ORDER BY n."createdAt"`),
      () =>
        q(`SELECT a."lessonId", l.title AS "lessonTitle", a.answers, a.score,
                a."correctCount", a."questionsCount", a.passed, a."createdAt"
           FROM quiz_attempts a LEFT JOIN lessons l ON l.id = a."lessonId"
          WHERE a."studentId" = $1 ORDER BY a."createdAt"`),
      () =>
        q(`SELECT s."lessonId", l.title AS "lessonTitle", s.attempt, s.text, s.link,
                s.status, s.score, s.feedback, s."createdAt", s."reviewedAt"
           FROM assignment_submissions s LEFT JOIN lessons l ON l.id = s."lessonId"
          WHERE s."studentId" = $1 ORDER BY s."createdAt"`),
      () =>
        q(`SELECT r."courseId", c.title AS "courseTitle", r.rating, r.comment,
                r."instructorReply", r."createdAt", r."updatedAt"
           FROM reviews r LEFT JOIN courses c ON c.id = r."courseId"
          WHERE r."studentId" = $1 ORDER BY r."createdAt"`),
      () =>
        q(`SELECT qn."courseId", c.title AS "courseTitle", qn.title, qn.body,
                qn."isResolved", qn."createdAt"
           FROM course_questions qn LEFT JOIN courses c ON c.id = qn."courseId"
          WHERE qn."authorId" = $1 ORDER BY qn."createdAt"`),
      () =>
        q(`SELECT a."questionId", a.body, a."createdAt"
           FROM course_answers a WHERE a."authorId" = $1 ORDER BY a."createdAt"`),
      () =>
        q(`SELECT code, "courseTitle", "studentName", "instructorName", "issuedAt"
           FROM certificates WHERE "userId" = $1 ORDER BY "issuedAt"`),
      () =>
        q(`SELECT o.id, o.status, o.currency, o.subtotal, o.discount, o.total,
                o."couponCode", o.provider, o."isGift", o."createdAt", o."paidAt",
                o."refundedAt", o."refundReason",
                COALESCE(json_agg(json_build_object(
                  'title', i."courseTitle", 'kind', i.kind,
                  'price', i.price, 'finalPrice', i."finalPrice"))
                  FILTER (WHERE i.id IS NOT NULL), '[]') AS items
           FROM orders o LEFT JOIN order_items i ON i."orderId" = o.id
          WHERE o."userId" = $1
          GROUP BY o.id ORDER BY o."createdAt"`),
      () =>
        q(`SELECT "orderId", reason, details, status, "adminNote", "createdAt", "decidedAt"
           FROM refund_requests WHERE "userId" = $1 ORDER BY "createdAt"`),
      () =>
        q(`SELECT "orderId", "recipientEmail", "recipientName", message, status,
                "sentAt", "redeemedAt", "revokedAt"
           FROM gifts WHERE "buyerId" = $1 ORDER BY "createdAt"`),
      () =>
        q(`SELECT g."orderId", u."userName" AS "fromUserName", g.message, g."redeemedAt"
           FROM gifts g LEFT JOIN users u ON u.id = g."buyerId"
          WHERE g."redeemedById" = $1 ORDER BY g."redeemedAt"`),
      () =>
        q(`SELECT w."courseId", c.title AS "courseTitle", w."createdAt"
           FROM wishlist_items w LEFT JOIN courses c ON c.id = w."courseId"
          WHERE w."userId" = $1`),
      () =>
        q(`SELECT ci."courseId", ci."bundleId", COALESCE(c.title, b.title) AS title,
                ci."createdAt"
           FROM cart_items ci
           LEFT JOIN courses c ON c.id = ci."courseId"
           LEFT JOIN bundles b ON b.id = ci."bundleId"
          WHERE ci."userId" = $1`),
      () =>
        q(`SELECT "planName", "startsAt", "endsAt", amount, currency, "refundedAt"
           FROM subscription_periods WHERE "userId" = $1 ORDER BY "startsAt"`),
      () =>
        q(`SELECT code, "isActive", "commissionPercent", "createdAt"
           FROM affiliates WHERE "userId" = $1`),
      () =>
        q(`SELECT method, "accountName", "bankName",
                '•••• ' || RIGHT("accountNumber", 4) AS "accountNumber", "updatedAt"
           FROM payout_accounts WHERE "userId" = $1`),
      () =>
        q(`SELECT amount, currency, status, reference, note, "createdAt", "processedAt"
           FROM payouts WHERE "instructorId" = $1 ORDER BY "createdAt"`),
      () =>
        q(`SELECT type, "courseTitle", currency, gross, "platformFee", net,
                "availableAt", "createdAt"
           FROM earnings WHERE "instructorId" = $1 ORDER BY "createdAt"`),
      () =>
        q(`SELECT id, title, status, price, currency, "createdAt", "publishedAt"
           FROM courses WHERE "teacherId" = $1 ORDER BY "createdAt"`),
      () =>
        q(`SELECT "targetType", "targetId", reason, details, status, "createdAt"
           FROM reports WHERE "reporterId" = $1 ORDER BY "createdAt"`),
      () =>
        q(`SELECT s.title, s."startsAt", a."firstJoinedAt", a."lastJoinedAt", a.joins
           FROM live_session_attendance a JOIN live_sessions s ON s.id = a."sessionId"
          WHERE a."userId" = $1 ORDER BY s."startsAt"`),
      () =>
        q(`SELECT title, message, data, "isRead", "createdAt"
           FROM notifications WHERE "userId" = $1
          ORDER BY "createdAt" DESC LIMIT 1000`),
    ]);

    return {
      generatedAt: new Date(),
      account,
      signedInDevices: sessions,
      pushDevices: devices,
      learning: {
        enrollments,
        lessonProgress,
        notes,
        quizAttempts,
        assignmentSubmissions: submissions,
        certificates,
        liveSessions,
      },
      community: { reviews, questions, answers, reports },
      purchases: {
        orders,
        refundRequests,
        giftsSent,
        giftsReceived,
        subscriptions,
        wishlist,
        cart,
      },
      earnings: {
        affiliate: affiliate[0] ?? null,
        payoutAccount: payoutAccount[0] ?? null,
        payouts,
        ledger: earnings,
        coursesTaught,
      },
      /** The latest 1,000 */
      notifications,
    };
  }
}
