import { BadRequestException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Role } from 'src/common/enums/role.enum';
import { Course } from '../courses/entities/course.entity';
import { CourseStatus } from '../courses/course.enums';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { CouponType } from './commerce.enums';
import { Coupon } from './entities/coupon.entity';
import { Order } from './entities/order.entity';
import { BundlesService, PurchasableBundle } from '../bundles/bundles.service';
import { SubscriptionPlan } from '../subscriptions/entities/subscription-plan.entity';
import { PricingService } from './pricing.service';

const course = (id: string, price: number, extra: Partial<Course> = {}) =>
  ({
    id,
    title: `Course ${id}`,
    price,
    currency: 'EGP',
    status: CourseStatus.PUBLISHED,
    teacherId: 'teacher',
    ...extra,
  }) as Course;

const coupon = (extra: Partial<Coupon>) =>
  ({
    id: 'c1',
    code: 'CODE',
    isActive: true,
    expiresAt: null,
    maxRedemptions: null,
    redemptionsCount: 0,
    courseId: null,
    currency: null,
    ...extra,
  }) as Coupon;

describe('PricingService', () => {
  const user = { id: 'buyer', email: 'b@x.com', role: Role.STUDENT };
  let courses: Course[];
  let found: Coupon | null;
  let bundles: PurchasableBundle[];
  let owned: string[];

  const service = () =>
    new PricingService(
      {
        find: jest.fn(() => Promise.resolve(courses)),
      } as unknown as Repository<Course>,
      {
        find: jest.fn(() =>
          Promise.resolve(owned.map((courseId) => ({ courseId }))),
        ),
      } as unknown as Repository<Enrollment>,
      {
        findOne: jest.fn(() => Promise.resolve(found)),
      } as unknown as Repository<Coupon>,
      {
        exists: jest.fn(() => Promise.resolve(false)),
      } as unknown as Repository<Order>,
      {} as Repository<SubscriptionPlan>,
      {
        forPurchase: jest.fn((ids: string[]) =>
          Promise.resolve(bundles.filter((b) => ids.includes(b.id))),
        ),
      } as unknown as BundlesService,
    );

  beforeEach(() => {
    courses = [course('a', 199.99), course('b', 100.01)];
    found = null;
    owned = [];
    bundles = [
      {
        id: 'bundle',
        title: 'Both courses',
        price: 240,
        currency: 'EGP',
        courses: [
          {
            id: 'a',
            title: 'Course a',
            listPrice: 199.99,
            price: 199.99,
            teacherId: 'teacher',
          },
          {
            id: 'b',
            title: 'Course b',
            listPrice: 100.01,
            price: 100.01,
            teacherId: 'teacher2',
          },
        ],
      },
    ];
  });

  it('sums prices without floating point drift', async () => {
    const q = await service().quote(user, { courseIds: ['a', 'b'] });
    expect(q).toMatchObject({ subtotal: 300, discount: 0, total: 300 });
  });

  it('percentage coupons round per item to the piaster', async () => {
    found = coupon({ type: CouponType.PERCENTAGE, value: 15 });
    const q = await service().quote(user, { courseIds: ['a', 'b'] }, 'CODE');
    expect(q.items.map((i) => i.discount)).toEqual([30, 15]); // 29.9985 -> 30.00, 15.0015 -> 15.00
    expect(q.total).toBe(255);
  });

  it('fixed coupons are spread proportionally and add up exactly', async () => {
    found = coupon({ type: CouponType.FIXED, value: 100, currency: 'EGP' });
    const q = await service().quote(user, { courseIds: ['a', 'b'] }, 'CODE');
    const discounts = q.items.map((i) => i.discount);
    expect(discounts[0] + discounts[1]).toBeCloseTo(100, 10);
    expect(discounts[0]).toBeGreaterThan(discounts[1]);
    expect(q.total).toBe(200);
  });

  it('a fixed coupon never makes the total negative', async () => {
    found = coupon({ type: CouponType.FIXED, value: 1000, currency: 'EGP' });
    const q = await service().quote(user, { courseIds: ['a', 'b'] }, 'CODE');
    expect(q.total).toBe(0);
  });

  it('course-specific coupons only discount that course', async () => {
    found = coupon({ type: CouponType.PERCENTAGE, value: 50, courseId: 'b' });
    const q = await service().quote(user, { courseIds: ['a', 'b'] }, 'CODE');
    expect(q.items.map((i) => i.discount)).toEqual([0, 50.01]);
  });

  it.each([
    ['inactive', { isActive: false }],
    ['expired', { expiresAt: new Date(Date.now() - 1000) }],
    ['used up', { maxRedemptions: 1, redemptionsCount: 1 }],
    ['wrong currency', { type: CouponType.FIXED, value: 5, currency: 'USD' }],
  ])('rejects a coupon that is %s', async (_label, extra) => {
    found = coupon({ type: CouponType.PERCENTAGE, value: 10, ...extra });
    await expect(
      service().quote(user, { courseIds: ['a'] }, 'CODE'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses mixed currencies in one order', async () => {
    courses = [course('a', 10), course('b', 10, { currency: 'USD' })];
    await expect(
      service().quote(user, { courseIds: ['a', 'b'] }),
    ).rejects.toThrow(/same currency/);
  });

  describe('bundles', () => {
    it('splits the bundle price across its courses, in proportion to their prices', async () => {
      courses = [];
      const quote = await service().quote(user, { bundleIds: ['bundle'] });
      expect(
        quote.items.map((i) => [
          i.courseId,
          i.price,
          i.discount,
          i.finalPrice,
          i.bundleId,
        ]),
      ).toEqual([
        ['a', 199.99, 40, 159.99, 'bundle'],
        ['b', 100.01, 20, 80.01, 'bundle'],
      ]);
      expect(quote).toMatchObject({ subtotal: 300, discount: 60, total: 240 });
      expect(quote.bundles).toEqual([
        {
          id: 'bundle',
          title: 'Both courses',
          price: 240,
          courseIds: ['a', 'b'],
        },
      ]);
    });

    it('leaves out courses the buyer owns, and lowers the price in proportion', async () => {
      courses = [];
      owned = ['a'];
      const quote = await service().quote(user, { bundleIds: ['bundle'] });
      expect(quote.items.map((i) => [i.courseId, i.finalPrice])).toEqual([
        ['b', 80.01],
      ]);
      expect(quote.total).toBe(80.01);

      owned = ['a', 'b'];
      await expect(
        service().quote(user, { bundleIds: ['bundle'] }),
      ).rejects.toThrow('You already own every course in "Both courses"');
    });

    it('buys a course in the cart through the bundle, and applies coupons on top', async () => {
      courses = [course('a', 199.99)];
      found = coupon({ type: CouponType.PERCENTAGE, value: 10 });
      const quote = await service().quote(
        user,
        { courseIds: ['a'], bundleIds: ['bundle'] },
        'CODE',
      );
      expect(
        quote.items.map((i) => [i.courseId, i.bundleId, i.finalPrice]),
      ).toEqual([
        ['a', 'bundle', 143.99],
        ['b', 'bundle', 72.01],
      ]);
      expect(quote.total).toBe(216);
    });

    it("splits by the prices the bundle was built with, not today's", async () => {
      courses = [];
      // Instructor "a" raised their price after the bundle was made
      bundles[0].courses[0].price = 9900;
      const quote = await service().quote(user, { bundleIds: ['bundle'] });
      expect(
        quote.items.map((i) => [i.courseId, i.price, i.finalPrice]),
      ).toEqual([
        ['a', 199.99, 159.99],
        ['b', 100.01, 80.01],
      ]);
    });

    it('refuses a bundle that costs more than its courses do today', async () => {
      courses = [];
      bundles[0].courses[1].price = 1; // "b" is now almost free
      bundles[0].courses[0].price = 200;
      await expect(
        service().quote(user, { bundleIds: ['bundle'] }),
      ).rejects.toThrow(
        '"Both courses" costs less as separate courses right now',
      );
    });

    it('needs something in the cart', async () => {
      await expect(service().quote(user, {})).rejects.toThrow(
        'Add at least one course or bundle',
      );
    });
  });
});
