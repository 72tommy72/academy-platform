import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { assertOwnerOrAdmin, isAdmin } from 'src/common/ownership';
import { paginate, toSkipTake } from 'src/common/pagination';
import { Course } from '../courses/entities/course.entity';
import { CouponType } from './commerce.enums';
import { Coupon } from './entities/coupon.entity';
import {
  CreateCouponDto,
  ListCouponsQuery,
  UpdateCouponDto,
} from './dto/commerce.dto';

/**
 * Instructors create coupons for one of their courses or for all of them
 * (no courseId); admins can also create site-wide coupons (no courseId).
 */
@Injectable()
export class CouponsService {
  constructor(
    @InjectRepository(Coupon) private readonly coupons: Repository<Coupon>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
  ) {}

  async create(dto: CreateCouponDto, user: AuthUser) {
    if (dto.type === CouponType.PERCENTAGE && dto.value > 100) {
      throw new BadRequestException('A percentage coupon cannot exceed 100');
    }
    if (dto.courseId) {
      const course = await this.courses.findOne({
        where: { id: dto.courseId },
        select: { id: true, teacherId: true, currency: true },
      });
      if (!course) throw new NotFoundException('Course not found');
      assertOwnerOrAdmin(
        user,
        course.teacherId,
        'You can only create coupons for your own courses',
      );
      if (dto.type === CouponType.FIXED && dto.currency !== course.currency) {
        throw new BadRequestException(
          `The course is priced in ${course.currency}`,
        );
      }
    } else if (!isAdmin(user) && dto.type === CouponType.FIXED) {
      // Every course of the instructor: a fixed amount needs one currency.
      const currencies = await this.courses
        .createQueryBuilder('c')
        .select('DISTINCT c.currency', 'currency')
        .where('c.teacherId = :me', { me: user.id })
        .getRawMany<{ currency: string }>();
      if (currencies.some((c) => c.currency !== dto.currency!.toUpperCase())) {
        throw new BadRequestException(
          'Your courses have other currencies: use a percentage coupon or pick a course',
        );
      }
    }

    if (await this.coupons.exists({ where: { code: dto.code } })) {
      throw new ConflictException('This coupon code is already taken');
    }

    return this.coupons.save(
      this.coupons.create({
        code: dto.code,
        type: dto.type,
        value: dto.value,
        currency:
          dto.type === CouponType.FIXED ? dto.currency!.toUpperCase() : null,
        courseId: dto.courseId ?? null,
        // An instructor's coupon without a course: all of their courses.
        teacherId: !dto.courseId && !isAdmin(user) ? user.id : null,
        createdById: user.id,
        maxRedemptions: dto.maxRedemptions ?? null,
        expiresAt: dto.expiresAt ?? null,
      }),
    );
  }

  /** Admins see every coupon; instructors see the ones on their courses. */
  async findAll(query: ListCouponsQuery, user: AuthUser) {
    const qb = this.coupons
      .createQueryBuilder('coupon')
      .leftJoin('coupon.course', 'course')
      .addSelect(['course.id', 'course.title'])
      .orderBy('coupon.createdAt', 'DESC');
    if (!isAdmin(user)) {
      qb.where('(course.teacherId = :userId OR coupon.teacherId = :userId)', {
        userId: user.id,
      });
    }
    if (query.courseId) {
      // The course's own coupons and its instructor's "all my courses" ones.
      qb.andWhere(
        `(coupon.courseId = :courseId OR coupon.teacherId = (SELECT "teacherId" FROM courses WHERE id = :courseId))`,
        { courseId: query.courseId },
      );
    }
    const { skip, take } = toSkipTake(query);
    const [data, total] = await qb.skip(skip).take(take).getManyAndCount();
    return paginate(data, total, query);
  }

  async update(id: string, dto: UpdateCouponDto, user: AuthUser) {
    const coupon = await this.getForWrite(id, user);
    if (dto.isActive !== undefined) coupon.isActive = dto.isActive;
    if (dto.maxRedemptions !== undefined)
      coupon.maxRedemptions = dto.maxRedemptions;
    if (dto.expiresAt !== undefined) coupon.expiresAt = dto.expiresAt;
    const { course: _course, ...saved } = await this.coupons.save(coupon);
    return saved;
  }

  /** Redeemed coupons are kept for the order history — deactivate them instead. */
  async remove(id: string, user: AuthUser) {
    const coupon = await this.getForWrite(id, user);
    if (coupon.redemptionsCount > 0) {
      throw new ConflictException(
        'This coupon was already used — deactivate it instead',
      );
    }
    await this.coupons.delete(id);
    return { message: 'Coupon deleted', id };
  }

  private async getForWrite(id: string, user: AuthUser) {
    const coupon = await this.coupons.findOne({
      where: { id },
      relations: { course: true },
    });
    if (!coupon) throw new NotFoundException('Coupon not found');
    if (!isAdmin(user)) {
      assertOwnerOrAdmin(
        user,
        coupon.course?.teacherId ?? coupon.teacherId,
        'You can only manage coupons of your own courses',
      );
    }
    return coupon;
  }
}
