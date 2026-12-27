import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { isAdmin } from 'src/common/ownership';
import { CacheService } from 'src/infra/cache/cache.service';
import { CourseAccessService } from '../enrollments/course-access.service';
import { LessonType } from '../lessons/lesson.enums';

type Row = Record<string, string | number | boolean | null>;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const numOrNull = (v: unknown) =>
  v === null || v === undefined ? null : Number(v);
/** Share of a whole, in % with one decimal (0 when the whole is 0). */
const pct = (part: number, whole: number) =>
  whole ? Math.round((part / whole) * 1000) / 10 : 0;

/** Analytics are recomputed at most this often (per course / instructor). */
const CACHE_SECONDS = 300;
/** A student who hasn't opened the course for this long "stopped". */
export const INACTIVE_DAYS = 14;

/**
 * Course analytics for instructors: where students are in the course, where
 * they stop, how quizzes and assignments go, live attendance, revenue and
 * reviews. Everything is aggregated in SQL and cached for a few minutes.
 */
@Injectable()
export class AnalyticsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: CourseAccessService,
    private readonly cache: CacheService,
  ) {}

  // ---------------------------------------------------------------------------
  // One course
  // ---------------------------------------------------------------------------

  async course(courseId: string, user: AuthUser, refresh = false) {
    const { course, canManage } = await this.access.resolve(courseId, user);
    if (!canManage) {
      throw new ForbiddenException(
        'Only the course instructor can see its analytics',
      );
    }
    return this.cache.wrap(
      'analytics',
      `course:${courseId}`,
      () => this.computeCourse(course),
      CACHE_SECONDS,
      { refresh },
    );
  }

  private async computeCourse(course: {
    id: string;
    title: string;
    teacherId: string | null;
    currency: string;
    status: string;
  }) {
    const id = course.id;
    const [
      [students],
      lessons,
      stopped,
      quizzes,
      questions,
      assignments,
      live,
      monthly,
      reviews,
    ] = await Promise.all([
      this.db.query<Row[]>(
        `SELECT COUNT(*)::int AS enrolled,
                COUNT(*) FILTER (WHERE e."viaSubscription")::int AS "viaSubscription",
                COUNT(*) FILTER (WHERE e."enrolledAt" > now() - interval '30 days')::int AS "newLast30Days",
                COUNT(*) FILTER (WHERE e."lastAccessedAt" > now() - interval '7 days')::int AS "activeLast7Days",
                COUNT(*) FILTER (WHERE e."lastAccessedAt" > now() - interval '30 days')::int AS "activeLast30Days",
                COUNT(*) FILTER (WHERE EXISTS (
                  SELECT 1 FROM lesson_progress lp
                   WHERE lp."studentId" = e."studentId" AND lp."courseId" = e."courseId"))::int AS started,
                COUNT(*) FILTER (WHERE e."progressPercent" >= 25)::int AS "reached25",
                COUNT(*) FILTER (WHERE e."progressPercent" >= 50)::int AS "reached50",
                COUNT(*) FILTER (WHERE e."progressPercent" >= 75)::int AS "reached75",
                COUNT(*) FILTER (WHERE e.completed)::int AS completed,
                ROUND(AVG(e."progressPercent"), 1) AS "averageProgress",
                ROUND(AVG(EXTRACT(EPOCH FROM (e."completedAt" - e."enrolledAt")) / 86400)
                      FILTER (WHERE e.completed AND e."completedAt" IS NOT NULL), 1) AS "averageDaysToComplete"
           FROM enrollments e
          WHERE e."courseId" = $1`,
        [id],
      ),
      this.db.query<Row[]>(
        `SELECT l.id, l.title, l.type, l."durationSeconds",
                s.id AS "sectionId", s.title AS "sectionTitle",
                COUNT(lp.id)::int AS started,
                COUNT(lp.id) FILTER (WHERE lp.completed)::int AS completed,
                ROUND(AVG(lp."lastPositionSeconds") FILTER (WHERE lp."lastPositionSeconds" > 0)) AS "averagePositionSeconds"
           FROM lessons l
           JOIN sections s ON s.id = l."sectionId"
           LEFT JOIN lesson_progress lp
             ON lp."lessonId" = l.id
            AND EXISTS (SELECT 1 FROM enrollments e
                         WHERE e."studentId" = lp."studentId" AND e."courseId" = l."courseId")
          WHERE l."courseId" = $1
          GROUP BY l.id, s.id
          ORDER BY s."order", l."order", l."createdAt"`,
        [id],
      ),
      this.db.query<Row[]>(
        `SELECT e."lastLessonId" AS "lessonId", COUNT(*)::int AS stopped
           FROM enrollments e
          WHERE e."courseId" = $1 AND NOT e.completed AND e."lastLessonId" IS NOT NULL
            AND COALESCE(e."lastAccessedAt", e."enrolledAt") < now() - make_interval(days => $2)
          GROUP BY e."lastLessonId"`,
        [id, INACTIVE_DAYS],
      ),
      this.db.query<Row[]>(
        `SELECT a."lessonId",
                COUNT(*)::int AS attempts,
                COUNT(DISTINCT a."studentId")::int AS students,
                COUNT(DISTINCT a."studentId") FILTER (WHERE a.passed)::int AS passed,
                ROUND(AVG(a.score), 1) AS "averageScore"
           FROM quiz_attempts a
          WHERE a."courseId" = $1
          GROUP BY a."lessonId"`,
        [id],
      ),
      this.db.query<Row[]>(
        `SELECT q.id, q."lessonId", q.prompt,
                COUNT(*)::int AS answered,
                COUNT(*) FILTER (WHERE c.ok)::int AS correct
           FROM quiz_questions q
           JOIN lessons l ON l.id = q."lessonId" AND l."courseId" = $1
           JOIN quiz_attempts a ON a."lessonId" = q."lessonId"
          CROSS JOIN LATERAL jsonb_array_elements(a.answers) ans
          CROSS JOIN LATERAL (
            SELECT (SELECT array_agg(x ORDER BY x) FROM jsonb_array_elements_text(ans.value->'optionIds') x)
                 = (SELECT array_agg(y ORDER BY y) FROM unnest(q."correctOptionIds") y) AS ok
          ) c
          WHERE ans.value->>'questionId' = q.id::text
          GROUP BY q.id
          ORDER BY q."lessonId", q."order"`,
        [id],
      ),
      this.db.query<Row[]>(
        `SELECT s."lessonId",
                COUNT(*)::int AS submissions,
                COUNT(DISTINCT s."studentId")::int AS students,
                COUNT(*) FILTER (WHERE s.status = 'submitted')::int AS "pendingReviews",
                COUNT(DISTINCT s."studentId") FILTER (WHERE s.status = 'passed')::int AS passed,
                COUNT(*) FILTER (WHERE s.status = 'needs_revision')::int AS "revisionsRequested",
                ROUND(AVG(s.score) FILTER (WHERE s.score IS NOT NULL), 1) AS "averageScore",
                ROUND(AVG(EXTRACT(EPOCH FROM (s."reviewedAt" - s."createdAt")) / 3600)
                      FILTER (WHERE s."reviewedAt" IS NOT NULL), 1) AS "averageReviewHours"
           FROM assignment_submissions s
          WHERE s."courseId" = $1
          GROUP BY s."lessonId"`,
        [id],
      ),
      // Attendance counts students still enrolled, so rates stay within 100%.
      this.db.query<Row[]>(
        `WITH s AS (
           SELECT ls.id, ls.title, ls."startsAt", ls."durationMinutes",
                  (ls."startsAt" + make_interval(mins => ls."durationMinutes")) <= now() AS ended,
                  (SELECT COUNT(*) FROM live_session_attendance a
                     JOIN enrollments e ON e."studentId" = a."userId" AND e."courseId" = ls."courseId"
                    WHERE a."sessionId" = ls.id)::int AS attended
             FROM live_sessions ls
            WHERE ls."courseId" = $1 AND ls."cancelledAt" IS NULL
         )
         SELECT (SELECT COUNT(*) FROM s WHERE ended)::int AS held,
                (SELECT COUNT(*) FROM s WHERE NOT ended)::int AS upcoming,
                (SELECT ROUND(AVG(attended), 1) FROM s WHERE ended) AS "averageAttendance",
                (SELECT COALESCE(json_agg(r), '[]'::json) FROM (
                   SELECT id, title, "startsAt", "durationMinutes", attended
                     FROM s WHERE ended ORDER BY "startsAt" DESC LIMIT 20) r) AS sessions`,
        [id],
      ),
      this.db.query<Row[]>(
        `WITH months AS (
           SELECT generate_series(date_trunc('month', now()) - interval '11 months',
                                  date_trunc('month', now()), interval '1 month') AS month
         )
         SELECT to_char(m.month, 'YYYY-MM') AS month,
                (SELECT COUNT(*) FROM enrollments en
                  WHERE en."courseId" = $1 AND date_trunc('month', en."enrolledAt") = m.month)::int AS enrollments,
                (SELECT COUNT(*) FROM enrollments en
                  WHERE en."courseId" = $1 AND en.completed AND date_trunc('month', en."completedAt") = m.month)::int AS completions,
                (SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id = oi."orderId"
                  WHERE oi."courseId" = $1 AND o.status IN ('paid', 'refunded')
                    AND date_trunc('month', o."paidAt") = m.month)::int AS sales,
                (SELECT COALESCE(SUM(oi."finalPrice"), 0) FROM order_items oi JOIN orders o ON o.id = oi."orderId"
                  WHERE oi."courseId" = $1 AND o.status = 'paid'
                    AND date_trunc('month', o."paidAt") = m.month) AS revenue,
                (SELECT COALESCE(SUM(e.net), 0) FROM earnings e
                  WHERE e."courseId" = $1 AND e."instructorId" = $2
                    AND date_trunc('month', e."createdAt") = m.month) AS earnings
           FROM months m
          ORDER BY m.month`,
        [id, course.teacherId],
      ),
      this.db.query<Row[]>(
        `SELECT rating, COUNT(*)::int AS count FROM reviews WHERE "courseId" = $1 GROUP BY rating`,
        [id],
      ),
    ]);

    const enrolled = num(students.enrolled);
    const stoppedAt = new Map(stopped.map((r) => [r.lessonId, num(r.stopped)]));
    const quizBy = new Map(quizzes.map((q) => [q.lessonId, q]));
    const assignmentBy = new Map(assignments.map((a) => [a.lessonId, a]));
    const questionsBy = new Map<string, Row[]>();
    for (const q of questions) {
      const list = questionsBy.get(q.lessonId as string) ?? [];
      list.push(q);
      questionsBy.set(q.lessonId as string, list);
    }
    const ratings = new Map(reviews.map((r) => [num(r.rating), num(r.count)]));
    const ratingCount = [...ratings.values()].reduce((s, n) => s + n, 0);
    const liveStats = live[0] as unknown as {
      held: number;
      upcoming: number;
      averageAttendance: string | null;
      sessions: {
        id: string;
        title: string;
        startsAt: string;
        durationMinutes: number;
        attended: number;
      }[];
    };
    const averageAttendance = numOrNull(liveStats.averageAttendance);

    return {
      course: {
        id,
        title: course.title,
        status: course.status,
        currency: course.currency,
      },
      generatedAt: new Date(),
      students: {
        enrolled,
        viaSubscription: num(students.viaSubscription),
        newLast30Days: num(students.newLast30Days),
        activeLast7Days: num(students.activeLast7Days),
        activeLast30Days: num(students.activeLast30Days),
        completed: num(students.completed),
        completionRate: pct(num(students.completed), enrolled),
        averageProgress: num(students.averageProgress),
        averageDaysToComplete: numOrNull(students.averageDaysToComplete),
      },
      /** How far students got: each stage counts students who reached it */
      funnel: [
        { stage: 'enrolled', students: enrolled },
        { stage: 'started', students: num(students.started) },
        { stage: 'progress_25', students: num(students.reached25) },
        { stage: 'progress_50', students: num(students.reached50) },
        { stage: 'progress_75', students: num(students.reached75) },
        { stage: 'completed', students: num(students.completed) },
      ].map((s) => ({ ...s, rate: pct(s.students, enrolled) })),
      /** In curriculum order; `stoppedHere`: unfinished students whose last lesson this was, inactive for INACTIVE_DAYS */
      lessons: lessons.map((l, index) => ({
        id: l.id,
        position: index + 1,
        title: l.title,
        type: l.type,
        sectionId: l.sectionId,
        sectionTitle: l.sectionTitle,
        started: num(l.started),
        completed: num(l.completed),
        completionRate: pct(num(l.completed), enrolled),
        stoppedHere: stoppedAt.get(l.id) ?? 0,
        ...(l.type === LessonType.VIDEO && {
          durationSeconds: numOrNull(l.durationSeconds),
          averagePositionSeconds: numOrNull(l.averagePositionSeconds),
        }),
      })),
      inactiveAfterDays: INACTIVE_DAYS,
      quizzes: lessons
        .filter((l) => l.type === LessonType.QUIZ)
        .map((l) => {
          const q = quizBy.get(l.id);
          const tried = num(q?.students);
          return {
            lessonId: l.id,
            title: l.title,
            attempts: num(q?.attempts),
            students: tried,
            passed: num(q?.passed),
            passRate: pct(num(q?.passed), tried),
            averageScore: numOrNull(q?.averageScore),
            averageAttempts: tried
              ? Math.round((num(q?.attempts) / tried) * 10) / 10
              : null,
            /** Hardest first */
            questions: (questionsBy.get(l.id as string) ?? [])
              .map((question) => ({
                id: question.id,
                prompt: question.prompt,
                answered: num(question.answered),
                correctRate: pct(num(question.correct), num(question.answered)),
              }))
              .sort((a, b) => a.correctRate - b.correctRate),
          };
        }),
      assignments: lessons
        .filter((l) => l.type === LessonType.ASSIGNMENT)
        .map((l) => {
          const a = assignmentBy.get(l.id);
          return {
            lessonId: l.id,
            title: l.title,
            students: num(a?.students),
            submissions: num(a?.submissions),
            pendingReviews: num(a?.pendingReviews),
            passed: num(a?.passed),
            revisionsRequested: num(a?.revisionsRequested),
            passRate: pct(num(a?.passed), enrolled),
            averageScore: numOrNull(a?.averageScore),
            averageReviewHours: numOrNull(a?.averageReviewHours),
          };
        }),
      live: {
        held: liveStats.held,
        upcoming: liveStats.upcoming,
        averageAttendance,
        /** Out of the students enrolled today */
        averageAttendanceRate:
          averageAttendance === null ? null : pct(averageAttendance, enrolled),
        /** The last 20 held */
        sessions: liveStats.sessions.map((session) => ({
          id: session.id,
          title: session.title,
          startsAt: new Date(session.startsAt),
          durationMinutes: num(session.durationMinutes),
          attended: num(session.attended),
          attendanceRate: pct(num(session.attended), enrolled),
        })),
      },
      /** Last 12 months; revenue = paid sales, earnings = your ledger (after fees, refunds, commissions) */
      monthly: monthly.map((m) => ({
        month: m.month,
        enrollments: num(m.enrollments),
        completions: num(m.completions),
        sales: num(m.sales),
        revenue: num(m.revenue),
        earnings: num(m.earnings),
      })),
      reviews: {
        count: ratingCount,
        average: ratingCount
          ? Math.round(
              ([...ratings.entries()].reduce((s, [r, n]) => s + r * n, 0) /
                ratingCount) *
                100,
            ) / 100
          : null,
        distribution: [5, 4, 3, 2, 1].map((rating) => ({
          rating,
          count: ratings.get(rating) ?? 0,
        })),
      },
    };
  }

  // ---------------------------------------------------------------------------
  // All my courses
  // ---------------------------------------------------------------------------

  /** One row per course of an instructor (admins: any instructor). */
  async overview(user: AuthUser, instructorId?: string, refresh = false) {
    const teacherId = isAdmin(user) && instructorId ? instructorId : user.id;
    return this.cache.wrap(
      'analytics',
      `overview:${teacherId}`,
      () => this.computeOverview(teacherId),
      CACHE_SECONDS,
      { refresh },
    );
  }

  private async computeOverview(teacherId: string) {
    const rows = await this.db.query<Row[]>(
      `WITH mine AS (
         SELECT id FROM courses WHERE "teacherId" = $1 AND "deletedAt" IS NULL
       )
       SELECT c.id, c.title, c.slug, c.status, c.currency,
              c."ratingAverage", c."ratingCount",
              COALESCE(e.students, 0)::int AS students,
              COALESCE(e.completed, 0)::int AS completed,
              COALESCE(e.active, 0)::int AS "activeLast7Days",
              COALESCE(e.progress, 0) AS "averageProgress",
              COALESCE(r.revenue, 0) AS "revenueLast30Days",
              COALESCE(r.sales, 0)::int AS "salesLast30Days",
              COALESCE(p.pending, 0)::int AS "pendingReviews",
              COALESCE(l.upcoming, 0)::int AS "upcomingLiveSessions",
              COALESCE(q.unanswered, 0)::int AS "unansweredQuestions"
         FROM courses c
         LEFT JOIN (
           SELECT "courseId", COUNT(*) AS students,
                  COUNT(*) FILTER (WHERE completed) AS completed,
                  COUNT(*) FILTER (WHERE "lastAccessedAt" > now() - interval '7 days') AS active,
                  ROUND(AVG("progressPercent"), 1) AS progress
             FROM enrollments WHERE "courseId" IN (SELECT id FROM mine)
            GROUP BY "courseId"
         ) e ON e."courseId" = c.id
         LEFT JOIN (
           SELECT oi."courseId", SUM(oi."finalPrice") AS revenue, COUNT(*) AS sales
             FROM order_items oi JOIN orders o ON o.id = oi."orderId"
            WHERE oi."courseId" IN (SELECT id FROM mine)
              AND o.status = 'paid' AND o."paidAt" > now() - interval '30 days'
            GROUP BY oi."courseId"
         ) r ON r."courseId" = c.id
         LEFT JOIN (
           SELECT "courseId", COUNT(*) AS pending FROM assignment_submissions
            WHERE "courseId" IN (SELECT id FROM mine) AND status = 'submitted'
            GROUP BY "courseId"
         ) p ON p."courseId" = c.id
         LEFT JOIN (
           SELECT "courseId", COUNT(*) AS upcoming FROM live_sessions
            WHERE "courseId" IN (SELECT id FROM mine) AND "cancelledAt" IS NULL
              AND "startsAt" > now()
            GROUP BY "courseId"
         ) l ON l."courseId" = c.id
         LEFT JOIN (
           SELECT q."courseId", COUNT(*) AS unanswered FROM course_questions q
            WHERE q."courseId" IN (SELECT id FROM mine) AND NOT q."isResolved"
              AND NOT EXISTS (SELECT 1 FROM course_answers a
                               WHERE a."questionId" = q.id AND a."isInstructor")
            GROUP BY q."courseId"
         ) q ON q."courseId" = c.id
        WHERE c.id IN (SELECT id FROM mine)
        ORDER BY c."createdAt" DESC`,
      [teacherId],
    );
    const courses = rows.map((r) => ({
      id: r.id,
      title: r.title,
      slug: r.slug,
      status: r.status,
      currency: r.currency,
      students: num(r.students),
      activeLast7Days: num(r.activeLast7Days),
      completed: num(r.completed),
      completionRate: pct(num(r.completed), num(r.students)),
      averageProgress: num(r.averageProgress),
      rating: { average: num(r.ratingAverage), count: num(r.ratingCount) },
      salesLast30Days: num(r.salesLast30Days),
      revenueLast30Days: num(r.revenueLast30Days),
      pendingReviews: num(r.pendingReviews),
      upcomingLiveSessions: num(r.upcomingLiveSessions),
      /** Open questions the instructor hasn't answered yet */
      unansweredQuestions: num(r.unansweredQuestions),
    }));
    const revenue = new Map<string, number>();
    for (const c of courses) {
      revenue.set(
        c.currency as string,
        (revenue.get(c.currency as string) ?? 0) + c.revenueLast30Days,
      );
    }
    const students = courses.reduce((s, c) => s + c.students, 0);
    const completed = courses.reduce((s, c) => s + c.completed, 0);
    return {
      instructorId: teacherId,
      generatedAt: new Date(),
      totals: {
        courses: courses.length,
        students,
        activeLast7Days: courses.reduce((s, c) => s + c.activeLast7Days, 0),
        completionRate: pct(completed, students),
        pendingReviews: courses.reduce((s, c) => s + c.pendingReviews, 0),
        upcomingLiveSessions: courses.reduce(
          (s, c) => s + c.upcomingLiveSessions,
          0,
        ),
        unansweredQuestions: courses.reduce(
          (s, c) => s + c.unansweredQuestions,
          0,
        ),
        revenueLast30Days: [...revenue.entries()].map(([currency, amount]) => ({
          currency,
          amount: Math.round(amount * 100) / 100,
        })),
      },
      courses,
    };
  }
}
