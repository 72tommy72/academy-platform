import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, QueryFailedError, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { isAdmin } from 'src/common/ownership';
import { paginate, toSkipTake } from 'src/common/pagination';
import { CourseAccessService } from '../enrollments/course-access.service';
import { Lesson } from '../lessons/entities/lesson.entity';
import { LessonType } from '../lessons/lesson.enums';
import { ProgressService } from '../lessons/progress.service';
import { NotificationService } from '../notifications/notification.service';
import { RealtimeEvents, RealtimeService } from '../realtime/realtime.service';
import { UploadPurpose } from '../uploads/entities/upload.entity';
import { userSummary } from '../uploads/image-urls';
import { ResourceType, UploadService } from '../uploads/upload.service';
import {
  ListSubmissionsQuery,
  ReviewSubmissionDto,
  SubmitAssignmentDto,
} from './dto/assignment.dto';
import {
  AssignmentSubmission,
  SubmissionStatus,
} from './entities/assignment-submission.entity';

const isUniqueViolation = (error: unknown) =>
  error instanceof QueryFailedError &&
  (error as QueryFailedError & { driverError?: { code?: string } }).driverError
    ?.code === '23505';

/**
 * Assignment lessons: students hand in their work (text, a link, a file in
 * private storage); the course instructor approves it — completing the
 * lesson — or sends it back with feedback for a new version.
 */
@Injectable()
export class AssignmentsService {
  constructor(
    @InjectRepository(AssignmentSubmission)
    private readonly submissions: Repository<AssignmentSubmission>,
    @InjectRepository(Lesson) private readonly lessons: Repository<Lesson>,
    private readonly access: CourseAccessService,
    private readonly progress: ProgressService,
    private readonly uploads: UploadService,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeService,
  ) {}

  // ---------------------------------------------------------------------------
  // Students
  // ---------------------------------------------------------------------------

  async submit(
    lessonId: string,
    dto: SubmitAssignmentDto,
    user: AuthUser,
    file?: Express.Multer.File,
  ) {
    const lesson = await this.assignmentLesson(lessonId);
    const access = await this.access.resolve(lesson.courseId, user);
    if (!access.enrollment) {
      throw new ForbiddenException(
        access.subscriptionExpired
          ? 'Your subscription has ended: renew it to hand in this assignment'
          : 'Enroll in the course to hand in this assignment',
      );
    }
    const text = dto.text?.trim() || null;
    const link = dto.link || null;
    if (!text && !link && !file) {
      throw new BadRequestException(
        'Add your work: a text, a link or a file (field name: "file")',
      );
    }

    const latest = await this.submissions.findOne({
      where: { lessonId, studentId: user.id },
      order: { attempt: 'DESC' },
    });
    if (latest?.status === SubmissionStatus.PASSED) {
      throw new BadRequestException('This assignment is already approved');
    }
    const pending = new ConflictException(
      'Your previous version is waiting for review: withdraw it to hand in a new one',
    );
    if (latest?.status === SubmissionStatus.SUBMITTED) throw pending;

    const stored = file
      ? await this.uploads.upload(
          file,
          `assignments/${lesson.courseId}/${lessonId}`,
          {
            uploadedById: user.id,
            lessonId,
            purpose: UploadPurpose.ASSIGNMENT_SUBMISSION,
            private: true,
          },
        )
      : null;
    let saved: AssignmentSubmission;
    try {
      saved = await this.submissions.save(
        this.submissions.create({
          lessonId,
          courseId: lesson.courseId,
          studentId: user.id,
          attempt: (latest?.attempt ?? 0) + 1,
          text,
          link,
          fileId: stored?.uploadId ?? null,
        }),
      );
    } catch (error) {
      // Never keep a file nobody points to.
      if (stored) {
        await this.uploads.destroy(
          stored.publicId,
          stored.resourceType,
          stored.deliveryType,
        );
      }
      if (isUniqueViolation(error)) throw pending;
      throw error;
    }

    await this.notifications.notify(
      access.course.teacherId,
      'New assignment submission',
      `A student handed in "${lesson.title}" of "${access.course.title}".`,
      {
        type: 'assignment_submission',
        submissionId: saved.id,
        lessonId,
        courseId: lesson.courseId,
      },
    );
    this.realtime.toUser(
      access.course.teacherId,
      RealtimeEvents.ASSIGNMENT_SUBMITTED,
      {
        submissionId: saved.id,
        lessonId,
        courseId: lesson.courseId,
        attempt: saved.attempt,
      },
    );
    return this.findOne(saved.id, user);
  }

  /** Take back a version that hasn't been reviewed yet (to hand in a better one). */
  async withdraw(id: string, user: AuthUser) {
    const submission = await this.submissions.findOne({
      where: { id },
      relations: { file: true },
    });
    if (!submission || submission.studentId !== user.id) {
      throw new NotFoundException('Submission not found');
    }
    if (submission.status !== SubmissionStatus.SUBMITTED) {
      throw new BadRequestException(
        'Only a submission waiting for review can be withdrawn',
      );
    }
    const removed = await this.submissions.delete({
      id,
      status: SubmissionStatus.SUBMITTED,
    });
    if (!removed.affected) {
      throw new BadRequestException(
        'Only a submission waiting for review can be withdrawn',
      );
    }
    if (submission.file) {
      await this.uploads.destroy(
        submission.file.publicId,
        submission.file.resourceType as ResourceType,
      );
    }
    return { message: 'Submission withdrawn', id };
  }

  /** My versions of an assignment, newest first, and where I stand. */
  async mine(lessonId: string, user: AuthUser) {
    const lesson = await this.assignmentLesson(lessonId);
    const access = await this.access.resolve(lesson.courseId, user);
    if (!access.enrollment && !access.canManage) {
      throw new ForbiddenException(
        'Enroll in the course to hand in this assignment',
      );
    }
    const versions = await this.submissions.find({
      where: { lessonId, studentId: user.id },
      relations: { file: true },
      order: { attempt: 'DESC' },
    });
    const latest = versions[0];
    return {
      lessonId,
      status: latest?.status ?? 'not_submitted',
      /** A new version can be handed in now */
      canSubmit:
        !!access.enrollment &&
        (!latest || latest.status === SubmissionStatus.NEEDS_REVISION),
      submissions: await Promise.all(
        versions.map((s) => this.present(s, false)),
      ),
    };
  }

  // ---------------------------------------------------------------------------
  // Instructors
  // ---------------------------------------------------------------------------

  /**
   * Submissions of my courses (admins: every course): the review queue with
   * `status=submitted`, oldest first.
   */
  async list(user: AuthUser, query: ListSubmissionsQuery) {
    const qb = this.submissions
      .createQueryBuilder('s')
      .innerJoin('s.course', 'c')
      .innerJoin('s.lesson', 'l')
      .leftJoin('s.student', 'u')
      .leftJoinAndSelect('s.file', 'f')
      .addSelect([
        'c.id',
        'c.title',
        'l.id',
        'l.title',
        'u.id',
        'u.userName',
        'u.avatar',
      ]);
    if (!isAdmin(user)) {
      qb.andWhere('c.teacherId = :me', { me: user.id });
    }
    if (query.courseId) {
      qb.andWhere('s.courseId = :courseId', { courseId: query.courseId });
    }
    if (query.lessonId) {
      qb.andWhere('s.lessonId = :lessonId', { lessonId: query.lessonId });
    }
    if (query.studentId) {
      qb.andWhere('s.studentId = :studentId', { studentId: query.studentId });
    }
    if (query.status) {
      qb.andWhere('s.status = :status', { status: query.status });
    }
    qb.orderBy(
      's.createdAt',
      query.status === SubmissionStatus.SUBMITTED ? 'ASC' : 'DESC',
    );
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await qb.skip(skip).take(take).getManyAndCount();
    return paginate(
      await Promise.all(rows.map((s) => this.present(s, true))),
      total,
      query,
    );
  }

  /** The student who handed it in, or the course's instructor / an admin. */
  async findOne(id: string, user: AuthUser) {
    const submission = await this.submissions.findOne({
      where: { id },
      relations: { file: true, lesson: true, course: true, student: true },
    });
    if (!submission) throw new NotFoundException('Submission not found');
    if (submission.studentId === user.id) {
      return this.present(submission, false);
    }
    const access = await this.access
      .resolve(submission.courseId, user)
      .catch(() => null);
    if (!access?.canManage) throw new NotFoundException('Submission not found');
    // The reviewer sees the student's earlier versions of this assignment too.
    const history = await this.submissions.find({
      where: {
        lessonId: submission.lessonId,
        studentId: submission.studentId,
        id: Not(submission.id),
      },
      relations: { file: true, student: true },
      order: { attempt: 'DESC' },
    });
    return {
      ...(await this.present(submission, true)),
      otherVersions: await Promise.all(
        history.map((s) => this.present(s, true)),
      ),
    };
  }

  /** Approve (completes the lesson) or ask for a revision, with feedback. */
  async review(id: string, dto: ReviewSubmissionDto, user: AuthUser) {
    const submission = await this.submissions.findOne({
      where: { id },
      relations: { lesson: true },
    });
    if (!submission) throw new NotFoundException('Submission not found');
    const access = await this.access
      .resolve(submission.courseId, user)
      .catch(() => null);
    if (!access?.canManage) {
      throw new ForbiddenException(
        'Only the course instructor can review its assignments',
      );
    }
    const feedback = dto.feedback?.trim() || null;
    if (dto.status === SubmissionStatus.NEEDS_REVISION && !feedback) {
      throw new BadRequestException(
        'Tell the student what to change (feedback)',
      );
    }
    const claimed = await this.submissions.update(
      { id, status: SubmissionStatus.SUBMITTED },
      {
        status: dto.status,
        score: dto.score ?? null,
        feedback,
        reviewedById: user.id,
        reviewedAt: new Date(),
      },
    );
    if (!claimed.affected) {
      throw new BadRequestException('This submission was already reviewed');
    }

    const lessonTitle = submission.lesson.title;
    const link = {
      type: 'assignment_submission',
      submissionId: id,
      lessonId: submission.lessonId,
      courseId: submission.courseId,
    };
    if (dto.status === SubmissionStatus.PASSED) {
      await this.progress.completeForStudent(
        submission.lessonId,
        submission.studentId,
      );
      await this.notifications.notify(
        submission.studentId,
        'Assignment approved',
        `Your work for "${lessonTitle}" was approved.`,
        link,
      );
    } else {
      await this.notifications.notify(
        submission.studentId,
        'Assignment needs changes',
        `Your work for "${lessonTitle}" needs changes: read the feedback and hand in a new version.`,
        link,
      );
    }
    this.realtime.toUser(
      submission.studentId,
      RealtimeEvents.ASSIGNMENT_REVIEWED,
      {
        submissionId: id,
        lessonId: submission.lessonId,
        courseId: submission.courseId,
        status: dto.status,
      },
    );
    return this.findOne(id, user);
  }

  // ---------------------------------------------------------------------------

  private async assignmentLesson(lessonId: string) {
    const lesson = await this.lessons.findOne({
      where: { id: lessonId },
      select: { id: true, title: true, type: true, courseId: true },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    if (lesson.type !== LessonType.ASSIGNMENT) {
      throw new BadRequestException('This lesson is not an assignment');
    }
    return lesson;
  }

  private async present(submission: AssignmentSubmission, manager: boolean) {
    const file = submission.file;
    return {
      id: submission.id,
      lessonId: submission.lessonId,
      courseId: submission.courseId,
      attempt: submission.attempt,
      status: submission.status,
      text: submission.text,
      link: submission.link,
      file: file
        ? {
            id: file.id,
            name: file.originalName,
            mimeType: file.mimeType,
            size: file.size === null ? null : Number(file.size),
            /** Signed, short-lived where the storage allows it: fetch it when needed */
            url: await this.uploads.privateFileUrl(file),
          }
        : null,
      score: submission.score,
      feedback: submission.feedback,
      reviewedAt: submission.reviewedAt,
      createdAt: submission.createdAt,
      updatedAt: submission.updatedAt,
      ...(submission.lesson && {
        lesson: { id: submission.lesson.id, title: submission.lesson.title },
      }),
      ...(submission.course && {
        course: { id: submission.course.id, title: submission.course.title },
      }),
      ...(manager && {
        student: submission.student ? userSummary(submission.student) : null,
        reviewedById: submission.reviewedById,
      }),
    };
  }
}
