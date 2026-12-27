import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { CourseAccessService } from './course-access.service';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository, SelectQueryBuilder } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { EnrollmentEvent, Events } from 'src/common/events';
import { assertOwnerOrAdmin, isAdmin } from 'src/common/ownership';
import {
  paginate,
  PaginationQueryDto,
  toSkipTake,
} from 'src/common/pagination';
import { Course } from '../courses/entities/course.entity';
import { CourseStatus } from '../courses/course.enums';
import { Enrollment } from './entities/enrollment.entity';
import { Certificate } from '../certificates/entities/certificate.entity';
import {
  ListEnrollmentsQuery,
  ListMyEnrollmentsQuery,
} from './dto/enrollment.dto';

@Injectable()
export class EnrollmentService {
  constructor(
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    private readonly events: EventEmitter2,
    private readonly access: CourseAccessService,
    private readonly flags: FeatureFlagsService,
  ) {}

  private baseQuery(): SelectQueryBuilder<Enrollment> {
    return this.enrollments
      .createQueryBuilder('enrollment')
      .leftJoin('enrollment.course', 'course')
      .addSelect([
        'course.id',
        'course.title',
        'course.slug',
        'course.thumbnail',
        'course.teacherId',
        'course.lessonsCount',
        'course.status',
      ])
      .leftJoin('enrollment.student', 'student')
      .addSelect(['student.id', 'student.userName', 'student.avatar']);
  }

  /**
   * Self-enrollment: free courses, and courses included in the subscription
   * for subscribers. Paid courses otherwise go through checkout.
   */
  async enroll(user: AuthUser, courseId: string) {
    const course = await this.courses.findOne({ where: { id: courseId } });
    if (!course || course.status !== CourseStatus.PUBLISHED) {
      throw new NotFoundException('Course not found');
    }
    let viaSubscription = false;
    if (course.price > 0) {
      viaSubscription =
        course.includedInSubscription &&
        (await this.flags.isEnabled('subscriptions', user)) &&
        (await this.access.hasActiveSubscription(user.id));
      if (!viaSubscription) {
        throw new HttpException(
          'This course must be purchased before enrolling',
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
    }
    const enrollment = await this.grantAccess(user.id, course, {
      viaSubscription,
    });
    return this.findOne(enrollment.id, user);
  }

  /**
   * Creates the enrollment and fires the domain event.
   * Used by free enrollment and by paid orders.
   */
  async grantAccess(
    studentId: string,
    course: Pick<Course, 'id' | 'title' | 'teacherId'>,
    options: { viaSubscription?: boolean } = {},
  ) {
    if (course.teacherId === studentId) {
      throw new BadRequestException('You cannot enroll in your own course');
    }
    if (await this.isEnrolled(studentId, course.id)) {
      throw new ConflictException('You are already enrolled in this course');
    }

    const enrollment = await this.enrollments.save(
      this.enrollments.create({
        studentId,
        courseId: course.id,
        viaSubscription: options.viaSubscription ?? false,
      }),
    );
    await this.events.emitAsync(Events.ENROLLMENT_CREATED, {
      courseId: course.id,
      courseTitle: course.title,
      teacherId: course.teacherId,
      studentId,
      enrollmentId: enrollment.id,
    } satisfies EnrollmentEvent);
    return enrollment;
  }

  /**
   * Idempotent version of grantAccess for purchases: returns the existing
   * enrollment, and never fails for a course the buyer happens to own.
   */
  async ensureAccess(
    studentId: string,
    course: Pick<Course, 'id' | 'title' | 'teacherId'>,
  ) {
    const existing = await this.enrollments.findOne({
      where: { studentId, courseId: course.id },
    });
    if (existing?.viaSubscription) {
      // Bought after enrolling through the subscription: owned for good now.
      await this.enrollments.update(existing.id, { viaSubscription: false });
      return { ...existing, viaSubscription: false };
    }
    if (existing || course.teacherId === studentId) return existing;
    try {
      return await this.grantAccess(studentId, course);
    } catch (error) {
      // Another request enrolled the student in the meantime: that's fine.
      const conflict =
        error instanceof ConflictException ||
        (error instanceof QueryFailedError &&
          (error as QueryFailedError & { driverError?: { code?: string } })
            .driverError?.code === '23505');
      if (!conflict) throw error;
      return this.enrollments.findOne({
        where: { studentId, courseId: course.id },
      });
    }
  }

  /** Removes access (refunds). Returns whether an enrollment was removed. */
  async revokeAccess(
    studentId: string,
    course: Pick<Course, 'id' | 'title' | 'teacherId'>,
  ) {
    const enrollment = await this.enrollments.findOne({
      where: { studentId, courseId: course.id },
    });
    if (!enrollment) return false;
    await this.enrollments.remove(enrollment);
    await this.events.emitAsync(Events.ENROLLMENT_CANCELLED, {
      courseId: course.id,
      courseTitle: course.title,
      teacherId: course.teacherId,
      studentId,
      enrollmentId: enrollment.id,
    } satisfies EnrollmentEvent);
    return true;
  }

  /**
   * A refunded purchase of a course the student had through their
   * subscription: back to subscription access (paused if it ended).
   */
  async backToSubscription(studentId: string, courseId: string) {
    await this.enrollments.update(
      { studentId, courseId },
      { viaSubscription: true },
    );
  }

  isEnrolled(studentId: string, courseId: string) {
    return this.enrollments.exists({ where: { studentId, courseId } });
  }

  /** "My learning": most recently studied first. */
  /**
   * "My learning": each course with the lesson to continue from, the
   * certificate once completed, and whether access is paused (enrolled
   * through a subscription that has ended; progress is kept).
   */
  async findMine(userId: string, query: ListMyEnrollmentsQuery) {
    const { skip, take } = toSkipTake(query);
    const qb = this.baseQuery()
      .leftJoin('enrollment.lastLesson', 'lastLesson')
      .addSelect(['lastLesson.id', 'lastLesson.title', 'lastLesson.type'])
      .leftJoinAndMapOne(
        'enrollment.certificate',
        Certificate,
        'certificate',
        'certificate.userId = enrollment.studentId AND certificate.courseId = enrollment.courseId',
      )
      .where('enrollment.studentId = :userId', { userId })
      .andWhere('course.id IS NOT NULL'); // deleted courses disappear from "my learning"
    if (query.status) {
      qb.andWhere('enrollment.completed = :completed', {
        completed: query.status === 'completed',
      });
    }
    // Every join is many-to-one (one row per enrollment): plain OFFSET /
    // LIMIT, without TypeORM's extra DISTINCT query for skip / take.
    const [rows, total] = await qb
      .orderBy('enrollment.lastAccessedAt', 'DESC', 'NULLS LAST')
      .addOrderBy('enrollment.enrolledAt', 'DESC')
      .addOrderBy('enrollment.id', 'ASC')
      .offset(skip)
      .limit(take)
      .getManyAndCount();
    const subscribed = rows.some((e) => e.viaSubscription)
      ? await this.access.hasActiveSubscription(userId)
      : true;
    const data = rows.map((enrollment) => {
      const { certificate } = enrollment as Enrollment & {
        certificate?: Certificate | null;
      };
      return {
        ...enrollment,
        certificate: certificate
          ? { id: certificate.id, code: certificate.code }
          : null,
        /** Enrolled through a subscription that ended: renew to continue */
        accessPaused: enrollment.viaSubscription && !subscribed,
      };
    });
    return paginate(data, total, query);
  }

  /** Admin: every enrollment (optionally for one course). */
  async findAll(query: ListEnrollmentsQuery) {
    const qb = this.baseQuery().orderBy('enrollment.enrolledAt', 'DESC');
    if (query.courseId)
      qb.where('enrollment.courseId = :courseId', { courseId: query.courseId });
    const { skip, take } = toSkipTake(query);
    const [data, total] = await qb.skip(skip).take(take).getManyAndCount();
    return paginate(data, total, query);
  }

  /** Students of a course with their progress — for its instructor or an admin. */
  async findByCourse(
    courseId: string,
    user: AuthUser,
    query: PaginationQueryDto,
  ) {
    const course = await this.courses.findOne({
      where: { id: courseId },
      select: { id: true, teacherId: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    assertOwnerOrAdmin(
      user,
      course.teacherId,
      'Only the course instructor can see its students',
    );

    const { skip, take } = toSkipTake(query);
    const [data, total] = await this.baseQuery()
      .where('enrollment.courseId = :courseId', { courseId })
      .orderBy('enrollment.enrolledAt', 'DESC')
      .skip(skip)
      .take(take)
      .getManyAndCount();
    return paginate(data, total, query);
  }

  /** Visible to the student, the course instructor, or an admin. */
  async findOne(id: string, user: AuthUser) {
    const enrollment = await this.baseQuery()
      .where('enrollment.id = :id', { id })
      .getOne();
    const allowed =
      enrollment &&
      (isAdmin(user) ||
        enrollment.studentId === user.id ||
        enrollment.course?.teacherId === user.id);
    if (!allowed) throw new NotFoundException('Enrollment not found');
    return enrollment;
  }

  /** The student un-enrolls (or an admin removes the enrollment). */
  async remove(id: string, user: AuthUser) {
    const enrollment = await this.enrollments.findOne({
      where: { id },
      relations: { course: true },
      withDeleted: true, // the course may be deleted: leaving it is still allowed
    });
    if (!enrollment) throw new NotFoundException('Enrollment not found');
    assertOwnerOrAdmin(
      user,
      enrollment.studentId,
      'You can only cancel your own enrollment',
    );
    await this.enrollments.remove(enrollment);
    await this.events.emitAsync(Events.ENROLLMENT_CANCELLED, {
      courseId: enrollment.courseId,
      courseTitle: enrollment.course.title,
      teacherId: enrollment.course.teacherId,
      studentId: enrollment.studentId,
      enrollmentId: id,
    } satisfies EnrollmentEvent);
    return { message: 'Enrollment cancelled', id };
  }
}
