import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import {
  DataSource,
  In,
  IsNull,
  LessThan,
  Not,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import {
  CourseApprovedEvent,
  CoursePurgingEvent,
  CourseRejectedEvent,
  CourseSubmittedEvent,
  Events,
} from 'src/common/events';
import { Locale } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translator';
import { assertOwnerOrAdmin, isAdmin } from 'src/common/ownership';
import { toSlug } from 'src/common/slug';
import {
  paginate,
  PaginationQueryDto,
  toSkipTake,
} from 'src/common/pagination';
import { CacheService, cacheKey } from 'src/infra/cache/cache.service';
import { JobsService } from 'src/infra/jobs/jobs.service';
import { toPrefixTsQuery } from 'src/common/search';
import { Category } from '../categories/entities/category.entity';
import {
  CourseAccess,
  CourseAccessService,
} from '../enrollments/course-access.service';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { WishlistItem } from '../commerce/entities/wishlist-item.entity';
import { Lesson } from '../lessons/entities/lesson.entity';
import { QuizQuestion } from '../quizzes/entities/quiz-question.entity';
import { CurriculumService } from '../lessons/curriculum.service';
import { LessonType } from '../lessons/lesson.enums';
import { UploadService } from '../uploads/upload.service';
import { User } from '../users/entities/user.entity';
import { CourseSort, CourseStatus, PriceFilter } from './course.enums';
import { Course } from './entities/course.entity';
import {
  CreateCourseDto,
  ListCoursesQuery,
  ListMyCoursesQuery,
  UpdateCourseDto,
} from './dto/course.dto';

const EDITABLE_BY_OWNER = [
  CourseStatus.DRAFT,
  CourseStatus.REJECTED,
  CourseStatus.PUBLISHED,
  CourseStatus.ARCHIVED,
];

/** One rule of the publishing checklist. */
export interface ChecklistItem {
  key:
    | 'description'
    | 'category'
    | 'lessons'
    | 'lesson_video'
    | 'lesson_content'
    | 'assignment_instructions'
    | 'quiz_questions';
  ok: boolean;
  message: string;
  /** The lesson to fix (lesson-level items) */
  lessonId?: string;
}

/** The course's promo video, while its lesson is still a free-preview video. */
function promoOf(
  lessonId: string | null,
  curriculum: {
    lessons: {
      id: string;
      title: string;
      type: LessonType;
      isFreePreview: boolean;
      durationSeconds: number | null;
    }[];
  }[],
) {
  if (!lessonId) return null;
  const lesson = curriculum
    .flatMap((section) => section.lessons)
    .find((l) => l.id === lessonId);
  return lesson && lesson.type === LessonType.VIDEO && lesson.isFreePreview
    ? {
        lessonId: lesson.id,
        title: lesson.title,
        durationSeconds: lesson.durationSeconds,
      }
    : null;
}

@Injectable()
export class CourseService implements OnModuleInit {
  private readonly logger = new Logger(CourseService.name);
  constructor(
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Lesson) private readonly lessons: Repository<Lesson>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(QuizQuestion)
    private readonly quizQuestions: Repository<QuizQuestion>,
    @InjectRepository(WishlistItem)
    private readonly wishlist: Repository<WishlistItem>,
    private readonly access: CourseAccessService,
    private readonly curriculum: CurriculumService,
    private readonly uploads: UploadService,
    private readonly events: EventEmitter2,
    private readonly jobs: JobsService,
    private readonly config: ConfigService,
    private readonly cache: CacheService,
    @InjectDataSource() private readonly db: DataSource,
  ) {}

  onModuleInit() {
    this.jobs.every('courses.purge-deleted', 24 * 3600_000, async () => {
      await this.purgeDeleted();
    });
  }

  // ---------------------------------------------------------------------------
  // Catalog
  // ---------------------------------------------------------------------------

  /** Only public fields of the related category and teacher are selected. */
  private baseQuery(): SelectQueryBuilder<Course> {
    return this.courses
      .createQueryBuilder('course')
      .leftJoin('course.category', 'category')
      .addSelect(['category.id', 'category.name', 'category.nameAr'])
      .leftJoin('course.teacher', 'teacher')
      .addSelect([
        'teacher.id',
        'teacher.userName',
        'teacher.bio',
        'teacher.avatar',
      ]);
  }

  private applyFilters(
    qb: SelectQueryBuilder<Course>,
    query: ListCoursesQuery,
  ) {
    if (query.categoryId)
      qb.andWhere('course.categoryId = :categoryId', {
        categoryId: query.categoryId,
      });
    if (query.teacherId)
      qb.andWhere('course.teacherId = :teacherId', {
        teacherId: query.teacherId,
      });
    if (query.level)
      qb.andWhere('course.level = :level', { level: query.level });
    if (query.language)
      qb.andWhere('course.language = :language', { language: query.language });
    if (query.price === PriceFilter.FREE) qb.andWhere('course.price = 0');
    if (query.price === PriceFilter.PAID) qb.andWhere('course.price > 0');
    if (query.includedInSubscription !== undefined)
      qb.andWhere('course.includedInSubscription = :inSub', {
        inSub: query.includedInSubscription,
      });
    if (query.minRating !== undefined)
      qb.andWhere('course.ratingAverage >= :minRating', {
        minRating: query.minRating,
      });
    const tsQuery = query.search ? toPrefixTsQuery(query.search) : null;
    if (query.search && !tsQuery) {
      qb.andWhere('1 = 0'); // nothing searchable in the input
    }
    if (tsQuery) {
      qb.andWhere(`course."searchVector" @@ to_tsquery('simple', :tsQuery)`, {
        tsQuery,
      });
    }

    const sort =
      query.sort ?? (tsQuery ? CourseSort.RELEVANCE : CourseSort.NEWEST);
    if (sort === CourseSort.RELEVANCE && tsQuery) {
      qb.addSelect(
        `ts_rank(course."searchVector", to_tsquery('simple', :tsQuery))`,
        'rank',
      ).orderBy('rank', 'DESC');
    } else {
      const sorts: Record<
        Exclude<CourseSort, CourseSort.RELEVANCE>,
        [string, 'ASC' | 'DESC']
      > = {
        [CourseSort.NEWEST]: ['course.publishedAt', 'DESC'],
        [CourseSort.POPULAR]: ['course.studentsCount', 'DESC'],
        [CourseSort.RATING]: ['course.ratingAverage', 'DESC'],
        [CourseSort.PRICE_ASC]: ['course.price', 'ASC'],
        [CourseSort.PRICE_DESC]: ['course.price', 'DESC'],
        [CourseSort.SUBMITTED]: ['course.submittedAt', 'ASC'],
      };
      const [column, direction] =
        sorts[sort === CourseSort.RELEVANCE ? CourseSort.NEWEST : sort];
      qb.orderBy(column, direction, 'NULLS LAST');
    }
    qb.addOrderBy('course.createdAt', 'DESC');
    return qb;
  }

  /** Public catalog: published courses. Admins may filter by any status. */
  async findAll(query: ListCoursesQuery, viewer?: AuthUser) {
    const status =
      isAdmin(viewer) && query.status ? query.status : CourseStatus.PUBLISHED;
    // The public catalog is the same for every non-admin: cache it.
    if (status === CourseStatus.PUBLISHED && !isAdmin(viewer)) {
      return this.cache.wrap('catalog', cacheKey('courses', query), () =>
        this.searchCatalog(query, status),
      );
    }
    return this.searchCatalog(query, status);
  }

  private async searchCatalog(query: ListCoursesQuery, status: CourseStatus) {
    const qb = this.applyFilters(
      this.baseQuery().where('course.status = :status', { status }),
      query,
    );
    // Joins are many-to-one (no duplicated rows), so plain OFFSET/LIMIT is safe
    // and keeps ORDER BY on the computed rank working.
    const { skip, take } = toSkipTake(query);
    const [data, total] = await qb.offset(skip).limit(take).getManyAndCount();
    return paginate(data, total, query);
  }

  /** The logged-in instructor's courses, every status. */
  async findMine(teacherId: string, query: ListMyCoursesQuery) {
    const qb = this.applyFilters(
      this.baseQuery().where('course.teacherId = :teacherId', { teacherId }),
      query,
    );
    if (query.status)
      qb.andWhere('course.status = :status', { status: query.status });
    const { skip, take } = toSkipTake(query);
    const [data, total] = await qb.offset(skip).limit(take).getManyAndCount();
    return paginate(data, total, query);
  }

  /**
   * Course page by id or slug: details, curriculum outline and what the
   * viewer can do with it.
   */
  async findOnePublic(idOrSlug: string, viewer?: AuthUser) {
    // Anonymous visitors all see the same page: cache it.
    const publicPage = () =>
      this.cache.wrap('catalog', `course:${idOrSlug}`, () =>
        this.loadPublic(idOrSlug),
      );
    if (!viewer) return publicPage();

    // Signed in: the same cached page, plus what depends on the viewer
    // (lock flags, enrollment, wishlist). Owners, admins and courses the
    // public can't see (drafts, archived) are computed in full.
    if (isAdmin(viewer)) return this.loadPublic(idOrSlug, viewer);
    const page = await publicPage().catch((error: unknown) => {
      if (error instanceof NotFoundException) return null;
      throw error;
    });
    if (!page || page.teacherId === viewer.id) {
      return this.loadPublic(idOrSlug, viewer);
    }
    const [access, inWishlist] = await Promise.all([
      this.access.resolve(page.id, viewer),
      this.wishlist.exists({
        where: { userId: viewer.id, courseId: page.id },
      }),
    ]);
    if (access.canManage) return this.loadPublic(idOrSlug, viewer);
    return {
      ...page,
      curriculum: access.hasFullAccess
        ? page.curriculum.map((section) => ({
            ...section,
            lessons: section.lessons.map((lesson) => ({
              ...lesson,
              locked: false,
            })),
          }))
        : page.curriculum,
      viewer: this.viewerOf(access, inWishlist),
    };
  }

  private viewerOf(access: CourseAccess, inWishlist: boolean) {
    return {
      canManage: access.canManage,
      enrolled: !!access.enrollment,
      progressPercent: access.enrollment?.progressPercent ?? null,
      inWishlist,
      /** Enrolled through the subscription (access lasts while it does) */
      viaSubscription: !!access.enrollment?.viaSubscription,
      /** Enrolled through a subscription that ended: renew to continue */
      subscriptionExpired: access.subscriptionExpired,
    };
  }

  private async loadPublic(idOrSlug: string, viewer?: AuthUser) {
    const course = await this.baseQuery()
      .where(isUUID(idOrSlug) ? 'course.id = :key' : 'course.slug = :key', {
        key: idOrSlug,
      })
      .getOne();
    if (!course) throw new NotFoundException('Course not found');

    const access = await this.access.resolve(course.id, viewer); // 404 when not visible
    const [curriculum, inWishlist] = await Promise.all([
      this.curriculum.getOutline(course.id, access),
      viewer
        ? this.wishlist.exists({
            where: { userId: viewer.id, courseId: course.id },
          })
        : false,
    ]);

    return {
      ...course,
      promo: promoOf(course.promoLessonId, curriculum),
      curriculum,
      viewer: this.viewerOf(access, inWishlist),
    };
  }

  /**
   * Courses to show under a course page: bought together with it (by its
   * recent students), then popular ones of its category. Signed in, courses
   * the viewer already has are left out.
   */
  async related(idOrSlug: string, limit = 8, viewer?: AuthUser) {
    const course = await this.courses.findOne({
      where: isUUID(idOrSlug) ? { id: idOrSlug } : { slug: idOrSlug },
      select: { id: true, status: true, categoryId: true },
    });
    if (!course || course.status !== CourseStatus.PUBLISHED) {
      throw new NotFoundException('Course not found');
    }
    const candidates = await this.cache.wrap(
      'catalog',
      `related:${course.id}`,
      () => this.relatedCandidates(course.id, course.categoryId),
    );
    let owned = new Set<string>();
    if (viewer && candidates.length) {
      const rows = await this.enrollments.find({
        where: {
          studentId: viewer.id,
          courseId: In(candidates.map((c) => c.course.id)),
        },
        select: { courseId: true },
      });
      owned = new Set(rows.map((r) => r.courseId));
    }
    return candidates
      .filter(
        (c) => !owned.has(c.course.id) && c.course.teacherId !== viewer?.id,
      )
      .slice(0, limit)
      .map((c) => ({ ...c.course, relatedBecause: c.because }));
  }

  /** Published courses as catalog cards, in the order of `ids` (others left out). */
  async cards(ids: string[]) {
    if (!ids.length) return [];
    const found = await this.baseQuery()
      .where('course.id IN (:...ids)', { ids })
      .andWhere('course.status = :status', { status: CourseStatus.PUBLISHED })
      .getMany();
    const byId = new Map(found.map((c) => [c.id, c]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  private async relatedCandidates(courseId: string, categoryId: string | null) {
    const MAX = 20;
    const MIN_TOGETHER = 3;
    // Other courses of its latest 2,000 students (bounded work on big courses)
    const together = await this.db.query<{ courseId: string }[]>(
      `WITH buyers AS (
         SELECT "studentId" FROM enrollments
          WHERE "courseId" = $1 ORDER BY "enrolledAt" DESC LIMIT 2000
       )
       SELECT e."courseId"
         FROM enrollments e
         JOIN buyers b ON b."studentId" = e."studentId"
         JOIN courses c ON c.id = e."courseId"
        WHERE e."courseId" <> $1 AND c.status = 'published' AND c."deletedAt" IS NULL
        GROUP BY e."courseId"
       -- A few students at least: never reveals what one person took
       HAVING COUNT(*) >= $3
        ORDER BY COUNT(*) DESC, e."courseId"
        LIMIT $2`,
      [courseId, MAX, MIN_TOGETHER],
    );
    const ids = together.map((r) => r.courseId);
    const sameCategory =
      categoryId && ids.length < MAX
        ? await this.courses.find({
            where: {
              categoryId,
              status: CourseStatus.PUBLISHED,
              id: Not(In([courseId, ...ids])),
            },
            select: { id: true },
            order: { studentsCount: 'DESC', ratingAverage: 'DESC', id: 'ASC' },
            take: MAX - ids.length,
          })
        : [];
    const because = new Map<string, 'bought_together' | 'same_category'>([
      ...ids.map((id) => [id, 'bought_together'] as const),
      ...sameCategory.map((c) => [c.id, 'same_category'] as const),
    ]);
    if (!because.size) return [];
    const cards = await this.baseQuery()
      .where('course.id IN (:...ids)', { ids: [...because.keys()] })
      .getMany();
    const byId = new Map(cards.map((c) => [c.id, c]));
    return [...because.entries()].flatMap(([id, why]) => {
      const card = byId.get(id);
      return card ? [{ course: card, because: why }] : [];
    });
  }

  async getOrFail(id: string) {
    const course = await this.courses.findOne({ where: { id } });
    if (!course) throw new NotFoundException('Course not found');
    return course;
  }

  // ---------------------------------------------------------------------------
  // Authoring
  // ---------------------------------------------------------------------------

  async create(dto: CreateCourseDto, user: AuthUser) {
    await this.ensureCategory(dto.categoryId);

    let teacherId = user.id;
    if (dto.teacherId && dto.teacherId !== user.id) {
      if (!isAdmin(user))
        throw new BadRequestException('teacherId can only be set by an admin');
      await this.ensureInstructor(dto.teacherId);
      teacherId = dto.teacherId;
    }

    const course = await this.courses.save(
      this.courses.create({
        title: dto.title,
        slug: await this.generateSlug(dto.title),
        subtitle: dto.subtitle || null,
        description: dto.description || null,
        thumbnail: dto.thumbnail ?? null,
        categoryId: dto.categoryId,
        level: dto.level,
        language: dto.language,
        price: dto.price ?? 0,
        compareAtPrice: this.compareAtPrice(dto.compareAtPrice, dto.price ?? 0),
        currency: dto.currency?.toUpperCase(),
        requirements: dto.requirements ?? [],
        outcomes: dto.outcomes ?? [],
        includedInSubscription: dto.includedInSubscription ?? false,
        teacherId,
        status: CourseStatus.DRAFT,
      }),
    );
    return this.loadPublic(course.id, user);
  }

  async update(id: string, dto: UpdateCourseDto, user: AuthUser) {
    const course = await this.getOrFail(id);
    assertOwnerOrAdmin(
      user,
      course.teacherId,
      'You can only edit your own courses',
    );
    if (!isAdmin(user) && !EDITABLE_BY_OWNER.includes(course.status)) {
      throw new ConflictException(
        'The course is under review and cannot be edited right now',
      );
    }

    if (dto.categoryId) await this.ensureCategory(dto.categoryId);
    if (dto.promoLessonId) await this.ensurePromoLesson(id, dto.promoLessonId);
    if (dto.teacherId && dto.teacherId !== course.teacherId) {
      if (!isAdmin(user))
        throw new BadRequestException(
          'teacherId can only be changed by an admin',
        );
      await this.ensureInstructor(dto.teacherId);
    }

    // A new price at or above the old "was" price ends the sale.
    const price = dto.price ?? course.price;
    const compareAtPrice =
      dto.compareAtPrice !== undefined
        ? this.compareAtPrice(dto.compareAtPrice, price)
        : course.compareAtPrice !== null && course.compareAtPrice <= price
          ? null
          : undefined;

    await this.courses.update(id, {
      ...(compareAtPrice !== undefined && { compareAtPrice }),
      ...(dto.title !== undefined && { title: dto.title }), // slug stays stable
      ...(dto.subtitle !== undefined && { subtitle: dto.subtitle || null }),
      ...(dto.description !== undefined && {
        description: dto.description || null,
      }),
      ...(dto.thumbnail !== undefined && { thumbnail: dto.thumbnail }),
      ...(dto.categoryId !== undefined && { categoryId: dto.categoryId }),
      ...(dto.level !== undefined && { level: dto.level }),
      ...(dto.language !== undefined && { language: dto.language }),
      ...(dto.price !== undefined && { price: dto.price }),
      ...(dto.currency !== undefined && {
        currency: dto.currency.toUpperCase(),
      }),
      ...(dto.requirements !== undefined && { requirements: dto.requirements }),
      ...(dto.outcomes !== undefined && { outcomes: dto.outcomes }),
      ...(dto.includedInSubscription !== undefined && {
        includedInSubscription: dto.includedInSubscription,
      }),
      ...(dto.promoLessonId !== undefined && {
        promoLessonId: dto.promoLessonId,
      }),
      ...(dto.teacherId !== undefined &&
        isAdmin(user) && { teacherId: dto.teacherId }),
    });
    return this.loadPublic(id, user);
  }

  /** The promo video is a free-preview video lesson of the course (anyone can play it). */
  private async ensurePromoLesson(courseId: string, lessonId: string) {
    const lesson = await this.lessons.findOne({
      where: { id: lessonId, courseId },
      select: { id: true, type: true, isFreePreview: true, videoUrl: true },
    });
    if (
      !lesson ||
      lesson.type !== LessonType.VIDEO ||
      !lesson.isFreePreview ||
      !lesson.videoUrl
    ) {
      throw new BadRequestException(
        'The promo video must be a free-preview video lesson of this course',
      );
    }
  }

  /** A "was" price must be above the price it is compared with. */
  private compareAtPrice(value: number | null | undefined, price: number) {
    if (value === undefined || value === null) return null;
    if (value <= price) {
      throw new BadRequestException(
        'compareAtPrice must be higher than the price',
      );
    }
    return value;
  }

  /** Owners can't delete a course students are enrolled in (archive it instead). */
  async delete(id: string, user: AuthUser) {
    const course = await this.getOrFail(id);
    assertOwnerOrAdmin(
      user,
      course.teacherId,
      'You can only delete your own courses',
    );

    const hasStudents = await this.enrollments.exists({
      where: { courseId: id },
    });
    if (hasStudents && !isAdmin(user)) {
      throw new ConflictException(
        'Students are enrolled in this course — archive it instead of deleting it',
      );
    }

    // Soft delete: out of every list and page at once, files kept so an admin
    // can recover it; purged for good after COURSE_PURGE_DAYS.
    await this.courses.softDelete(id);
    return { message: 'Course deleted successfully', id };
  }

  // ---------------------------------------------------------------------------
  // Review workflow
  // ---------------------------------------------------------------------------

  /** Instructor sends a draft / rejected course to the admins for review. */
  // ---------------------------------------------------------------------------
  // Deleted courses (admin)
  // ---------------------------------------------------------------------------

  /** Admin: deleted courses, their instructor and when they'll be purged. */
  async findDeleted(query: PaginationQueryDto) {
    const [data, total] = await this.courses.findAndCount({
      withDeleted: true,
      where: { deletedAt: Not(IsNull()) },
      relations: { teacher: true },
      select: {
        id: true,
        title: true,
        slug: true,
        status: true,
        teacherId: true,
        studentsCount: true,
        deletedAt: true,
        teacher: { id: true, userName: true, email: true, avatar: true },
      },
      order: { deletedAt: 'DESC' },
      ...toSkipTake(query),
    });
    const days = this.purgeDays;
    return paginate(
      data.map((course) => ({
        ...course,
        /** Hard-deleted (with its files) after this date */
        purgeAt: new Date(course.deletedAt!.getTime() + days * 86_400_000),
      })),
      total,
      query,
    );
  }

  async recover(id: string) {
    const course = await this.courses.findOne({
      where: { id },
      withDeleted: true,
      select: { id: true, deletedAt: true },
    });
    if (!course?.deletedAt) {
      throw new NotFoundException('Deleted course not found');
    }
    await this.courses.restore(id);
    return this.getOrFail(id);
  }

  /** Hard-deletes courses deleted more than COURSE_PURGE_DAYS ago, and their files. */
  async purgeDeleted(olderThanDays = this.purgeDays) {
    const expired = await this.courses.find({
      withDeleted: true,
      where: {
        deletedAt: LessThan(new Date(Date.now() - olderThanDays * 86_400_000)),
      },
      select: { id: true },
    });
    for (const { id } of expired) {
      const lessons = await this.lessons.find({
        where: { courseId: id },
        select: { id: true, publicId: true, videoDelivery: true },
      });
      // Collect files before the lessons are gone (uploads.lessonId is SET NULL).
      const files = await this.uploads.filesForLessons(
        lessons.map((l) => l.id),
      );
      await this.events.emitAsync(Events.COURSE_PURGING, {
        courseId: id,
      } satisfies CoursePurgingEvent);
      await this.courses.delete(id); // sections/lessons/enrollments/reviews cascade
      const known = new Set(files.map((f) => f.publicId));
      await this.uploads.destroyMany([
        ...files,
        ...lessons
          .filter((l) => l.publicId && !known.has(l.publicId))
          .map((l) => ({
            publicId: l.publicId!,
            resourceType: 'video',
            deliveryType: l.videoDelivery,
          })),
      ]);
    }
    if (expired.length) {
      this.logger.log(`Purged ${expired.length} deleted course(s)`);
    }
    return expired.length;
  }

  private get purgeDays() {
    return this.config.get<number>('COURSE_PURGE_DAYS', 30);
  }

  async submitForReview(id: string, user: AuthUser) {
    const course = await this.getOrFail(id);
    assertOwnerOrAdmin(
      user,
      course.teacherId,
      'You can only submit your own courses',
    );
    this.assertNotTakenDown(course, user);
    this.assertStatus(
      course,
      [CourseStatus.DRAFT, CourseStatus.REJECTED],
      'submitted',
    );

    const problems = await this.findPublishingProblems(course);
    if (problems.length) {
      throw new UnprocessableEntityException({
        message: problems,
        error: 'Course is not ready for review',
      });
    }

    await this.courses.update(id, {
      status: CourseStatus.PENDING_REVIEW,
      submittedAt: new Date(),
    });
    await this.events.emitAsync(Events.COURSE_SUBMITTED, {
      courseId: id,
      courseTitle: course.title,
      teacherId: course.teacherId,
    } satisfies CourseSubmittedEvent);
    return this.getOrFail(id);
  }

  /** Admin publishes a course waiting for review. */
  async approve(id: string) {
    const course = await this.getOrFail(id);
    this.assertStatus(course, [CourseStatus.PENDING_REVIEW], 'approved');

    await this.courses.update(id, {
      status: CourseStatus.PUBLISHED,
      reviewNote: null,
      publishedAt: course.publishedAt ?? new Date(),
    });
    await this.events.emitAsync(Events.COURSE_APPROVED, {
      courseId: id,
      courseTitle: course.title,
      teacherId: course.teacherId,
    } satisfies CourseApprovedEvent);
    return this.getOrFail(id);
  }

  /** Admin sends a course back to its instructor with a reason. */
  async reject(id: string, reason: string) {
    const course = await this.getOrFail(id);
    this.assertStatus(course, [CourseStatus.PENDING_REVIEW], 'rejected');

    await this.courses.update(id, {
      status: CourseStatus.REJECTED,
      reviewNote: reason,
    });
    await this.events.emitAsync(Events.COURSE_REJECTED, {
      courseId: id,
      courseTitle: course.title,
      teacherId: course.teacherId,
      reason,
    } satisfies CourseRejectedEvent);
    return this.getOrFail(id);
  }

  /** Hide a published course from the catalog (enrolled students keep access). */
  async archive(id: string, user: AuthUser) {
    const course = await this.getOrFail(id);
    assertOwnerOrAdmin(
      user,
      course.teacherId,
      'You can only archive your own courses',
    );
    this.assertStatus(course, [CourseStatus.PUBLISHED], 'archived');
    await this.courses.update(id, { status: CourseStatus.ARCHIVED });
    return this.getOrFail(id);
  }

  /** Put an archived course back in the catalog (it was already approved). */
  async restore(id: string, user: AuthUser) {
    const course = await this.getOrFail(id);
    assertOwnerOrAdmin(
      user,
      course.teacherId,
      'You can only restore your own courses',
    );
    this.assertNotTakenDown(course, user);
    this.assertStatus(course, [CourseStatus.ARCHIVED], 'restored');
    // An admin restoring a taken-down course lifts the takedown.
    await this.courses.update(id, {
      status: CourseStatus.PUBLISHED,
      takenDownAt: null,
      takedownReason: null,
    });
    return this.getOrFail(id);
  }

  /**
   * Moderation: pulls a course out of the catalog (students keep access) and
   * locks it there until an admin restores it. Works from any status.
   */
  async takeDown(id: string, reason: string) {
    const course = await this.getOrFail(id);
    await this.courses.update(id, {
      status: CourseStatus.ARCHIVED,
      takenDownAt: course.takenDownAt ?? new Date(),
      takedownReason: reason,
    });
    return this.getOrFail(id);
  }

  private assertNotTakenDown(course: Course, user: AuthUser) {
    if (course.takenDownAt && !isAdmin(user)) {
      throw new ForbiddenException(
        'This course was taken down by the moderation team and can only be restored by an admin',
      );
    }
  }

  /** Everything that must be true before a course can be reviewed. */
  /**
   * Every rule a course must meet before it can be submitted for review,
   * each one checked (lesson-level items only when they fail).
   */
  private async publishingChecklist(course: Course) {
    const items: ChecklistItem[] = [];
    items.push({
      key: 'description',
      ok: !!course.description && course.description.length >= 50,
      message: 'Add a description of at least 50 characters',
    });
    items.push({
      key: 'category',
      ok: !!course.categoryId,
      message: 'Choose a category',
    });

    const lessons = await this.lessons.find({
      where: { courseId: course.id },
      select: {
        id: true,
        title: true,
        type: true,
        videoUrl: true,
        content: true,
      },
    });
    items.push({
      key: 'lessons',
      ok: lessons.length > 0,
      message: 'Add at least one lesson',
    });
    for (const lesson of lessons) {
      if (lesson.type === LessonType.VIDEO && !lesson.videoUrl) {
        items.push({
          key: 'lesson_video',
          ok: false,
          lessonId: lesson.id,
          message: `Lesson "${lesson.title}" has no video`,
        });
      }
      if (lesson.type === LessonType.ARTICLE && !lesson.content) {
        items.push({
          key: 'lesson_content',
          ok: false,
          lessonId: lesson.id,
          message: `Lesson "${lesson.title}" has no content`,
        });
      }
      if (lesson.type === LessonType.ASSIGNMENT && !lesson.content) {
        items.push({
          key: 'assignment_instructions',
          ok: false,
          lessonId: lesson.id,
          message: `Assignment "${lesson.title}" has no instructions`,
        });
      }
    }
    const quizzes = lessons.filter((l) => l.type === LessonType.QUIZ);
    if (quizzes.length) {
      const withQuestions = new Set(
        (
          await this.quizQuestions
            .createQueryBuilder('q')
            .select('DISTINCT q.lessonId', 'lessonId')
            .where('q.lessonId IN (:...ids)', { ids: quizzes.map((q) => q.id) })
            .getRawMany<{ lessonId: string }>()
        ).map((r) => r.lessonId),
      );
      for (const quiz of quizzes) {
        if (!withQuestions.has(quiz.id)) {
          items.push({
            key: 'quiz_questions',
            ok: false,
            lessonId: quiz.id,
            message: `Quiz "${quiz.title}" has no questions`,
          });
        }
      }
    }
    return items;
  }

  private async findPublishingProblems(course: Course) {
    return (await this.publishingChecklist(course))
      .filter((item) => !item.ok)
      .map((item) => item.message);
  }

  /**
   * [Owner] What's left before the course can be submitted for review (the
   * same rules as POST /courses/:id/submit), in the reader's language.
   */
  async checklist(id: string, user: AuthUser, locale: Locale) {
    const course = await this.getOrFail(id);
    assertOwnerOrAdmin(
      user,
      course.teacherId,
      'You can only manage your own courses',
    );
    const items = await this.publishingChecklist(course);
    const ready = items.every((item) => item.ok);
    return {
      status: course.status,
      ready,
      /** Ready, and in a status that can be submitted (draft or rejected) */
      canSubmit:
        ready &&
        !course.takenDownAt &&
        [CourseStatus.DRAFT, CourseStatus.REJECTED].includes(course.status),
      reviewNote: course.reviewNote,
      items: items.map((item) => ({
        ...item,
        message: translate(item.message, locale),
      })),
    };
  }

  private assertStatus(
    course: Course,
    allowed: CourseStatus[],
    action: string,
  ) {
    if (!allowed.includes(course.status)) {
      throw new ConflictException(
        `A ${course.status.replace('_', ' ')} course cannot be ${action}`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /** "NestJS in Depth" -> "nestjs-in-depth-3f9a1c" (the suffix keeps it unique). */
  private async generateSlug(title: string) {
    const base = toSlug(title) || 'course';
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug = `${base}-${randomBytes(3).toString('hex')}`;
      if (!(await this.courses.exists({ where: { slug } }))) return slug;
    }
    return `${base}-${randomBytes(8).toString('hex')}`;
  }

  private async ensureCategory(id: string) {
    if (!(await this.categories.exists({ where: { id } }))) {
      throw new NotFoundException('Category not found');
    }
  }

  private async ensureInstructor(id: string) {
    const teacher = await this.users.findOne({
      where: { id },
      select: { id: true, role: true },
    });
    if (!teacher) throw new NotFoundException('Teacher not found');
    if (teacher.role !== Role.INSTRUCTOR && teacher.role !== Role.ADMIN) {
      throw new BadRequestException('Selected user is not an instructor');
    }
  }
}
