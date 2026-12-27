import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { isOwnerOrAdmin } from 'src/common/ownership';
import { Course } from '../courses/entities/course.entity';
import { CourseStatus } from '../courses/course.enums';
import { Enrollment } from './entities/enrollment.entity';

export type CourseSummary = Pick<
  Course,
  | 'id'
  | 'title'
  | 'status'
  | 'teacherId'
  | 'price'
  | 'currency'
  | 'lessonsCount'
  | 'includedInSubscription'
>;

export interface CourseAccess {
  course: CourseSummary;
  /** Course owner or admin */
  canManage: boolean;
  enrollment: Enrollment | null;
  /** Can open every lesson (owner, admin or enrolled student) */
  hasFullAccess: boolean;
  /** Enrolled through a subscription that has ended: access paused until renewed */
  subscriptionExpired: boolean;
}

/**
 * Single source of truth for "who can see what" on a course:
 *  - published: everyone can see the page; lessons need enrollment (or free preview)
 *  - archived: hidden from the catalog, still available to enrolled students
 *  - draft / pending_review / rejected: owner and admins only
 * Invisible courses answer 404 (not 403) so their existence isn't leaked.
 */
@Injectable()
export class CourseAccessService {
  constructor(
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
  ) {}

  async resolve(courseId: string, viewer?: AuthUser): Promise<CourseAccess> {
    const course = await this.courses.findOne({
      where: { id: courseId },
      select: {
        id: true,
        title: true,
        status: true,
        teacherId: true,
        price: true,
        currency: true,
        lessonsCount: true,
        includedInSubscription: true,
      },
    });
    if (!course) throw new NotFoundException('Course not found');

    const canManage = isOwnerOrAdmin(viewer, course.teacherId);
    let enrollment = viewer
      ? await this.enrollments.findOne({
          where: { studentId: viewer.id, courseId },
        })
      : null;
    // A subscription enrollment gives access while the subscription lasts.
    let subscriptionExpired = false;
    if (
      viewer &&
      enrollment?.viaSubscription &&
      !(await this.hasActiveSubscription(viewer.id))
    ) {
      subscriptionExpired = true;
      enrollment = null;
    }

    const visible =
      canManage ||
      course.status === CourseStatus.PUBLISHED ||
      (course.status === CourseStatus.ARCHIVED && !!enrollment);
    if (!visible) throw new NotFoundException('Course not found');

    return {
      course,
      canManage,
      enrollment,
      hasFullAccess: canManage || !!enrollment,
      subscriptionExpired,
    };
  }

  /** A paid, not refunded subscription period covers now. */
  async hasActiveSubscription(userId: string): Promise<boolean> {
    const rows = await this.enrollments.query<unknown[]>(
      `SELECT 1 FROM subscription_periods
        WHERE "userId" = $1 AND "refundedAt" IS NULL
          AND "startsAt" <= now() AND "endsAt" > now()
        LIMIT 1`,
      [userId],
    );
    return rows.length > 0;
  }
}
