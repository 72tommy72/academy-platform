import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  CurriculumChangedEvent,
  EnrollmentEvent,
  Events,
  ReviewsChangedEvent,
} from 'src/common/events';
import { CacheService } from 'src/infra/cache/cache.service';

/**
 * Keeps the denormalised counters on `courses` (and progress on `enrollments`)
 * in sync. Each refresh recomputes from the source tables, so it is idempotent
 * and self-healing — never incremented blindly.
 */
@Injectable()
export class CourseStatsService {
  private readonly logger = new Logger(CourseStatsService.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly cache: CacheService,
  ) {}

  @OnEvent(Events.CURRICULUM_CHANGED)
  async onCurriculumChanged({ courseId }: CurriculumChangedEvent) {
    await this.safely('curriculum', courseId, async () => {
      await this.refreshCurriculum(courseId);
      await this.refreshEnrollmentProgress(courseId);
    });
  }

  @OnEvent(Events.ENROLLMENT_CREATED)
  @OnEvent(Events.ENROLLMENT_CANCELLED)
  async onEnrollmentChanged({ courseId }: EnrollmentEvent) {
    await this.safely('students', courseId, () =>
      this.refreshStudents(courseId),
    );
  }

  @OnEvent(Events.REVIEWS_CHANGED)
  async onReviewsChanged({ courseId }: ReviewsChangedEvent) {
    await this.safely('rating', courseId, () => this.refreshRating(courseId));
  }

  async refreshCurriculum(courseId: string) {
    await this.db.query(
      `UPDATE courses SET
         "lessonsCount" = s.cnt,
         "totalDurationSeconds" = s.duration
       FROM (
         SELECT COUNT(*)::int AS cnt, COALESCE(SUM("durationSeconds"), 0)::int AS duration
         FROM lessons WHERE "courseId" = $1
       ) s
       WHERE courses.id = $1`,
      [courseId],
    );
  }

  /** Re-derive every student's percentage (lessons may have been added/removed). */
  async refreshEnrollmentProgress(courseId: string) {
    await this.db.query(
      `UPDATE enrollments e SET
         "completedLessonsCount" = p.done,
         "progressPercent" = CASE WHEN c."lessonsCount" = 0 THEN 0
                                  ELSE LEAST(100, FLOOR(p.done * 100.0 / c."lessonsCount"))::smallint END
       FROM courses c,
            (SELECT e2.id, COUNT(lp.id) FILTER (WHERE lp.completed)::int AS done
               FROM enrollments e2
               LEFT JOIN lesson_progress lp
                 ON lp."studentId" = e2."studentId" AND lp."courseId" = e2."courseId"
              WHERE e2."courseId" = $1
              GROUP BY e2.id) p
       WHERE e.id = p.id AND c.id = $1`,
      [courseId],
    );
  }

  async refreshStudents(courseId: string) {
    await this.db.query(
      `UPDATE courses SET "studentsCount" =
         (SELECT COUNT(*) FROM enrollments WHERE "courseId" = $1)
       WHERE id = $1`,
      [courseId],
    );
  }

  async refreshRating(courseId: string) {
    await this.db.query(
      `UPDATE courses SET
         "ratingAverage" = COALESCE(r.avg, 0),
         "ratingCount" = r.cnt
       FROM (SELECT ROUND(AVG(rating)::numeric, 2) AS avg, COUNT(*)::int AS cnt
               FROM reviews WHERE "courseId" = $1) r
       WHERE courses.id = $1`,
      [courseId],
    );
  }

  private async safely(
    what: string,
    courseId: string,
    fn: () => Promise<void>,
  ) {
    try {
      await fn();
      // Raw SQL bypasses the cache subscriber: the counters shown in the
      // catalog just changed.
      await this.cache.invalidate('catalog');
    } catch (error) {
      this.logger.error(
        `Failed to refresh ${what} stats for course ${courseId}: ${(error as Error).message}`,
      );
    }
  }
}
