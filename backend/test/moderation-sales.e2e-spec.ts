/**
 * The admin moderation queue grouped by reported item, sale prices
 * (compareAtPrice) and instructor coupons for all of their courses.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Moderation queue and sales (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  let courseA: string;
  let courseB: string;
  let otherCourse: string;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const idOf = (who: string) => ctx.sessions[who].id;

  async function course(
    teacher: string,
    title: string,
    body: Record<string, unknown> = {},
  ) {
    const created = await http()
      .post(`${API}/courses`)
      .set(as(teacher))
      .send({ title, description: DESCRIPTION, categoryId, ...body })
      .expect(201);
    const section = await http()
      .post(`${API}/courses/${created.body.id}/sections`)
      .set(as(teacher))
      .send({ title: 'Content' })
      .expect(201);
    await http()
      .post(`${API}/sections/${section.body.id}/lessons`)
      .set(as(teacher))
      .field('title', 'Reading')
      .field('type', 'article')
      .field('content', 'Some useful content')
      .expect(201);
    await http()
      .post(`${API}/courses/${created.body.id}/submit`)
      .set(as(teacher))
      .expect(200);
    await http()
      .post(`${API}/courses/${created.body.id}/approve`)
      .set(as('admin'))
      .expect(200);
    return created.body.id as string;
  }

  const report = (who: string, body: Record<string, unknown>) =>
    http().post(`${API}/reports`).set(as(who)).send(body).expect(201);

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('teacher2', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('student2');
    await ctx.signUp('student3');
    await ctx.createAdmin('admin');
    categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Sales' })
        .expect(201)
    ).body.id;
    courseA = await course('teacher', 'Course A', {
      price: 300,
      compareAtPrice: 500,
    });
    courseB = await course('teacher', 'Course B', { price: 200 });
    otherCourse = await course('teacher2', 'Other teacher', { price: 100 });
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  describe('Sale prices', () => {
    it('shows the usual price next to the sale price', async () => {
      const page = await http().get(`${API}/courses/${courseA}`).expect(200);
      expect(page.body).toMatchObject({ price: 300, compareAtPrice: 500 });
      const list = await http().get(`${API}/courses?limit=50`).expect(200);
      expect(
        list.body.data.find((c: { id: string }) => c.id === courseA),
      ).toMatchObject({ compareAtPrice: 500 });

      const refused = await http()
        .patch(`${API}/courses/${courseB}`)
        .set(as('teacher'))
        .send({ compareAtPrice: 150 })
        .expect(400);
      expect(refused.body.message).toBe(
        'compareAtPrice must be higher than the price',
      );
      await http()
        .patch(`${API}/courses/${courseB}`)
        .set(as('teacher'))
        .send({ compareAtPrice: 0 })
        .expect(400);
    });

    it('ends the sale when the price goes up to the usual price', async () => {
      const raised = await http()
        .patch(`${API}/courses/${courseA}`)
        .set(as('teacher'))
        .send({ price: 500 })
        .expect(200);
      expect(raised.body).toMatchObject({ price: 500, compareAtPrice: null });
      const again = await http()
        .patch(`${API}/courses/${courseA}`)
        .set(as('teacher'))
        .send({ price: 250, compareAtPrice: 500 })
        .expect(200);
      expect(again.body).toMatchObject({ price: 250, compareAtPrice: 500 });
      const cleared = await http()
        .patch(`${API}/courses/${courseA}`)
        .set(as('teacher'))
        .send({ compareAtPrice: null })
        .expect(200);
      expect(cleared.body.compareAtPrice).toBeNull();
      // Checkout charges the price, never the usual price
      const quote = await http()
        .post(`${API}/orders/quote`)
        .set(as('student'))
        .send({ courseIds: [courseA] })
        .expect(200);
      expect(quote.body.total).toBe(250);
    });
  });

  describe('Instructor coupons', () => {
    it('can cover every course of the instructor', async () => {
      const coupon = await http()
        .post(`${API}/coupons`)
        .set(as('teacher'))
        .send({ code: 'ALLMINE', type: 'percentage', value: 10 })
        .expect(201);
      expect(coupon.body).toMatchObject({
        courseId: null,
        teacherId: idOf('teacher'),
      });

      const quote = await http()
        .post(`${API}/orders/quote`)
        .set(as('student'))
        .send({
          courseIds: [courseA, courseB, otherCourse],
          couponCode: 'ALLMINE',
        })
        .expect(200);
      const off = Object.fromEntries(
        (quote.body.items as { courseId: string; discount: number }[]).map(
          (i) => [i.courseId, i.discount],
        ),
      );
      expect(off).toEqual({ [courseA]: 25, [courseB]: 20, [otherCourse]: 0 });

      // Not on another instructor's courses
      await http()
        .post(`${API}/orders/quote`)
        .set(as('student'))
        .send({ courseIds: [otherCourse], couponCode: 'ALLMINE' })
        .expect(400);

      // Listed and managed by its instructor only
      const mine = await http()
        .get(`${API}/coupons`)
        .set(as('teacher'))
        .expect(200);
      expect(mine.body.data.map((c: { code: string }) => c.code)).toContain(
        'ALLMINE',
      );
      const theirs = await http()
        .get(`${API}/coupons`)
        .set(as('teacher2'))
        .expect(200);
      expect(
        theirs.body.data.map((c: { code: string }) => c.code),
      ).not.toContain('ALLMINE');
      await http()
        .patch(`${API}/coupons/${coupon.body.id}`)
        .set(as('teacher2'))
        .send({ isActive: false })
        .expect(403);
      await http()
        .patch(`${API}/coupons/${coupon.body.id}`)
        .set(as('teacher'))
        .send({ isActive: false })
        .expect(200);
    });

    it('needs one currency for a fixed amount on all courses', async () => {
      await http()
        .patch(`${API}/courses/${courseB}`)
        .set(as('teacher'))
        .send({ currency: 'USD' })
        .expect(200);
      const refused = await http()
        .post(`${API}/coupons`)
        .set(as('teacher'))
        .send({ code: 'FIFTYOFF', type: 'fixed', value: 50, currency: 'EGP' })
        .expect(400);
      expect(refused.body.message).toBe(
        'Your courses have other currencies: use a percentage coupon or pick a course',
      );
      await http()
        .patch(`${API}/courses/${courseB}`)
        .set(as('teacher'))
        .send({ currency: 'EGP' })
        .expect(200);
      await http()
        .post(`${API}/coupons`)
        .set(as('teacher'))
        .send({ code: 'FIFTYOFF', type: 'fixed', value: 50, currency: 'EGP' })
        .expect(201);
      // The amount is split across the instructor's courses in the cart
      const quote = await http()
        .post(`${API}/orders/quote`)
        .set(as('student'))
        .send({
          courseIds: [courseA, courseB, otherCourse],
          couponCode: 'FIFTYOFF',
        })
        .expect(200);
      const off = (
        quote.body.items as { courseId: string; discount: number }[]
      ).map((i) => i.discount);
      expect(off.reduce((a, b) => a + b, 0)).toBe(50);
      expect(
        (quote.body.items as { courseId: string; discount: number }[]).find(
          (i) => i.courseId === otherCourse,
        )?.discount,
      ).toBe(0);
      // Also listed with each of the instructor's courses
      const forCourse = await http()
        .get(`${API}/coupons?courseId=${courseB}`)
        .set(as('teacher'))
        .expect(200);
      expect(
        forCourse.body.data.map((c: { code: string }) => c.code),
      ).toContain('FIFTYOFF');
    });
  });

  describe('Moderation queue by item', () => {
    it('groups the reports of each item, with its owner', async () => {
      await report('student', {
        targetType: 'course',
        targetId: otherCourse,
        reason: 'misleading',
      });
      await report('student2', {
        targetType: 'course',
        targetId: otherCourse,
        reason: 'copyright',
      });
      await report('student3', {
        targetType: 'course',
        targetId: otherCourse,
        reason: 'misleading',
      });
      await report('student2', {
        targetType: 'user',
        targetId: idOf('student'),
        reason: 'harassment',
      });

      const queue = await http()
        .get(`${API}/admin/reports/items?sort=most_reported`)
        .set(as('admin'))
        .expect(200);
      expect(queue.body.meta.total).toBe(2);
      const [top, second] = queue.body.data as {
        targetType: string;
        targetId: string;
        reportsCount: number;
        reasons: string[];
        latestReportId: string;
        target: {
          exists: boolean;
          summary: string;
          owner: { id: string; userName: string } | null;
        };
      }[];
      expect(top).toMatchObject({
        targetType: 'course',
        targetId: otherCourse,
        reportsCount: 3,
        target: {
          exists: true,
          summary: expect.stringContaining('Other teacher'),
          owner: expect.objectContaining({
            id: idOf('teacher2'),
            userName: 'teacher2',
          }),
        },
      });
      expect(top.reasons.sort()).toEqual(['copyright', 'misleading']);
      expect(second).toMatchObject({
        targetType: 'user',
        reportsCount: 1,
        target: { owner: expect.objectContaining({ id: idOf('student') }) },
      });

      const users = await http()
        .get(`${API}/admin/reports/items?targetType=user`)
        .set(as('admin'))
        .expect(200);
      expect(users.body.meta.total).toBe(1);
      await http()
        .get(`${API}/admin/reports/items`)
        .set(as('teacher'))
        .expect(403);

      // Resolving through any of its reports closes the whole item
      await http()
        .post(`${API}/admin/reports/${top.latestReportId}/resolve`)
        .set(as('admin'))
        .send({ action: 'dismiss', note: 'Checked, fine' })
        .expect(200);
      const open = await http()
        .get(`${API}/admin/reports/items`)
        .set(as('admin'))
        .expect(200);
      expect(
        open.body.data.map((g: { targetType: string }) => g.targetType),
      ).toEqual(['user']);
      const dismissed = await http()
        .get(`${API}/admin/reports/items?status=dismissed`)
        .set(as('admin'))
        .expect(200);
      expect(dismissed.body.data[0]).toMatchObject({
        targetId: otherCourse,
        reportsCount: 3,
      });
    });
  });
});
