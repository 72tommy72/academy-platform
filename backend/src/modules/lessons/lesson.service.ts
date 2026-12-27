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
import {
  CurriculumChangedEvent,
  Events,
  LessonAddedEvent,
} from 'src/common/events';
import {
  AssignmentSubmission,
  SubmissionStatus,
} from '../assignments/entities/assignment-submission.entity';
import { assertCanEditCourse } from '../courses/course-permissions';
import { CourseStatus } from '../courses/course.enums';
import { CourseAccessService } from '../enrollments/course-access.service';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { UploadPurpose } from '../uploads/entities/upload.entity';
import {
  DeliveryType,
  ResourceType,
  StoredFile,
  UploadService,
} from '../uploads/upload.service';
import { CurriculumService } from './curriculum.service';
import { LessonProgress } from './entities/lesson-progress.entity';
import { Lesson } from './entities/lesson.entity';
import { Section } from './entities/section.entity';
import { HlsStatus, LessonType, VideoDelivery } from './lesson.enums';
import {
  AttachVideoDto,
  CreateLessonDto,
  UpdateLessonDto,
} from './dto/lesson.dto';
import { QuizAttempt } from '../quizzes/entities/quiz-attempt.entity';
import { QuizQuestion } from '../quizzes/entities/quiz-question.entity';

const WORDS_PER_MINUTE = 200;

/** Reading time of an article, rounded up to the minute. */
export const estimateReadingSeconds = (text?: string | null) => {
  const words = text?.trim() ? text.trim().split(/\s+/).length : 0;
  return words ? Math.ceil(words / WORDS_PER_MINUTE) * 60 : null;
};

@Injectable()
export class LessonService {
  constructor(
    @InjectRepository(Lesson) private readonly lessons: Repository<Lesson>,
    @InjectRepository(Section) private readonly sections: Repository<Section>,
    @InjectRepository(LessonProgress)
    private readonly progress: Repository<LessonProgress>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(QuizQuestion)
    private readonly quizQuestions: Repository<QuizQuestion>,
    @InjectRepository(QuizAttempt)
    private readonly quizAttempts: Repository<QuizAttempt>,
    @InjectRepository(AssignmentSubmission)
    private readonly submissions: Repository<AssignmentSubmission>,
    private readonly curriculum: CurriculumService,
    private readonly access: CourseAccessService,
    private readonly uploads: UploadService,
    private readonly events: EventEmitter2,
    private readonly flags: FeatureFlagsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Read
  // ---------------------------------------------------------------------------

  /**
   * Full lesson (content, video, resources) for free previews, enrolled
   * students, the course owner and admins — plus previous/next navigation and
   * the viewer's own progress. Opening a lesson updates "continue learning".
   */
  async getOne(id: string, viewer?: AuthUser) {
    const lesson = await this.lessons.findOne({ where: { id } });
    if (!lesson) throw new NotFoundException('Lesson not found');

    const access = await this.access.resolve(lesson.courseId, viewer);
    if (!lesson.isFreePreview && !access.hasFullAccess) {
      throw new ForbiddenException(
        'Enroll in this course to access this lesson',
      );
    }

    const [resources, orderedIds, progress] = await Promise.all([
      this.uploads.listLessonResources(id),
      this.curriculum.orderedLessonIds(lesson.courseId),
      access.enrollment
        ? this.progress.findOne({
            where: { studentId: viewer!.id, lessonId: id },
            select: {
              completed: true,
              completedAt: true,
              lastPositionSeconds: true,
            },
          })
        : null,
    ]);

    if (access.enrollment) {
      await this.enrollments.update(access.enrollment.id, {
        lastLessonId: id,
        lastAccessedAt: new Date(),
      });
    }

    const index = orderedIds.indexOf(id);
    const { videoUrl: _stored, publicId: _publicId, ...publicLesson } = lesson;
    return {
      ...publicLesson,
      ...this.playback(lesson),
      quiz:
        lesson.type === LessonType.QUIZ
          ? await this.quizForViewer(lesson, viewer, !!access.enrollment)
          : null,
      assignment:
        lesson.type === LessonType.ASSIGNMENT
          ? await this.assignmentForViewer(
              lesson,
              viewer,
              !!access.enrollment,
              access.canManage,
            )
          : null,
      resources,
      navigation: {
        previousLessonId: index > 0 ? orderedIds[index - 1] : null,
        nextLessonId:
          index >= 0 && index < orderedIds.length - 1
            ? orderedIds[index + 1]
            : null,
      },
      progress: access.enrollment
        ? {
            completed: progress?.completed ?? false,
            completedAt: progress?.completedAt ?? null,
            lastPositionSeconds: progress?.lastPositionSeconds ?? 0,
          }
        : null,
    };
  }

  /**
   * Signed playback URLs, generated per request (never the stored URL). The
   * HLS playlist only once Cloudinary has prepared it: play the MP4 before.
   */
  private playback(lesson: Lesson) {
    if (!lesson.publicId) return { videoUrl: null, hlsUrl: null };
    const urls = this.uploads.videoUrls(
      lesson.publicId,
      lesson.videoDelivery as DeliveryType,
    );
    const hlsPlayable =
      lesson.hlsStatus === null || lesson.hlsStatus === HlsStatus.READY;
    return { ...urls, hlsUrl: hlsPlayable ? urls.hlsUrl : null };
  }

  /** Questions without the answers, plus the viewer's best result. */
  private async quizForViewer(
    lesson: Lesson,
    viewer: AuthUser | undefined,
    enrolled: boolean,
  ) {
    const questions = await this.quizQuestions.find({
      where: { lessonId: lesson.id },
      select: {
        id: true,
        prompt: true,
        options: true,
        multiple: true,
        order: true,
      },
      order: { order: 'ASC' },
    });
    const attempts =
      viewer && enrolled
        ? await this.quizAttempts.find({
            where: { lessonId: lesson.id, studentId: viewer.id },
            select: { score: true, passed: true },
          })
        : [];
    return {
      passingScore: lesson.passingScore ?? 70,
      questions,
      attemptsCount: attempts.length,
      bestScore: attempts.length
        ? Math.max(...attempts.map((a) => a.score))
        : null,
      passed: attempts.some((a) => a.passed),
    };
  }

  /**
   * Students: where their work stands (details at
   * /lessons/:id/submissions/mine). Instructors: how many wait for review.
   */
  private async assignmentForViewer(
    lesson: Lesson,
    viewer: AuthUser | undefined,
    enrolled: boolean,
    canManage: boolean,
  ) {
    if (canManage) {
      return {
        pendingReviews: await this.submissions.count({
          where: { lessonId: lesson.id, status: SubmissionStatus.SUBMITTED },
        }),
      };
    }
    if (!viewer || !enrolled) return { status: null, attempts: 0 };
    const latest = await this.submissions.findOne({
      where: { lessonId: lesson.id, studentId: viewer.id },
      select: { id: true, status: true, attempt: true },
      order: { attempt: 'DESC' },
    });
    return {
      status: latest?.status ?? 'not_submitted',
      attempts: latest?.attempt ?? 0,
    };
  }

  // ---------------------------------------------------------------------------
  // Write (course owner or admin)
  // ---------------------------------------------------------------------------

  async create(
    sectionId: string,
    dto: CreateLessonDto,
    user: AuthUser,
    video?: Express.Multer.File,
  ) {
    const section = await this.curriculum.sectionForEdit(sectionId, user);
    const type = dto.type ?? LessonType.VIDEO;
    if (type === LessonType.ASSIGNMENT) {
      await this.flags.assertEnabled('assignments', user);
    }
    if (video && type !== LessonType.VIDEO) {
      throw new BadRequestException('Only video lessons can have a video');
    }

    const order = dto.order ?? (await this.nextOrder(sectionId));
    const stored = video
      ? await this.storeVideo(video, section.courseId, user.id)
      : null;

    let lesson: Lesson;
    try {
      lesson = await this.lessons.save(
        this.lessons.create({
          courseId: section.courseId,
          sectionId,
          title: dto.title,
          type,
          content: dto.content || null,
          isFreePreview: dto.isFreePreview ?? false,
          order,
          videoUrl: stored?.url ?? null,
          publicId: stored?.publicId ?? null,
          ...(stored && {
            videoDelivery: stored.deliveryType as VideoDelivery,
            hlsStatus: HlsStatus.PROCESSING,
          }),
          passingScore: type === LessonType.QUIZ ? 70 : null,
          durationSeconds:
            type === LessonType.ARTICLE
              ? estimateReadingSeconds(dto.content)
              : stored?.duration
                ? Math.round(stored.duration)
                : null,
        }),
      );
    } catch (error) {
      // Don't leave an orphan video on Cloudinary if the DB write failed.
      if (stored)
        await this.uploads.destroy(
          stored.publicId,
          'video',
          stored.deliveryType,
        );
      throw error;
    }
    if (stored) await this.uploads.linkToLesson(stored.publicId, lesson.id);

    await this.curriculumChanged(section.courseId);
    if (section.course.status === CourseStatus.PUBLISHED) {
      await this.events.emitAsync(Events.LESSON_ADDED, {
        courseId: section.courseId,
        courseTitle: section.course.title,
        teacherId: section.course.teacherId,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
      } satisfies LessonAddedEvent);
    }
    return lesson;
  }

  async update(
    id: string,
    dto: UpdateLessonDto,
    user: AuthUser,
    video?: Express.Multer.File,
  ) {
    const lesson = await this.getForWrite(id, user);
    if (video && lesson.type !== LessonType.VIDEO) {
      throw new BadRequestException('Only video lessons can have a video');
    }

    if (dto.sectionId && dto.sectionId !== lesson.sectionId) {
      const target = await this.sections.findOne({
        where: { id: dto.sectionId },
        select: { id: true, courseId: true },
      });
      if (!target || target.courseId !== lesson.courseId) {
        throw new BadRequestException(
          'Target section belongs to another course',
        );
      }
      lesson.sectionId = target.id;
      lesson.order = dto.order ?? (await this.nextOrder(target.id));
    }

    const oldPublicId = lesson.publicId;
    const oldDelivery = lesson.videoDelivery as DeliveryType;
    const stored = video
      ? await this.storeVideo(video, lesson.courseId, user.id)
      : null;

    if (dto.title !== undefined) lesson.title = dto.title;
    if (dto.isFreePreview !== undefined)
      lesson.isFreePreview = dto.isFreePreview;
    if (dto.order !== undefined) lesson.order = dto.order;
    if (dto.content !== undefined) {
      lesson.content = dto.content || null;
      if (lesson.type === LessonType.ARTICLE) {
        lesson.durationSeconds = estimateReadingSeconds(lesson.content);
      }
    }

    if (stored) {
      lesson.videoUrl = stored.url;
      lesson.publicId = stored.publicId;
      lesson.videoDelivery = stored.deliveryType as VideoDelivery;
      lesson.hlsStatus = HlsStatus.PROCESSING;
      lesson.hlsCheckedAt = null; // a new video: check it from scratch
      lesson.durationSeconds = stored.duration
        ? Math.round(stored.duration)
        : null;
    } else if (dto.removeVideo) {
      lesson.videoUrl = null;
      lesson.publicId = null;
      lesson.hlsStatus = null;
      lesson.durationSeconds = null;
    }

    const { course: _course, ...saved } = await this.lessons.save(lesson);
    if (stored) await this.uploads.linkToLesson(stored.publicId, lesson.id);

    // The old video is only removed once the new state is safely stored.
    if (oldPublicId && oldPublicId !== saved.publicId) {
      await this.uploads.destroy(oldPublicId, 'video', oldDelivery);
    }
    await this.curriculumChanged(lesson.courseId);
    return saved;
  }

  // ----- Direct video upload (browser -> Cloudinary) -----

  /** Signed parameters to upload this lesson's video straight to storage. */
  async directVideoUpload(id: string, user: AuthUser) {
    const lesson = await this.getForWrite(id, user);
    this.assertVideoLesson(lesson);
    return this.uploads.directVideoUpload(lesson.courseId, lesson.id);
  }

  /** Makes a directly uploaded video the lesson's video (replacing the old one). */
  async attachVideo(id: string, dto: AttachVideoDto, user: AuthUser) {
    const lesson = await this.getForWrite(id, user);
    this.assertVideoLesson(lesson);
    const { course: _course, ...current } = lesson;
    if (lesson.publicId === dto.publicId) return current; // already attached

    if (
      !dto.publicId.startsWith(
        this.uploads.lessonVideoPrefix(lesson.courseId, lesson.id),
      )
    ) {
      throw new BadRequestException(
        'This video was not uploaded for this lesson',
      );
    }
    const stored = await this.uploads.registerDirectVideo(dto.publicId, {
      uploadedById: user.id,
      lessonId: lesson.id,
      originalName: dto.originalName,
    });

    const oldPublicId = lesson.publicId;
    const oldDelivery = lesson.videoDelivery as DeliveryType;
    lesson.videoUrl = stored.url;
    lesson.publicId = stored.publicId;
    lesson.videoDelivery = stored.deliveryType as VideoDelivery;
    lesson.hlsStatus = HlsStatus.PROCESSING;
    lesson.hlsCheckedAt = null; // a new video: check it from scratch
    lesson.durationSeconds = stored.duration
      ? Math.round(stored.duration)
      : null;
    const { course: _saved, ...saved } = await this.lessons.save(lesson);

    if (oldPublicId && oldPublicId !== saved.publicId) {
      await this.uploads.destroy(oldPublicId, 'video', oldDelivery);
    }
    await this.curriculumChanged(lesson.courseId);
    return saved;
  }

  async delete(id: string, user: AuthUser) {
    const lesson = await this.getForWrite(id, user);
    const files = await this.uploads.filesForLesson(id); // before FK is nulled

    await this.lessons.remove(lesson);

    const known = new Set(files.map((f) => f.publicId));
    await this.uploads.destroyMany([
      ...files,
      ...(lesson.publicId && !known.has(lesson.publicId)
        ? [
            {
              publicId: lesson.publicId,
              resourceType: 'video',
              deliveryType: lesson.videoDelivery,
            },
          ]
        : []),
    ]);
    await this.curriculumChanged(lesson.courseId);
    return { message: 'Lesson deleted successfully', id };
  }

  // ----- Resources (downloadable files) -----

  async addResource(id: string, file: Express.Multer.File, user: AuthUser) {
    if (!file) {
      throw new BadRequestException('A file is required (field name: "file")');
    }
    const lesson = await this.getForWrite(id, user);
    await this.uploads.upload(file, `lessons/${lesson.courseId}/resources`, {
      uploadedById: user.id,
      lessonId: id,
      purpose: UploadPurpose.LESSON_RESOURCE,
    });
    return this.uploads.listLessonResources(id);
  }

  async removeResource(id: string, resourceId: string, user: AuthUser) {
    await this.getForWrite(id, user);
    const resource = await this.uploads.findLessonResource(id, resourceId);
    if (!resource) throw new NotFoundException('Resource not found');
    await this.uploads.destroy(
      resource.publicId,
      resource.resourceType as ResourceType,
    );
    return { message: 'Resource deleted', id: resourceId };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async getForWrite(id: string, user: AuthUser) {
    const lesson = await this.lessons.findOne({
      where: { id },
      relations: { course: true },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    assertCanEditCourse(lesson.course, user);
    return lesson;
  }

  private assertVideoLesson(lesson: Lesson) {
    if (lesson.type !== LessonType.VIDEO) {
      throw new BadRequestException('Only video lessons can have a video');
    }
  }

  private curriculumChanged(courseId: string) {
    return this.events.emitAsync(Events.CURRICULUM_CHANGED, {
      courseId,
    } satisfies CurriculumChangedEvent);
  }

  private async nextOrder(sectionId: string) {
    const row = await this.lessons
      .createQueryBuilder('lesson')
      .select('MAX(lesson.order)', 'max')
      .where('lesson.sectionId = :sectionId', { sectionId })
      .getRawOne<{ max: number | null }>();
    return row?.max === null || row?.max === undefined
      ? 0
      : Number(row.max) + 1;
  }

  private storeVideo(
    file: Express.Multer.File,
    courseId: string,
    userId: string,
  ): Promise<StoredFile> {
    return this.uploads.upload(file, `lessons/${courseId}`, {
      uploadedById: userId,
      purpose: UploadPurpose.LESSON_VIDEO,
    });
  }
}
