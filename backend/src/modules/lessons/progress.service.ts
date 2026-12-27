import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { CourseCompletedEvent, Events } from 'src/common/events';
import {
  CourseAccess,
  CourseAccessService,
} from '../enrollments/course-access.service';
import {
  AssignmentSubmission,
  SubmissionStatus,
} from '../assignments/entities/assignment-submission.entity';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { QuizAttempt } from '../quizzes/entities/quiz-attempt.entity';
import { LessonProgress } from './entities/lesson-progress.entity';
import { Lesson } from './entities/lesson.entity';
import { LessonType } from './lesson.enums';

/**
 * Progress is tracked per lesson; the course percentage on the enrollment is
 * always derived on the server (completed lessons / lessons in the course).
 */
@Injectable()
export class ProgressService {
  constructor(
    @InjectRepository(LessonProgress)
    private readonly progress: Repository<LessonProgress>,
    @InjectRepository(Lesson) private readonly lessons: Repository<Lesson>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(QuizAttempt)
    private readonly quizAttempts: Repository<QuizAttempt>,
    @InjectRepository(AssignmentSubmission)
    private readonly submissions: Repository<AssignmentSubmission>,
    private readonly access: CourseAccessService,
    private readonly events: EventEmitter2,
    private readonly flags: FeatureFlagsService,
  ) {}

  /** Remember where the student stopped in a video. */
  async savePosition(
    lessonId: string,
    user: AuthUser,
    positionSeconds: number,
  ) {
    const { lesson, enrollment } = await this.enrolledLesson(lessonId, user);

    await this.progress.upsert(
      {
        studentId: user.id,
        lessonId,
        courseId: lesson.courseId,
        lastPositionSeconds: positionSeconds,
      },
      { conflictPaths: ['studentId', 'lessonId'] },
    );
    await this.enrollments.update(enrollment.id, {
      lastLessonId: lessonId,
      lastAccessedAt: new Date(),
    });
    await this.recordSubscriptionUsage(enrollment, lessonId);
    return { lessonId, lastPositionSeconds: positionSeconds };
  }

  /**
   * Marks a lesson (un)completed. Quiz lessons can only be completed by
   * passing the quiz (`viaPassedQuiz` is set by QuizzesService), assignments
   * once the instructor approved a submission.
   */
  async markComplete(
    lessonId: string,
    user: AuthUser,
    completed: boolean,
    options: { viaPassedQuiz?: boolean } = {},
  ) {
    const { lesson, enrollment, access } = await this.enrolledLesson(
      lessonId,
      user,
    );
    if (
      completed &&
      lesson.type === LessonType.QUIZ &&
      !options.viaPassedQuiz
    ) {
      const passed = await this.quizAttempts.exists({
        where: { lessonId, studentId: user.id, passed: true },
      });
      if (!passed) {
        throw new BadRequestException('Pass the quiz to complete this lesson');
      }
    }
    // Without the assignments feature (turned off, or not rolled out to this
    // student) nobody can hand work in: the lesson is completed by hand.
    if (
      completed &&
      lesson.type === LessonType.ASSIGNMENT &&
      (await this.assignmentsReviewable(user, access.course.teacherId))
    ) {
      const approved = await this.submissions.exists({
        where: {
          lessonId,
          studentId: user.id,
          status: SubmissionStatus.PASSED,
        },
      });
      if (!approved) {
        throw new BadRequestException(
          'This assignment is completed once the instructor approves your work',
        );
      }
    }

    await this.progress.upsert(
      {
        studentId: user.id,
        lessonId,
        courseId: lesson.courseId,
        completed,
        completedAt: completed ? new Date() : null,
      },
      { conflictPaths: ['studentId', 'lessonId'] },
    );
    await this.recalculate(enrollment, access.course, lessonId);
    await this.recordSubscriptionUsage(enrollment, lessonId);
    return this.getCourseProgress(lesson.courseId, user);
  }

  /**
   * Completes a lesson for a student when someone else decides it (an
   * instructor approving an assignment). The enrollment is all that counts:
   * access paused by an ended subscription doesn't undo the approval.
   * Returns false when the student isn't enrolled (anymore).
   */
  async completeForStudent(lessonId: string, studentId: string) {
    const lesson = await this.lessons.findOne({
      where: { id: lessonId },
      relations: { course: true },
      select: {
        id: true,
        courseId: true,
        course: { id: true, title: true, teacherId: true },
      },
    });
    if (!lesson?.course) return false;
    const enrollment = await this.enrollments.findOne({
      where: { studentId, courseId: lesson.courseId },
    });
    if (!enrollment) return false;
    await this.progress.upsert(
      {
        studentId,
        lessonId,
        courseId: lesson.courseId,
        completed: true,
        completedAt: new Date(),
      },
      { conflictPaths: ['studentId', 'lessonId'] },
    );
    // Someone else did this: the student's own activity fields stay as they are.
    await this.recalculate(enrollment, lesson.course, lessonId, {
      touch: false,
    });
    await this.recordSubscriptionUsage(enrollment, lessonId);
    return true;
  }

  /**
   * Work can be handed in and reviewed only when the assignments feature is
   * on for both the student and the course's instructor (rollouts can differ).
   */
  private async assignmentsReviewable(
    student: AuthUser,
    teacherId: string | null,
  ) {
    if (!(await this.flags.isEnabled('assignments', student))) return false;
    if (!teacherId) return false;
    const [teacher] = await this.progress.query<{ role: Role }[]>(
      'SELECT role FROM users WHERE id = $1',
      [teacherId],
    );
    return (
      !!teacher &&
      (await this.flags.isEnabled('assignments', {
        id: teacherId,
        role: teacher.role,
      }))
    );
  }

  /**
   * Subscribers' work is recorded against the period that covers now: it is
   * what finished periods are shared by (see EarningsService).
   */
  private async recordSubscriptionUsage(
    enrollment: Enrollment,
    lessonId: string,
  ) {
    if (!enrollment.viaSubscription) return;
    await this.progress.query(
      `INSERT INTO subscription_usage ("periodId", "lessonId", "courseId")
       SELECT p.id, $2, $3 FROM subscription_periods p
        WHERE p."userId" = $1 AND p."refundedAt" IS NULL
          AND p."startsAt" <= now() AND p."endsAt" > now()
        ORDER BY p."startsAt" LIMIT 1
       ON CONFLICT DO NOTHING`,
      [enrollment.studentId, lessonId, enrollment.courseId],
    );
  }

  /** The student's progress in a course, lesson by lesson. */
  async getCourseProgress(courseId: string, user: AuthUser) {
    const access = await this.access.resolve(courseId, user);
    if (!access.enrollment) {
      throw new ForbiddenException('You are not enrolled in this course');
    }
    const enrollment = await this.enrollments.findOneByOrFail({
      id: access.enrollment.id,
    });
    const lessons = await this.progress.find({
      where: { studentId: user.id, courseId },
      select: {
        lessonId: true,
        completed: true,
        completedAt: true,
        lastPositionSeconds: true,
        updatedAt: true,
      },
    });

    // Badges of the curriculum: best quiz result, latest assignment status.
    const [quizzes, assignments] = await Promise.all([
      this.progress.query<
        {
          lessonId: string;
          bestScore: number;
          passed: boolean;
          attempts: number;
        }[]
      >(
        `SELECT "lessonId", MAX(score)::int AS "bestScore",
                bool_or(passed) AS passed, COUNT(*)::int AS attempts
           FROM quiz_attempts
          WHERE "studentId" = $1 AND "courseId" = $2
          GROUP BY "lessonId"`,
        [user.id, courseId],
      ),
      this.progress.query<
        {
          lessonId: string;
          submissionId: string;
          status: string;
          score: number | null;
          attempt: number;
        }[]
      >(
        `SELECT DISTINCT ON ("lessonId") "lessonId", id AS "submissionId",
                status, score, attempt
           FROM assignment_submissions
          WHERE "studentId" = $1 AND "courseId" = $2
          ORDER BY "lessonId", attempt DESC`,
        [user.id, courseId],
      ),
    ]);

    return {
      courseId,
      progressPercent: enrollment.progressPercent,
      completedLessonsCount: enrollment.completedLessonsCount,
      lessonsCount: access.course.lessonsCount,
      completed: enrollment.completed,
      completedAt: enrollment.completedAt,
      lastLessonId: enrollment.lastLessonId,
      lastAccessedAt: enrollment.lastAccessedAt,
      lessons,
      /** Quiz lessons attempted: best score, passed at least once, attempts */
      quizzes,
      /** Assignment lessons submitted: the latest submission's status */
      assignments,
    };
  }

  // ---------------------------------------------------------------------------

  private async enrolledLesson(lessonId: string, user: AuthUser) {
    const lesson = await this.lessons.findOne({
      where: { id: lessonId },
      select: { id: true, courseId: true, type: true },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');

    const access = await this.access.resolve(lesson.courseId, user);
    if (!access.enrollment) {
      throw new ForbiddenException('You are not enrolled in this course');
    }
    return { lesson, enrollment: access.enrollment, access };
  }

  private async recalculate(
    enrollment: Enrollment,
    course: Pick<CourseAccess['course'], 'title' | 'teacherId'>,
    lessonId: string,
    { touch = true }: { touch?: boolean } = {},
  ) {
    const [done, total] = await Promise.all([
      this.progress.count({
        where: {
          studentId: enrollment.studentId,
          courseId: enrollment.courseId,
          completed: true,
        },
      }),
      this.lessons.count({ where: { courseId: enrollment.courseId } }),
    ]);
    const percent = total ? Math.min(100, Math.floor((done * 100) / total)) : 0;
    const justCompleted = percent === 100 && !enrollment.completed;

    await this.enrollments.update(enrollment.id, {
      completedLessonsCount: done,
      progressPercent: percent,
      ...(touch && { lastLessonId: lessonId, lastAccessedAt: new Date() }),
      // "completed" is sticky: adding lessons later doesn't take it away.
      ...(justCompleted && { completed: true, completedAt: new Date() }),
    });

    if (justCompleted) {
      await this.events.emitAsync(Events.COURSE_COMPLETED, {
        courseId: enrollment.courseId,
        courseTitle: course.title,
        teacherId: course.teacherId,
        studentId: enrollment.studentId,
        enrollmentId: enrollment.id,
      } satisfies CourseCompletedEvent);
    }
  }
}
