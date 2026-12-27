/**
 * The server-side cart, the settings the apps read at start, and the
 * instructor's replies to reviews.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

interface CartBody {
  items: {
    id: string;
    kind: 'course' | 'bundle';
    available: boolean;
    problem: string | null;
    course: { id: string } | null;
    bundle: { id: string } | null;
  }[];
  count: number;
  checkout: { courseIds: string[]; bundleIds: string[] };
  quote: { total: number } | null;
  quoteError: string | null;
}

describe('Cart, app config and review replies (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const cart = async (who: string, lang = 'en') =>
    (
      await http()
        .get(`${API}/cart`)
        .set(as(who))
        .set('Accept-Language', lang)
        .expect(200)
    ).body as CartBody;
  const addToCart = (who: string, body: object) =>
    http().post(`${API}/cart/items`).set(as(who)).send(body);

  async function publishedCourse(title: string, price: number) {
    const id = (
      await http()
        .post(`${API}/courses`)
        .set(as('teacher'))
        .send({ title, description: DESCRIPTION, categoryId, price })
        .expect(201)
    ).body.id as string;
    const section = await http()
      .post(`${API}/courses/${id}/sections`)
      .set(as('teacher'))
      .send({ title: 'Content' })
      .expect(201);
    await http()
      .post(`${API}/sections/${section.body.id}/lessons`)
      .set(as('teacher'))
      .field('title', 'Reading')
      .field('type', 'article')
      .field('content', 'Some useful content')
      .expect(201);
    await http()
      .post(`${API}/courses/${id}/submit`)
      .set(as('teacher'))
      .expect(200);
    await http()
      .post(`${API}/courses/${id}/approve`)
      .set(as('admin'))
      .expect(200);
    return id;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('teacher2', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('student2');
    await ctx.createAdmin('admin');
    categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Shop' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  describe('Cart', () => {
    let a: string;
    let b: string;
    let c: string;
    let free: string;
    let bundleId: string;

    beforeAll(async () => {
      a = await publishedCourse('Course A', 200);
      b = await publishedCourse('Course B', 150);
      c = await publishedCourse('Course C', 150);
      free = await publishedCourse('Free course', 0);
      const bundle = await http()
        .post(`${API}/bundles`)
        .set(as('teacher'))
        .send({ title: 'B and C', price: 250, courseIds: [b, c] })
        .expect(201);
      bundleId = bundle.body.id;
      await http()
        .patch(`${API}/bundles/${bundleId}`)
        .set(as('teacher'))
        .send({ isPublished: true })
        .expect(200);
    });

    it('starts empty', async () => {
      expect(await cart('student')).toEqual({
        items: [],
        count: 0,
        checkout: { courseIds: [], bundleIds: [] },
        quote: null,
        quoteError: null,
      });
    });

    it('holds courses and bundles, priced like a quote', async () => {
      await addToCart('student', { courseId: a }).expect(201);
      await addToCart('student', { courseId: a }).expect(201); // idempotent
      const res = await addToCart('student', { bundleId }).expect(201);
      const body = res.body as CartBody;
      expect(body.count).toBe(2);
      expect(body.items.map((i) => [i.kind, i.available])).toEqual([
        ['course', true],
        ['bundle', true],
      ]);
      expect(body.checkout).toEqual({ courseIds: [a], bundleIds: [bundleId] });
      expect(body.quote?.total).toBe(450);

      // Same cart on another device (another session)
      const other = await http()
        .post(`${API}/auth/login`)
        .send({ email: 'student@test.com', password: 'Passw0rd!' })
        .expect(200);
      const elsewhere = await http()
        .get(`${API}/cart`)
        .set('Authorization', `Bearer ${other.body.accessToken}`)
        .expect(200);
      expect(elsewhere.body.count).toBe(2);
    });

    it('refuses what can not be bought', async () => {
      await addToCart('student', {}).expect(400);
      await addToCart('student', { courseId: a, bundleId }).expect(400);
      const freeRes = await addToCart('student', { courseId: free }).expect(
        400,
      );
      expect(freeRes.body.message).toBe(
        '"Free course" is free — enroll directly instead',
      );
      await addToCart('teacher', { courseId: a }).expect(400);
      await addToCart('student', {
        courseId: '00000000-0000-4000-8000-000000000000',
      }).expect(404);
    });

    it('flags items that stopped being available and explains a quote that can not be made', async () => {
      await addToCart('student2', { courseId: a }).expect(201);
      await addToCart('student2', { courseId: b }).expect(201);
      await http()
        .patch(`${API}/courses/${b}`)
        .set(as('teacher'))
        .send({ currency: 'USD' })
        .expect(200);
      const mixed = await cart('student2');
      expect(mixed.quote).toBeNull();
      expect(mixed.quoteError).toBe(
        'All courses in one order must use the same currency',
      );
      expect((await cart('student2', 'ar')).quoteError).not.toBe(
        mixed.quoteError,
      );
      await http()
        .patch(`${API}/courses/${b}`)
        .set(as('teacher'))
        .send({ currency: 'EGP' })
        .expect(200);

      await http()
        .post(`${API}/courses/${a}/archive`)
        .set(as('teacher'))
        .expect(200);
      const body = await cart('student2');
      expect(body.items.map((i) => [i.course?.id, i.problem])).toEqual([
        [a, 'unavailable'],
        [b, null],
      ]);
      expect(body.checkout.courseIds).toEqual([b]);
      expect(body.quote?.total).toBe(150);
      await http()
        .post(`${API}/courses/${a}/restore`)
        .set(as('teacher'))
        .expect(200);
    });

    it('empties itself of what gets bought', async () => {
      const { checkout } = await cart('student');
      const order = await http()
        .post(`${API}/orders/checkout`)
        .set(as('student'))
        .send(checkout)
        .expect(201);
      await http()
        .get(`${API}/payments/fake/${order.body.order.id}/complete`)
        .expect(200);
      await ctx.settle();
      expect((await cart('student')).count).toBe(0);
    });

    it('merges a visitor cart after login and removes items', async () => {
      const merged = await http()
        .post(`${API}/cart/merge`)
        .set(as('student2'))
        .send({
          courseIds: [a, c, free],
          bundleIds: [bundleId],
        })
        .expect(200);
      expect(merged.body.skipped).toBe(1); // the free course
      expect(merged.body.count).toBe(4); // b (already there), a, c, bundle

      const [first] = merged.body.items as CartBody['items'];
      const afterRemove = await http()
        .delete(`${API}/cart/items/${first.id}`)
        .set(as('student2'))
        .expect(200);
      expect(afterRemove.body.count).toBe(3);
      const cleared = await http()
        .delete(`${API}/cart`)
        .set(as('student2'))
        .expect(200);
      expect(cleared.body.count).toBe(0);
    });
  });

  it('tells the apps where to get help and what to show', async () => {
    const res = await http().get(`${API}/app/config`).expect(200);
    expect(res.body).toEqual({
      appName: expect.any(String),
      locales: ['en', 'ar'],
      support: { email: null, whatsapp: null, phone: null, url: null },
      legal: { termsUrl: null, privacyUrl: null, refundPolicyUrl: null },
      refunds: { requestDays: 14 },
      mobile: {
        minVersion: { ios: null, android: null },
        storeUrl: { ios: null, android: null },
      },
    });
  });

  describe('Review replies', () => {
    let courseId: string;
    let reviewId: string;

    beforeAll(async () => {
      courseId = await publishedCourse('Reviewed course', 0);
      await http()
        .post(`${API}/enrollments`)
        .set(as('student'))
        .send({ courseId })
        .expect(201);
      reviewId = (
        await http()
          .post(`${API}/reviews`)
          .set(as('student'))
          .send({ courseId, rating: 4, comment: 'Good, a bit fast.' })
          .expect(201)
      ).body.id;
    });

    it("lets the course's instructor answer, and tells the reviewer once", async () => {
      await http()
        .put(`${API}/reviews/${reviewId}/reply`)
        .set(as('teacher2'))
        .send({ body: 'Thanks!' })
        .expect(403);
      await http()
        .put(`${API}/reviews/${reviewId}/reply`)
        .set(as('student'))
        .send({ body: 'Thanks!' })
        .expect(403);
      const res = await http()
        .put(`${API}/reviews/${reviewId}/reply`)
        .set(as('teacher'))
        .send({ body: 'Thanks! Section 3 now has slower videos.' })
        .expect(200);
      expect(res.body).toMatchObject({
        instructorReply: 'Thanks! Section 3 now has slower videos.',
        instructorReplyAt: expect.any(String),
      });
      await http()
        .put(`${API}/reviews/${reviewId}/reply`)
        .set(as('teacher'))
        .send({ body: 'Thanks! Section 3 has slower videos now.' })
        .expect(200);

      await ctx.settle();
      const inbox = await http()
        .get(`${API}/notifications/me`)
        .set(as('student'))
        .expect(200);
      const replies = (
        inbox.body.data as { title: string; data: Record<string, string> }[]
      ).filter((n) => n.title === 'Your review got a reply');
      expect(replies).toEqual([
        expect.objectContaining({
          data: { type: 'review_reply', reviewId, courseId },
        }),
      ]);
    });

    it('shows replies on the course and lists unanswered reviews', async () => {
      const list = await http()
        .get(`${API}/reviews/course/${courseId}`)
        .expect(200);
      expect(list.body.data[0].instructorReply).toBe(
        'Thanks! Section 3 has slower videos now.',
      );
      const unreplied = await http()
        .get(`${API}/reviews/course/${courseId}?unreplied=true`)
        .expect(200);
      expect(unreplied.body.data).toEqual([]);
    });

    it('can be removed by the instructor or an admin', async () => {
      await http()
        .delete(`${API}/reviews/${reviewId}/reply`)
        .set(as('student'))
        .expect(403);
      const res = await http()
        .delete(`${API}/reviews/${reviewId}/reply`)
        .set(as('admin'))
        .expect(200);
      expect(res.body.instructorReply).toBeNull();
      const log = await http()
        .get(`${API}/admin/audit-logs?action=review.reply_deleted`)
        .set(as('admin'))
        .expect(200);
      expect(log.body.data[0]).toMatchObject({ targetId: reviewId });
    });
  });
});
