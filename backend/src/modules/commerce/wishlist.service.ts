import { Injectable, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EnrollmentEvent, Events } from 'src/common/events';
import {
  paginate,
  PaginationQueryDto,
  toSkipTake,
} from 'src/common/pagination';
import { Course } from '../courses/entities/course.entity';
import { CourseStatus } from '../courses/course.enums';
import { WishlistItem } from './entities/wishlist-item.entity';

@Injectable()
export class WishlistService {
  constructor(
    @InjectRepository(WishlistItem)
    private readonly items: Repository<WishlistItem>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
  ) {}

  async list(userId: string, query: PaginationQueryDto) {
    const { skip, take } = toSkipTake(query);
    const [data, total] = await this.items
      .createQueryBuilder('item')
      .innerJoin('item.course', 'course')
      .addSelect([
        'course.id',
        'course.title',
        'course.slug',
        'course.thumbnail',
        'course.price',
        'course.compareAtPrice',
        'course.currency',
        'course.ratingAverage',
        'course.ratingCount',
        'course.status',
      ])
      .where('item.userId = :userId', { userId })
      .orderBy('item.createdAt', 'DESC')
      .skip(skip)
      .take(take)
      .getManyAndCount();
    return paginate(data, total, query);
  }

  /** Idempotent: adding twice keeps a single entry. */
  async add(userId: string, courseId: string) {
    const course = await this.courses.findOne({
      where: { id: courseId },
      select: { id: true, status: true },
    });
    if (!course || course.status !== CourseStatus.PUBLISHED) {
      throw new NotFoundException('Course not found');
    }
    await this.items
      .createQueryBuilder()
      .insert()
      .values({ userId, courseId })
      .orIgnore()
      .execute();
    return { message: 'Added to wishlist', courseId };
  }

  async remove(userId: string, courseId: string) {
    await this.items.delete({ userId, courseId });
    return { message: 'Removed from wishlist', courseId };
  }

  isWishlisted(userId: string, courseId: string) {
    return this.items.exists({ where: { userId, courseId } });
  }

  /** Once enrolled, a course has no reason to stay on the wishlist. */
  @OnEvent(Events.ENROLLMENT_CREATED)
  async onEnrolled({ studentId, courseId }: EnrollmentEvent) {
    await this.items
      .delete({ userId: studentId, courseId })
      .catch(() => undefined);
  }
}
