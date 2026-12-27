import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { allocate, proRata } from 'src/common/money';
import { BundlesService } from '../bundles/bundles.service';
import { Course } from '../courses/entities/course.entity';
import { CourseStatus } from '../courses/course.enums';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { SubscriptionPlan } from '../subscriptions/entities/subscription-plan.entity';
import { CouponType, OrderStatus } from './commerce.enums';
import { Coupon } from './entities/coupon.entity';
import { OrderItemKind } from './entities/order-item.entity';
import { Order } from './entities/order.entity';

/** Money is computed in integer minor units (piasters) to avoid float errors. */
export const toMinor = (amount: number) => Math.round(amount * 100);
export const fromMinor = (minor: number) => minor / 100;

export interface QuoteItem {
  kind: OrderItemKind;
  courseId: string | null;
  /** Course title, or the plan name */
  courseTitle: string;
  teacherId: string | null;
  bundleId: string | null;
  planId: string | null;
  /** List price */
  price: number;
  /** Bundle saving + coupon */
  discount: number;
  finalPrice: number;
}

export interface Quote {
  currency: string;
  items: QuoteItem[];
  subtotal: number;
  discount: number;
  total: number;
  coupon: { id: string; code: string; type: CouponType; value: number } | null;
  /** Bundles in the cart and what they cost this buyer */
  bundles: { id: string; title: string; price: number; courseIds: string[] }[];
}

export interface Cart {
  courseIds?: string[];
  bundleIds?: string[];
}

interface Line {
  course: Pick<Course, 'id' | 'title' | 'teacherId'>;
  /** List price shown on the order item (for bundle courses: the price the bundle was built with) */
  list: number;
  bundleId: string | null;
  /** Price before the coupon, in minor units (the bundle share for bundle courses) */
  base: number;
}

/**
 * Prices a cart for a user: validates every course can be bought by them,
 * prices bundles (their price split across their courses) and applies an
 * optional coupon. The same quote is shown before checkout and frozen into
 * the order.
 */
@Injectable()
export class PricingService {
  constructor(
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(Coupon) private readonly coupons: Repository<Coupon>,
    @InjectRepository(Order) private readonly orders: Repository<Order>,
    @InjectRepository(SubscriptionPlan)
    private readonly plans: Repository<SubscriptionPlan>,
    private readonly bundlesService: BundlesService,
  ) {}

  /**
   * `forGift`: the courses go to someone else, so what the buyer already
   * owns doesn't matter (the recipient's courses are checked when they
   * redeem, never revealed to the buyer).
   */
  async quote(
    user: AuthUser,
    cart: Cart,
    couponCode?: string,
    { forGift = false }: { forGift?: boolean } = {},
  ): Promise<Quote> {
    const bundles = await this.bundlesService.forPurchase(cart.bundleIds ?? []);
    // A course that is also in a bundle of the cart is bought through the bundle.
    const inBundles = new Set(
      bundles.flatMap((b) => b.courses.map((c) => c.id)),
    );
    const courseIds = (cart.courseIds ?? []).filter((id) => !inBundles.has(id));
    if (!courseIds.length && !bundles.length) {
      throw new BadRequestException('Add at least one course or bundle');
    }

    // ---- single courses
    const courses = courseIds.length
      ? await this.courses.find({
          where: { id: In(courseIds) },
          select: {
            id: true,
            title: true,
            price: true,
            currency: true,
            status: true,
            teacherId: true,
          },
        })
      : [];
    const byId = new Map(courses.map((c) => [c.id, c]));
    const singles = courseIds.map((id) => {
      const course = byId.get(id);
      if (!course || course.status !== CourseStatus.PUBLISHED) {
        throw new NotFoundException(`Course ${id} not found`);
      }
      if (course.teacherId === user.id) {
        throw new BadRequestException(`You own "${course.title}"`);
      }
      if (course.price <= 0) {
        throw new BadRequestException(
          `"${course.title}" is free — enroll directly instead`,
        );
      }
      return course;
    });

    // Owned for good (a subscription enrollment can still be bought).
    const owned = forGift
      ? new Set<string>()
      : await this.ownedCourseIds(user.id, [...courseIds, ...inBundles]);
    const ownedSingle = singles.find((c) => owned.has(c.id));
    if (ownedSingle) {
      throw new BadRequestException(
        `You are already enrolled in "${ownedSingle.title}"`,
      );
    }

    const lines: Line[] = singles.map((course) => ({
      course,
      list: toMinor(course.price),
      bundleId: null,
      base: toMinor(course.price),
    }));

    // ---- bundles: courses the buyer owns (or teaches) are left out, and the
    // bundle price shrinks in proportion
    const inCart = new Set(courseIds);
    const bundleSummaries: Quote['bundles'] = [];
    for (const bundle of bundles) {
      const remaining = bundle.courses.filter(
        (c) => !owned.has(c.id) && c.teacherId !== user.id && !inCart.has(c.id),
      );
      if (!remaining.length) {
        throw new BadRequestException(
          `You already own every course in "${bundle.title}"`,
        );
      }
      remaining.forEach((c) => inCart.add(c.id));
      // Split by the prices the bundle was built with (see BundleCourse).
      const weights = remaining.map((c) => toMinor(c.listPrice));
      const priceMinor = proRata(
        toMinor(bundle.price),
        weights,
        bundle.courses.map((c) => toMinor(c.listPrice)),
      );
      // Never dearer than buying those courses one by one today.
      if (priceMinor >= remaining.reduce((s, c) => s + toMinor(c.price), 0)) {
        throw new BadRequestException(
          `"${bundle.title}" costs less as separate courses right now`,
        );
      }
      const shares = allocate(priceMinor, weights);
      remaining.forEach((course, i) =>
        lines.push({
          course,
          list: weights[i],
          bundleId: bundle.id,
          base: shares[i],
        }),
      );
      bundleSummaries.push({
        id: bundle.id,
        title: bundle.title,
        price: fromMinor(priceMinor),
        courseIds: remaining.map((c) => c.id),
      });
    }

    const currencies = new Set([
      ...singles.map((c) => c.currency),
      ...bundles.map((b) => b.currency),
    ]);
    if (currencies.size > 1) {
      throw new BadRequestException(
        'All courses in one order must use the same currency',
      );
    }
    const currency = [...currencies][0];

    // ---- coupon, on top of bundle prices
    const coupon = couponCode
      ? await this.loadCoupon(couponCode, user, currency)
      : null;
    const eligible = coupon
      ? lines.filter(
          (l) =>
            (!coupon.courseId || l.course.id === coupon.courseId) &&
            (!coupon.teacherId || l.course.teacherId === coupon.teacherId),
        )
      : [];
    if (coupon && !eligible.length) {
      throw new BadRequestException(
        'This coupon does not apply to the selected courses',
      );
    }
    const couponOff = new Map<Line, number>();
    if (coupon?.type === CouponType.PERCENTAGE) {
      for (const line of eligible) {
        couponOff.set(line, Math.round((line.base * coupon.value) / 100));
      }
    } else if (coupon?.type === CouponType.FIXED) {
      // Spread a fixed amount across eligible items, proportionally to price.
      const eligibleTotal = eligible.reduce((s, l) => s + l.base, 0);
      const amount = Math.min(toMinor(coupon.value), eligibleTotal);
      allocate(
        amount,
        eligible.map((l) => l.base),
      ).forEach((share, i) => couponOff.set(eligible[i], share));
    }

    const items: QuoteItem[] = lines.map((line) => {
      const list = line.list;
      const off = Math.min(couponOff.get(line) ?? 0, line.base);
      const final = line.base - off;
      return {
        kind: OrderItemKind.COURSE,
        courseId: line.course.id,
        courseTitle: line.course.title,
        teacherId: line.course.teacherId,
        bundleId: line.bundleId,
        planId: null,
        price: fromMinor(list),
        discount: fromMinor(list - final),
        finalPrice: fromMinor(final),
      };
    });
    return this.totals(currency, items, coupon, bundleSummaries);
  }

  /** A subscription plan: one item, no coupon. */
  async quotePlan(planId: string): Promise<Quote> {
    const plan = await this.plans.findOne({ where: { id: planId } });
    if (!plan || !plan.isActive) {
      throw new NotFoundException('Subscription plan not found');
    }
    return this.totals(
      plan.currency,
      [
        {
          kind: OrderItemKind.SUBSCRIPTION,
          courseId: null,
          courseTitle: plan.name,
          teacherId: null,
          bundleId: null,
          planId: plan.id,
          price: plan.price,
          discount: 0,
          finalPrice: plan.price,
        },
      ],
      null,
      [],
    );
  }

  private totals(
    currency: string,
    items: QuoteItem[],
    coupon: Coupon | null,
    bundles: Quote['bundles'],
  ): Quote {
    const subtotal = items.reduce((s, i) => s + toMinor(i.price), 0);
    const discount = items.reduce((s, i) => s + toMinor(i.discount), 0);
    return {
      currency,
      items,
      subtotal: fromMinor(subtotal),
      discount: fromMinor(discount),
      total: fromMinor(subtotal - discount),
      coupon: coupon
        ? {
            id: coupon.id,
            code: coupon.code,
            type: coupon.type,
            value: coupon.value,
          }
        : null,
      bundles,
    };
  }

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

  private async loadCoupon(code: string, user: AuthUser, currency: string) {
    const invalid = new BadRequestException('Invalid or expired coupon');
    const coupon = await this.coupons.findOne({
      where: { code: code.toUpperCase() },
    });
    if (!coupon || !coupon.isActive) throw invalid;
    if (coupon.expiresAt && coupon.expiresAt <= new Date()) throw invalid;
    if (
      coupon.maxRedemptions !== null &&
      coupon.redemptionsCount >= coupon.maxRedemptions
    ) {
      throw new BadRequestException('This coupon has been fully redeemed');
    }
    if (coupon.type === CouponType.FIXED && coupon.currency !== currency) {
      throw new BadRequestException(
        `This coupon only applies to ${coupon.currency} prices`,
      );
    }
    const usedBefore = await this.orders.exists({
      where: {
        userId: user.id,
        couponId: coupon.id,
        status: OrderStatus.PAID,
      },
    });
    if (usedBefore)
      throw new BadRequestException('You have already used this coupon');
    return coupon;
  }
}
