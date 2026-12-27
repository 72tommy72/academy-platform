import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import {
  Events,
  ReviewCreatedEvent,
  ReviewRepliedEvent,
  ReviewsChangedEvent,
} from 'src/common/events';
import { assertOwnerOrAdmin, isAdmin } from 'src/common/ownership';
import {
  paginate,
  PaginationQueryDto,
  toSkipTake,
} from 'src/common/pagination';
import { Course } from '../courses/entities/course.entity';
import { EnrollmentService } from '../enrollments/enrollment.service';
import { CourseStatus } from '../courses/course.enums';
import { Review } from './entities/review.entity';
import {
  CreateReviewDto,
  ListCourseReviewsQuery,
  ReplyToReviewDto,
  UpdateReviewDto,
} from './dto/review.dto';

@Injectable()
export class ReviewService {
  constructor(
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    private readonly enrollments: EnrollmentService,
    private readonly events: EventEmitter2,
  ) {}

  /** Only the reviewer's public fields are exposed. */
  private baseQuery(): SelectQueryBuilder<Review> {
    return this.reviews
      .createQueryBuilder('review')
      .leftJoin('review.student', 'student')
      .addSelect(['student.id', 'student.userName', 'student.avatar']);
  }

  async create(user: AuthUser, dto: CreateReviewDto) {
    const course = await this.courses.findOne({
      where: { id: dto.courseId },
      select: { id: true, title: true, teacherId: true, status: true },
    });
    if (!course || course.status !== CourseStatus.PUBLISHED)
      throw new NotFoundException('Course not found');
    if (!(await this.enrollments.isEnrolled(user.id, dto.courseId))) {
      throw new ForbiddenException(
        'Only enrolled students can review this course',
      );
    }
    if (
      await this.reviews.exists({
        where: { studentId: user.id, courseId: dto.courseId },
      })
    ) {
      throw new ConflictException('You have already reviewed this course');
    }

    const review = await this.reviews.save(
      this.reviews.create({
        studentId: user.id,
        courseId: dto.courseId,
        rating: dto.rating,
        comment: dto.comment || null,
      }),
    );
    await this.events.emitAsync(Events.REVIEW_CREATED, {
      courseId: course.id,
      courseTitle: course.title,
      teacherId: course.teacherId,
      rating: dto.rating,
    } satisfies ReviewCreatedEvent);
    await this.reviewsChanged(course.id);
    return this.findById(review.id);
  }

  /** Public list for a course + rating summary. Empty list (not 404) when there are none. */
  /**
   * A course's reviews, newest first, with the average, the 5-to-1 star
   * breakdown and (signed in) the viewer's own review to edit or delete.
   */
  async findByCourse(
    courseId: string,
    query: ListCourseReviewsQuery,
    viewer?: AuthUser,
  ) {
    const { skip, take } = toSkipTake(query);
    const list = this.baseQuery()
      .where('review.courseId = :courseId', { courseId })
      .orderBy('review.createdAt', 'DESC')
      .addOrderBy('review.id', 'DESC')
      // One reviewer per row: plain OFFSET / LIMIT.
      .offset(skip)
      .limit(take);
    if (query.unreplied) list.andWhere('review.instructorReply IS NULL');
    const [[data, total], stars, mine, average] = await Promise.all([
      list.getManyAndCount(),
      this.reviews
        .createQueryBuilder('review')
        .select('review.rating', 'rating')
        .addSelect('COUNT(*)::int', 'count')
        .where('review.courseId = :courseId', { courseId })
        .groupBy('review.rating')
        .getRawMany<{ rating: number; count: number }>(),
      viewer
        ? this.baseQuery()
            .where('review.courseId = :courseId', { courseId })
            .andWhere('review.studentId = :studentId', {
              studentId: viewer.id,
            })
            .getOne()
        : Promise.resolve(null),
      // Rounded like the course's ratingAverage
      this.reviews
        .createQueryBuilder('review')
        .select('ROUND(AVG(review.rating)::numeric, 2)', 'average')
        .where('review.courseId = :courseId', { courseId })
        .getRawOne<{ average: string | null }>(),
    ]);

    const byRating = new Map(stars.map((s) => [Number(s.rating), s.count]));
    const count = stars.reduce((sum, s) => sum + s.count, 0);
    return {
      ...paginate(data, total, query),
      summary: {
        average: average?.average ? Number(average.average) : null,
        count,
        distribution: [5, 4, 3, 2, 1].map((rating) => ({
          rating,
          count: byRating.get(rating) ?? 0,
        })),
      },
      /** The viewer's review of this course (null: none, or not signed in) */
      mine: mine ?? null,
    };
  }

  /** Admin: every review. */
  async findAll(query: PaginationQueryDto) {
    const { skip, take } = toSkipTake(query);
    const [data, total] = await this.baseQuery()
      .leftJoin('review.course', 'course')
      .addSelect(['course.id', 'course.title'])
      .orderBy('review.createdAt', 'DESC')
      .skip(skip)
      .take(take)
      .getManyAndCount();
    return paginate(data, total, query);
  }

  async findById(id: string) {
    const review = await this.baseQuery()
      .where('review.id = :id', { id })
      .getOne();
    if (!review) throw new NotFoundException('Review not found');
    return review;
  }

  /** Only the author can edit their review. */
  async update(id: string, dto: UpdateReviewDto, user: AuthUser) {
    const review = await this.findById(id);
    if (review.studentId !== user.id)
      throw new ForbiddenException('You can only edit your own review');

    await this.reviews.update(id, {
      ...(dto.rating !== undefined && { rating: dto.rating }),
      ...(dto.comment !== undefined && { comment: dto.comment || null }),
    });
    await this.reviewsChanged(review.courseId);
    return this.findById(id);
  }

  /** The author or an admin (moderation). */
  async remove(id: string, user: AuthUser) {
    const review = await this.findById(id);
    assertOwnerOrAdmin(
      user,
      review.studentId,
      'You can only delete your own review',
    );
    await this.reviews.delete(id);
    await this.reviewsChanged(review.courseId);
    return { message: 'Review deleted successfully', id };
  }

  /**
   * The course's instructor answers a review publicly (again: edits the
   * answer). The reviewer is told about the first answer.
   */
  async reply(id: string, dto: ReplyToReviewDto, user: AuthUser) {
    const review = await this.findById(id);
    const course = await this.courses.findOne({
      where: { id: review.courseId },
      select: { id: true, title: true, teacherId: true },
    });
    if (!course || course.teacherId !== user.id) {
      throw new ForbiddenException(
        'Only the course instructor can reply to reviews',
      );
    }
    await this.reviews.update(id, {
      instructorReply: dto.body,
      instructorReplyAt: new Date(),
      updatedAt: () => '"updatedAt"',
    });
    if (!review.instructorReply) {
      await this.events.emitAsync(Events.REVIEW_REPLIED, {
        reviewId: id,
        studentId: review.studentId,
        courseId: course.id,
        courseTitle: course.title,
        teacherId: course.teacherId,
      } satisfies ReviewRepliedEvent);
    }
    return this.findById(id);
  }

  /** The instructor takes their answer back, or an admin removes it (moderation). */
  async removeReply(id: string, user: AuthUser) {
    const review = await this.findById(id);
    if (!isAdmin(user)) {
      const course = await this.courses.findOne({
        where: { id: review.courseId },
        select: { id: true, teacherId: true },
      });
      if (course?.teacherId !== user.id) {
        throw new ForbiddenException(
          'Only the course instructor can reply to reviews',
        );
      }
    }
    await this.reviews.update(id, {
      instructorReply: null,
      instructorReplyAt: null,
      updatedAt: () => '"updatedAt"',
    });
    return this.findById(id);
  }

  private reviewsChanged(courseId: string) {
    return this.events.emitAsync(Events.REVIEWS_CHANGED, {
      courseId,
    } satisfies ReviewsChangedEvent);
  }
}
