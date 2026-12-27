import {
  BadRequestException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { EnrollmentEvent, Events, OrderEvent } from 'src/common/events';
import { Locale } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translator';
import { BundlesService } from '../bundles/bundles.service';
import { CourseStatus } from '../courses/course.enums';
import { Course } from '../courses/entities/course.entity';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { AddToCartDto, MergeCartDto } from './dto/cart.dto';
import { CartItem } from './entities/cart-item.entity';
import { PricingService } from './pricing.service';

const MAX_COURSES = 20;
const MAX_BUNDLES = 5;

/** Why an item of the cart can't be bought right now (the apps show their own words). */
export type CartItemProblem =
  | 'unavailable'
  | 'own_course'
  | 'free'
  | 'owned'
  | 'bundles_off';

/**
 * The cart lives on the server, so the phone and the web show the same one.
 * Checkout still takes the ids (POST /orders/checkout); what gets bought
 * leaves the cart by itself.
 */
@Injectable()
export class CartService {
  constructor(
    @InjectRepository(CartItem) private readonly items: Repository<CartItem>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    private readonly pricing: PricingService,
    private readonly bundles: BundlesService,
    private readonly flags: FeatureFlagsService,
  ) {}

  /**
   * The cart with each item's state, and the price of what can be bought
   * (`quote`, the same as POST /orders/quote). `quoteError` says why the
   * available items can't be priced together (e.g. mixed currencies).
   */
  async get(user: AuthUser, locale: Locale) {
    const rows = await this.items
      .createQueryBuilder('item')
      .leftJoin('item.course', 'course')
      .addSelect([
        'course.id',
        'course.title',
        'course.slug',
        'course.thumbnail',
        'course.price',
        'course.compareAtPrice',
        'course.currency',
        'course.status',
        'course.teacherId',
        'course.ratingAverage',
        'course.ratingCount',
      ])
      .leftJoin('item.bundle', 'bundle')
      .addSelect([
        'bundle.id',
        'bundle.title',
        'bundle.slug',
        'bundle.price',
        'bundle.currency',
        'bundle.isPublished',
      ])
      .where('item.userId = :me', { me: user.id })
      .orderBy('item.createdAt', 'ASC')
      .addOrderBy('item.id', 'ASC')
      .getMany();

    const courseIds = rows.flatMap((r) => (r.courseId ? [r.courseId] : []));
    const owned = await this.ownedCourseIds(user.id, courseIds);
    const bundlesOn = await this.flags.isEnabled('bundles', user);

    const items = await Promise.all(
      rows.map(async (row) => {
        const problem = row.courseId
          ? this.courseProblem(row.course, user, owned)
          : await this.bundleProblem(row.bundleId as string, bundlesOn, user);
        return {
          id: row.id,
          kind: row.courseId ? ('course' as const) : ('bundle' as const),
          course: row.course,
          bundle: row.bundle,
          addedAt: row.createdAt,
          available: !problem,
          problem,
        };
      }),
    );

    const buyable = items.filter((i) => i.available);
    const cart = {
      courseIds: buyable.flatMap((i) => (i.course ? [i.course.id] : [])),
      bundleIds: buyable.flatMap((i) => (i.bundle ? [i.bundle.id] : [])),
    };
    let quote: Awaited<ReturnType<PricingService['quote']>> | null = null;
    let quoteError: string | null = null;
    if (buyable.length) {
      try {
        quote = await this.pricing.quote(user, {
          ...(cart.courseIds.length && { courseIds: cart.courseIds }),
          ...(cart.bundleIds.length && { bundleIds: cart.bundleIds }),
        });
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        quoteError = translate(error.message, locale);
      }
    }
    return { items, count: items.length, checkout: cart, quote, quoteError };
  }

  async add(user: AuthUser, dto: AddToCartDto, locale: Locale) {
    await this.insert(user, dto);
    return this.get(user, locale);
  }

  /** Adds one item (idempotent: already there is fine, even in a full cart). */
  private async insert(user: AuthUser, dto: AddToCartDto) {
    if (!!dto.courseId === !!dto.bundleId) {
      throw new BadRequestException('Send a courseId or a bundleId');
    }
    const where = dto.courseId
      ? { userId: user.id, courseId: dto.courseId }
      : { userId: user.id, bundleId: dto.bundleId };
    if (await this.items.exists({ where })) return;
    if (dto.courseId) await this.checkCourse(user, dto.courseId);
    else await this.checkBundle(user, dto.bundleId as string);

    const kind = dto.courseId ? 'courseId' : 'bundleId';
    const count = await this.items
      .createQueryBuilder('item')
      .where('item.userId = :me', { me: user.id })
      .andWhere(`item.${kind} IS NOT NULL`)
      .getCount();
    const max = dto.courseId ? MAX_COURSES : MAX_BUNDLES;
    if (count >= max) {
      throw new BadRequestException(
        dto.courseId
          ? `Your cart can hold up to ${MAX_COURSES} courses`
          : `Your cart can hold up to ${MAX_BUNDLES} bundles`,
      );
    }
    await this.items
      .createQueryBuilder()
      .insert()
      .values({
        userId: user.id,
        courseId: dto.courseId ?? null,
        bundleId: dto.bundleId ?? null,
      })
      .orIgnore() // added at the same time by another request
      .execute();
  }

  async remove(user: AuthUser, id: string, locale: Locale) {
    await this.items.delete({ id, userId: user.id });
    return this.get(user, locale);
  }

  async clear(user: AuthUser, locale: Locale) {
    await this.items.delete({ userId: user.id });
    return this.get(user, locale);
  }

  /** After logging in: adds what the visitor had in the cart (what can't be added is skipped). */
  async merge(user: AuthUser, dto: MergeCartDto, locale: Locale) {
    const wanted = [
      ...(dto.courseIds ?? []).map((courseId) => ({ courseId })),
      ...(dto.bundleIds ?? []).map((bundleId) => ({ bundleId })),
    ];
    let skipped = 0;
    for (const item of wanted) {
      try {
        await this.insert(user, item);
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        skipped++;
      }
    }
    return { ...(await this.get(user, locale)), skipped };
  }

  /** Bought (or enrolled for free): out of the cart. */
  @OnEvent(Events.ENROLLMENT_CREATED)
  async onEnrolled({ studentId, courseId }: EnrollmentEvent) {
    await this.items
      .delete({ userId: studentId, courseId })
      .catch(() => undefined);
  }

  @OnEvent(Events.ORDER_PAID)
  async onPaid(e: OrderEvent) {
    const bundleIds = [
      ...new Set(e.items.flatMap((i) => (i.bundleId ? [i.bundleId] : []))),
    ];
    if (!e.userId || !bundleIds.length) return;
    await this.items
      .delete({ userId: e.userId, bundleId: In(bundleIds) })
      .catch(() => undefined);
  }

  // ---------------------------------------------------------------------------

  private courseProblem(
    course: Course | null,
    user: AuthUser,
    owned: Set<string>,
  ): CartItemProblem | null {
    if (!course || course.status !== CourseStatus.PUBLISHED) {
      return 'unavailable';
    }
    if (course.teacherId === user.id) return 'own_course';
    if (course.price <= 0) return 'free';
    if (owned.has(course.id)) return 'owned';
    return null;
  }

  private async bundleProblem(
    bundleId: string,
    bundlesOn: boolean,
    user: AuthUser,
  ): Promise<CartItemProblem | null> {
    if (!bundlesOn) return 'bundles_off';
    let courses: { id: string; teacherId: string | null }[];
    try {
      [{ courses }] = await this.bundles.forPurchase([bundleId]);
    } catch {
      return 'unavailable';
    }
    // Nothing left to buy in it: every course is theirs (or taught by them).
    const owned = await this.ownedCourseIds(
      user.id,
      courses.map((c) => c.id),
    );
    return courses.every((c) => owned.has(c.id) || c.teacherId === user.id)
      ? 'owned'
      : null;
  }

  private async checkCourse(user: AuthUser, courseId: string) {
    const course = await this.courses.findOne({
      where: { id: courseId },
      select: {
        id: true,
        title: true,
        status: true,
        price: true,
        teacherId: true,
      },
    });
    const owned = await this.ownedCourseIds(user.id, [courseId]);
    switch (this.courseProblem(course, user, owned)) {
      case 'unavailable':
        throw new NotFoundException('Course not found');
      case 'own_course':
        throw new BadRequestException(`You own "${course!.title}"`);
      case 'free':
        throw new BadRequestException(
          `"${course!.title}" is free — enroll directly instead`,
        );
      case 'owned':
        throw new BadRequestException(
          `You are already enrolled in "${course!.title}"`,
        );
    }
  }

  private async checkBundle(user: AuthUser, bundleId: string) {
    await this.flags.assertEnabled('bundles', user);
    await this.bundles.forPurchase([bundleId]); // 404 when it can't be bought
  }

  /** Bought for good (a subscription enrollment can still be bought). */
  private async ownedCourseIds(userId: string, courseIds: string[]) {
    if (!courseIds.length) return new Set<string>();
    const rows = await this.enrollments.find({
      where: {
        studentId: userId,
        courseId: In(courseIds),
        viaSubscription: false,
      },
      select: { courseId: true },
    });
    return new Set(rows.map((r) => r.courseId));
  }
}
