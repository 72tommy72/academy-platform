/**
 * Phase 4 features end to end: search, wishlist, coupons, checkout &
 * payments (dev gateway + signed Paymob webhook), refunds, quizzes,
 * certificates, Q&A, protected video, dashboards.
 */
import { Role } from '../src/common/enums/role.enum';
import { computePaymobHmac } from '../src/modules/commerce/payments/paymob-hmac';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Features (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;

  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);

  const titles = async (who: string) =>
    (
      await http().get(`${API}/notifications/me?limit=100`).set(as(who))
    ).body.data.map((n: { title: string }) => n.title) as string[];

  /** Creates a course with one article lesson, submits it and approves it. */
  async function publishedCourse(
    teacher: string,
    title: string,
    extra: Record<string, unknown> = {},
  ) {
    const course = await http()
      .post(`${API}/courses`)
      .set(as(teacher))
      .send({ title, description: DESCRIPTION, categoryId, ...extra })
      .expect(201);
    const section = await http()
      .post(`${API}/courses/${course.body.id}/sections`)
      .set(as(teacher))
      .send({ title: 'Content' })
      .expect(201);
    const lesson = await http()
      .post(`${API}/sections/${section.body.id}/lessons`)
      .set(as(teacher))
      .field('title', 'Reading')
      .field('type', 'article')
      .field('content', 'Some useful content')
      .expect(201);
    await http()
      .post(`${API}/courses/${course.body.id}/submit`)
      .set(as(teacher))
      .expect(200);
    await http()
      .post(`${API}/courses/${course.body.id}/approve`)
      .set(as('admin'))
      .expect(200);
    return {
      id: course.body.id as string,
      sectionId: section.body.id as string,
      lessonId: lesson.body.id as string,
    };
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
        .send({ name: 'Dev' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  // ---------------------------------------------------------------------------
  describe('Full-text search', () => {
    beforeAll(async () => {
      await publishedCourse('teacher', 'Docker from scratch');
      await publishedCourse('teacher', 'Kubernetes basics', {
        subtitle: 'Deploy what you built with docker',
      });
      await publishedCourse('teacher2', 'مقدمة في البرمجة');
      await publishedCourse('teacher2', 'البرمجة بلغة Node.js');
    });

    const search = (q: string) =>
      http()
        .get(`${API}/courses?search=${encodeURIComponent(q)}`)
        .expect(200)
        .then(
          (r) => r.body.data.map((c: { title: string }) => c.title) as string[],
        );

    it('matches word prefixes, case-insensitively', async () => {
      expect(await search('NODE')).toEqual(['البرمجة بلغة Node.js']);
      expect(await search('kube')).toEqual(['Kubernetes basics']);
    });

    it('ranks title matches above subtitle matches', async () => {
      expect(await search('docker')).toEqual([
        'Docker from scratch',
        'Kubernetes basics',
      ]);
    });

    it('normalises Arabic spelling (ة/ه, أ/ا, diacritics)', async () => {
      expect(await search('مقدمه')).toEqual(['مقدمة في البرمجة']);
      expect(await search('البرمجة')).toHaveLength(2);
      expect(await search('البَرْمَجة')).toHaveLength(2);
    });

    it('never fails on odd input', async () => {
      expect(await search("'; DROP TABLE courses; --")).toEqual([]);
      expect(await search('!!! & | :*')).toEqual([]);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Commerce', () => {
    let paid: { id: string; lessonId: string };
    let paid2: { id: string };
    let orderId: string;
    let couponId: string;

    beforeAll(async () => {
      paid = await publishedCourse('teacher', 'Paid masterclass', {
        price: 500,
      });
      paid2 = await publishedCourse('teacher', 'Second paid course', {
        price: 300,
      });
    });

    it('wishlist: idempotent add, flag on the course page', async () => {
      await http()
        .post(`${API}/wishlist`)
        .set(as('student'))
        .send({ courseId: paid.id })
        .expect(201);
      await http()
        .post(`${API}/wishlist`)
        .set(as('student'))
        .send({ courseId: paid.id })
        .expect(201);
      const list = await http()
        .get(`${API}/wishlist`)
        .set(as('student'))
        .expect(200);
      expect(list.body.meta.total).toBe(1);
      expect(list.body.data[0].course).toMatchObject({
        id: paid.id,
        price: 500,
      });

      const page = await http()
        .get(`${API}/courses/${paid.id}`)
        .set(as('student'));
      expect(page.body.viewer.inWishlist).toBe(true);
    });

    it('coupons: instructors only for their own courses', async () => {
      await http()
        .post(`${API}/coupons`)
        .set(as('teacher2'))
        .send({
          code: 'STEAL50',
          type: 'percentage',
          value: 50,
          courseId: paid.id,
        })
        .expect(403);
      // Without a course: every course of this instructor, never site-wide
      const allMine = await http()
        .post(`${API}/coupons`)
        .set(as('teacher'))
        .send({ code: 'SITEWIDE', type: 'percentage', value: 10 })
        .expect(201);
      expect(allMine.body).toMatchObject({
        courseId: null,
        teacherId: ctx.sessions.teacher.id,
      });
      await http()
        .delete(`${API}/coupons/${allMine.body.id}`)
        .set(as('teacher'))
        .expect(200);
      await http()
        .post(`${API}/coupons`)
        .set(as('teacher'))
        .send({
          code: 'NEGATIVE',
          type: 'fixed',
          value: -500,
          currency: 'EGP',
          courseId: paid.id,
        })
        .expect(400);
      await http()
        .post(`${API}/coupons`)
        .set(as('teacher'))
        .send({
          code: 'TOOMUCH',
          type: 'percentage',
          value: 150,
          courseId: paid.id,
        })
        .expect(400);

      couponId = (
        await http()
          .post(`${API}/coupons`)
          .set(as('teacher'))
          .send({
            code: 'launch20',
            type: 'percentage',
            value: 20,
            courseId: paid.id,
          })
          .expect(201)
      ).body.id;
      await http()
        .post(`${API}/coupons`)
        .set(as('admin'))
        .send({ code: 'LAUNCH20', type: 'fixed', value: 10, currency: 'EGP' })
        .expect(409);
      await http()
        .post(`${API}/coupons`)
        .set(as('admin'))
        .send({
          code: 'FREEBIE',
          type: 'percentage',
          value: 100,
          maxRedemptions: 1,
        })
        .expect(201);
    });

    it('quotes a cart with and without a coupon', async () => {
      const plain = await http()
        .post(`${API}/orders/quote`)
        .set(as('student'))
        .send({ courseIds: [paid.id, paid2.id] })
        .expect(200);
      expect(plain.body).toMatchObject({
        subtotal: 800,
        discount: 0,
        total: 800,
        currency: 'EGP',
      });

      const discounted = await http()
        .post(`${API}/orders/quote`)
        .set(as('student'))
        .send({ courseIds: [paid.id, paid2.id], couponCode: 'Launch20' })
        .expect(200);
      expect(discounted.body).toMatchObject({
        subtotal: 800,
        discount: 100,
        total: 700,
      });
      expect(discounted.body.items[0]).toMatchObject({
        price: 500,
        discount: 100,
        finalPrice: 400,
      });
      expect(discounted.body.items[1]).toMatchObject({
        price: 300,
        discount: 0,
        finalPrice: 300,
      });
    });

    it('refuses carts that make no sense', async () => {
      const free = (await http().get(`${API}/courses?search=docker`)).body
        .data[0].id;
      await http()
        .post(`${API}/orders/quote`)
        .set(as('teacher'))
        .send({ courseIds: [paid.id] })
        .expect(400); // own
      await http()
        .post(`${API}/orders/quote`)
        .set(as('student'))
        .send({ courseIds: [free] })
        .expect(400); // free
      await http()
        .post(`${API}/orders/quote`)
        .set(as('student'))
        .send({ courseIds: ['00000000-0000-4000-8000-000000000000'] })
        .expect(404);
      await http()
        .post(`${API}/orders/quote`)
        .set(as('student'))
        .send({ courseIds: [paid.id], couponCode: 'NOPE99' })
        .expect(400);
    });

    it('checkout creates a pending order with a payment link', async () => {
      const res = await http()
        .post(`${API}/orders/checkout`)
        .set(as('student'))
        .send({ courseIds: [paid.id], couponCode: 'LAUNCH20' })
        .expect(201);
      orderId = res.body.order.id;
      expect(res.body.order).toMatchObject({
        status: 'pending',
        total: 400,
        couponCode: 'LAUNCH20',
        provider: 'fake',
      });
      expect(res.body.checkoutUrl).toBe(
        `http://api.test/api/v1/payments/fake/${orderId}/complete?result=success`,
      );
      await http()
        .get(`${API}/lessons/${paid.lessonId}`)
        .set(as('student'))
        .expect(403);
    });

    it('a declined payment fails the order; a later success still completes it', async () => {
      const declined = await http()
        .get(`${API}/payments/fake/${orderId}/complete?result=failure`)
        .expect(200);
      expect(declined.body.status).toBe('failed');

      const ok = await http()
        .get(`${API}/payments/fake/${orderId}/complete`)
        .expect(200);
      expect(ok.body.status).toBe('paid');
      // Idempotent: a duplicate callback changes nothing
      await http().get(`${API}/payments/fake/${orderId}/complete`).expect(200);

      const orders = await http()
        .get(`${API}/orders/me`)
        .set(as('student'))
        .expect(200);
      expect(orders.body.data[0]).toMatchObject({
        id: orderId,
        status: 'paid',
      });
      expect(orders.body.data[0].paidAt).toBeTruthy();
    });

    it('payment grants access, clears the wishlist and notifies everyone', async () => {
      await http()
        .get(`${API}/lessons/${paid.lessonId}`)
        .set(as('student'))
        .expect(200);
      const wishlist = await http().get(`${API}/wishlist`).set(as('student'));
      expect(wishlist.body.meta.total).toBe(0);
      expect(await titles('student')).toContain('Payment received');
      expect(await titles('teacher')).toContain('New sale 💰');

      const enrollments = await http()
        .get(`${API}/enrollments/course/${paid.id}`)
        .set(as('teacher'));
      expect(enrollments.body.meta.total).toBe(1);
    });

    it('a coupon works once per student', async () => {
      await http()
        .post(`${API}/orders/quote`)
        .set(as('student'))
        .send({ courseIds: [paid2.id], couponCode: 'FREEBIE' })
        .expect(200);
      const coupons = await http()
        .get(`${API}/coupons`)
        .set(as('teacher'))
        .expect(200);
      expect(
        coupons.body.data.find((c: { id: string }) => c.id === couponId)
          .redemptionsCount,
      ).toBe(1);
      await http()
        .delete(`${API}/coupons/${couponId}`)
        .set(as('teacher'))
        .expect(409); // used
    });

    it('a 100% coupon completes the order without payment', async () => {
      const res = await http()
        .post(`${API}/orders/checkout`)
        .set(as('student'))
        .send({ courseIds: [paid2.id], couponCode: 'FREEBIE' })
        .expect(201);
      expect(res.body.checkoutUrl).toBeNull();
      expect(res.body.order).toMatchObject({
        status: 'paid',
        total: 0,
        provider: 'free',
      });
      await http()
        .post(`${API}/orders/quote`)
        .set(as('student2'))
        .send({ courseIds: [paid2.id], couponCode: 'FREEBIE' })
        .expect(400); // max redemptions reached
    });

    it('orders are private; pending orders can be cancelled', async () => {
      await http()
        .get(`${API}/orders/${orderId}`)
        .set(as('student2'))
        .expect(404);
      await http().get(`${API}/orders/${orderId}`).set(as('admin')).expect(200);
      await http().get(`${API}/orders`).set(as('student')).expect(403);
      await http()
        .post(`${API}/orders/${orderId}/cancel`)
        .set(as('student'))
        .expect(409);

      const pending = await http()
        .post(`${API}/orders/checkout`)
        .set(as('student2'))
        .send({ courseIds: [paid2.id] })
        .expect(201);
      const cancelled = await http()
        .post(`${API}/orders/${pending.body.order.id}/cancel`)
        .set(as('student2'))
        .expect(200);
      expect(cancelled.body.status).toBe('cancelled');
    });

    describe('Paymob webhook', () => {
      let pendingId: string;
      const sign = (obj: Record<string, unknown>) =>
        computePaymobHmac(obj, 'test_hmac_secret');
      const transaction = (overrides: Record<string, unknown> = {}) => ({
        id: 987654,
        pending: false,
        amount_cents: 50000,
        success: true,
        is_auth: false,
        is_capture: false,
        is_standalone_payment: true,
        is_voided: false,
        is_refunded: false,
        is_3d_secure: true,
        integration_id: 4569876,
        has_parent_transaction: false,
        error_occured: false,
        currency: 'EGP',
        created_at: '2026-09-24T12:00:00.000000',
        owner: 12345,
        order: { id: 321, merchant_order_id: pendingId },
        source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
        ...overrides,
      });
      const send = (obj: Record<string, unknown>, hmac: string) =>
        http()
          .post(`${API}/payments/paymob/webhook?hmac=${hmac}`)
          .send({ type: 'TRANSACTION', obj });
      const statusOf = async (id: string): Promise<string> =>
        (await http().get(`${API}/orders/${id}`).set(as('admin'))).body.status;

      /** Simulates what Paymob checkout stores: provider + Paymob order id. */
      const asPaymobOrder = (id: string, paymobOrderId: string) =>
        ctx.db.query(
          `UPDATE orders SET provider = 'paymob', "providerOrderId" = $2 WHERE id = $1`,
          [id, paymobOrderId],
        );

      beforeAll(async () => {
        pendingId = (
          await http()
            .post(`${API}/orders/checkout`)
            .set(as('student2'))
            .send({ courseIds: [paid.id] })
            .expect(201)
        ).body.order.id;
        await asPaymobOrder(pendingId, '321');
      });

      it('rejects callbacks with a wrong signature', async () => {
        await send(transaction(), 'deadbeef').expect(401);
        await send(
          transaction({ amount_cents: 1 }),
          sign(transaction()),
        ).expect(401);
        expect(await statusOf(pendingId)).toBe('pending');
      });

      it('refuses a genuine callback whose amount does not match the order', async () => {
        const tx = transaction({ amount_cents: 100 });
        const res = await send(tx, sign(tx)).expect(200);
        expect(res.body.status).toBe('failed');
      });

      it('a valid signed success callback pays the order', async () => {
        const tx = transaction();
        const res = await send(tx, sign(tx)).expect(200);
        expect(res.body.status).toBe('paid');
        const order = await http()
          .get(`${API}/orders/${pendingId}`)
          .set(as('student2'));
        expect(order.body).toMatchObject({
          status: 'paid',
          providerTransactionId: '987654',
        });
        await http()
          .get(`${API}/lessons/${paid.lessonId}`)
          .set(as('student2'))
          .expect(200);
      });

      it('a signed payment cannot be replayed to pay another order', async () => {
        const victim: string = (
          await http()
            .post(`${API}/orders/checkout`)
            .set(as('student2'))
            .send({ courseIds: [paid2.id] })
            .expect(201)
        ).body.order.id;
        await asPaymobOrder(victim, '322');

        // merchant_order_id is not signed: pointing it at another order is ignored
        const retargeted = transaction({
          order: { id: 321, merchant_order_id: victim },
        });
        const a = await send(retargeted, sign(retargeted)).expect(200);
        expect(a.body.ignored).toBe('unknown order');

        // even a correctly signed callback can't reuse a transaction id
        const reused = transaction({
          amount_cents: 30000,
          order: { id: 322, merchant_order_id: victim },
        });
        const b = await send(reused, sign(reused)).expect(200);
        expect(b.body.ignored).toBe('transaction already used');
        expect(await statusOf(victim)).toBe('pending');

        await http()
          .post(`${API}/orders/${victim}/cancel`)
          .set(as('student2'))
          .expect(200);
      });
    });

    it('admin refunds remove access and notify the buyer', async () => {
      await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('teacher'))
        .expect(403);
      const res = await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .expect(200);
      expect(res.body.status).toBe('refunded');
      await http()
        .get(`${API}/lessons/${paid.lessonId}`)
        .set(as('student'))
        .expect(403);
      expect(await titles('student')).toContain('Order refunded');
    });

    it('instructor dashboard shows sales, revenue and platform fee', async () => {
      const res = await http()
        .get(`${API}/dashboard/instructor`)
        .set(as('teacher'))
        .expect(200);
      // Paid orders left: FREEBIE (0) + webhook order (500); the refunded one doesn't count
      expect(res.body.revenue).toEqual([
        {
          currency: 'EGP',
          sales: 2,
          gross: 500,
          affiliateCommissions: 0,
          platformFeePercent: 20,
          net: 400,
          subscriptionEarnings: 0,
        },
      ]);
      const masterclass = res.body.perCourse.find(
        (c: { id: string }) => c.id === paid.id,
      );
      expect(masterclass).toMatchObject({
        revenue: 500,
        sales: 1,
        studentsCount: 1,
      });
      expect(res.body.monthly).toHaveLength(12);
      await http()
        .get(`${API}/dashboard/instructor`)
        .set(as('student'))
        .expect(403);
    });

    it('admin dashboard aggregates the platform', async () => {
      const res = await http()
        .get(`${API}/dashboard/admin`)
        .set(as('admin'))
        .expect(200);
      expect(res.body.users.byRole).toMatchObject({
        instructor: 2,
        student: 2,
        admin: 1,
      });
      // The declined and the amount-mismatch orders were both paid afterwards.
      expect(res.body.orders.byStatus).toEqual({
        paid: 2,
        refunded: 1,
        cancelled: 2,
      });
      expect(res.body.revenue[0]).toMatchObject({
        currency: 'EGP',
        total: 500,
        platformFee: 100,
      });
      await http().get(`${API}/dashboard/admin`).set(as('teacher')).expect(403);
    });

    it('public instructor profile', async () => {
      const res = await http()
        .get(`${API}/instructors/${ctx.sessions.teacher.id}`)
        .expect(200);
      expect(res.body).toMatchObject({
        userName: 'teacher',
        stats: { courses: 4 },
      });
      expect(JSON.stringify(res.body)).not.toMatch(/email|password/);
      await http()
        .get(`${API}/instructors/${ctx.sessions.student.id}`)
        .expect(404);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Quizzes & certificates', () => {
    let courseId: string;
    let articleId: string;
    let quizId: string;
    let questionIds: string[];
    let certificateId: string;
    let certificateCode: string;

    it('quiz lessons need questions before the course can be reviewed', async () => {
      courseId = (
        await http()
          .post(`${API}/courses`)
          .set(as('teacher2'))
          .send({
            title: 'دورة الاختبارات',
            description: DESCRIPTION,
            categoryId,
          })
          .expect(201)
      ).body.id;
      const section = (
        await http()
          .post(`${API}/courses/${courseId}/sections`)
          .set(as('teacher2'))
          .send({ title: 'Only section' })
      ).body.id;
      articleId = (
        await http()
          .post(`${API}/sections/${section}/lessons`)
          .set(as('teacher2'))
          .field('title', 'Read me')
          .field('type', 'article')
          .field('content', 'Theory')
          .expect(201)
      ).body.id;
      const quiz = await http()
        .post(`${API}/sections/${section}/lessons`)
        .set(as('teacher2'))
        .field('title', 'Check yourself')
        .field('type', 'quiz')
        .expect(201);
      quizId = quiz.body.id;
      expect(quiz.body.passingScore).toBe(70);

      const res = await http()
        .post(`${API}/courses/${courseId}/submit`)
        .set(as('teacher2'))
        .expect(422);
      expect(res.body.message).toContain(
        'Quiz "Check yourself" has no questions',
      );
    });

    it('owners write the quiz; answers are validated', async () => {
      await http()
        .put(`${API}/lessons/${quizId}/quiz`)
        .set(as('teacher2'))
        .send({
          questions: [{ prompt: 'Broken?', options: ['a', 'b'], correct: [5] }],
        })
        .expect(400);
      await http()
        .put(`${API}/lessons/${quizId}/quiz`)
        .set(as('teacher'))
        .send({
          questions: [
            { prompt: 'Not mine', options: ['a', 'b'], correct: [0] },
          ],
        })
        .expect(403);

      const res = await http()
        .put(`${API}/lessons/${quizId}/quiz`)
        .set(as('teacher2'))
        .send({
          passingScore: 50,
          questions: [
            {
              prompt: 'Which one is a runtime?',
              options: ['Node.js', 'CSS'],
              correct: [0],
              explanation: 'Node runs JS.',
            },
            {
              prompt: 'Pick the databases',
              options: ['Postgres', 'HTML', 'MongoDB'],
              correct: [0, 2],
            },
          ],
        })
        .expect(200);
      questionIds = res.body.questions.map((q: { id: string }) => q.id);
      expect(res.body.questions[1]).toMatchObject({
        multiple: true,
        correctOptionIds: ['a', 'c'],
      });

      await http()
        .post(`${API}/courses/${courseId}/submit`)
        .set(as('teacher2'))
        .expect(200);
      await http()
        .post(`${API}/courses/${courseId}/approve`)
        .set(as('admin'))
        .expect(200);
      await http()
        .post(`${API}/enrollments`)
        .set(as('student'))
        .send({ courseId })
        .expect(201);
    });

    it('students never see the correct answers before answering', async () => {
      const lesson = await http()
        .get(`${API}/lessons/${quizId}`)
        .set(as('student'))
        .expect(200);
      expect(lesson.body.quiz).toMatchObject({
        passingScore: 50,
        attemptsCount: 0,
        passed: false,
      });
      expect(lesson.body.quiz.questions).toHaveLength(2);
      expect(JSON.stringify(lesson.body)).not.toMatch(/correctOptionIds/);
      await http()
        .get(`${API}/lessons/${quizId}/quiz`)
        .set(as('student'))
        .expect(403);
      await http()
        .post(`${API}/lessons/${quizId}/complete`)
        .set(as('student'))
        .expect(400); // must pass the quiz
    });

    it('grades attempts; passing completes the lesson', async () => {
      const failed = await http()
        .post(`${API}/lessons/${quizId}/quiz/attempts`)
        .set(as('student'))
        .send({ answers: [{ questionId: questionIds[0], optionIds: ['b'] }] })
        .expect(201);
      expect(failed.body).toMatchObject({
        score: 0,
        passed: false,
        courseProgress: null,
      });
      // A failed attempt never reveals the answer key
      expect(failed.body.results).toEqual([
        { questionId: questionIds[0], correct: false },
        { questionId: questionIds[1], correct: false },
      ]);

      const partial = await http()
        .post(`${API}/lessons/${quizId}/quiz/attempts`)
        .set(as('student'))
        .send({
          answers: [
            { questionId: questionIds[0], optionIds: ['a'] },
            { questionId: questionIds[1], optionIds: ['a'] }, // missing "c"
          ],
        })
        .expect(201);
      expect(partial.body).toMatchObject({ score: 50, passed: true });
      expect(partial.body.results[0]).toMatchObject({
        correct: true,
        correctOptionIds: ['a'],
        explanation: 'Node runs JS.',
      });
      expect(partial.body.courseProgress).toMatchObject({
        progressPercent: 50,
      });

      await http()
        .post(`${API}/lessons/${quizId}/quiz/attempts`)
        .set(as('student2'))
        .send({ answers: [] })
        .expect(403);
      const attempts = await http()
        .get(`${API}/lessons/${quizId}/quiz/attempts`)
        .set(as('student'));
      expect(attempts.body).toHaveLength(2);
    });

    it('completing the course issues a certificate', async () => {
      await http()
        .post(`${API}/lessons/${articleId}/complete`)
        .set(as('student'))
        .expect(200);
      expect(await titles('student')).toContain('Your certificate is ready');

      const mine = await http()
        .get(`${API}/certificates/me`)
        .set(as('student'))
        .expect(200);
      expect(mine.body.meta.total).toBe(1);
      certificateId = mine.body.data[0].id;
      certificateCode = mine.body.data[0].code;
      expect(certificateCode).toMatch(/^LMS-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(mine.body.data[0]).toMatchObject({
        studentName: 'student',
        courseTitle: 'دورة الاختبارات',
        instructorName: 'teacher2',
      });
    });

    it('certificates can be verified publicly, without private data', async () => {
      const res = await http()
        .get(`${API}/certificates/verify/${certificateCode.toLowerCase()}`)
        .expect(200);
      expect(res.body).toMatchObject({
        valid: true,
        code: certificateCode,
        studentName: 'student',
      });
      expect(res.body.userId).toBeUndefined();
      await http().get(`${API}/certificates/verify/LMS-XXXX-XXXX`).expect(404);
    });

    it('certificate PDFs download for the owner and via the public code', async () => {
      const pdf = await http()
        .get(`${API}/certificates/${certificateId}/pdf`)
        .set(as('student'))
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(pdf.headers['content-type']).toMatch(/application\/pdf/);
      expect(pdf.headers['content-disposition']).toMatch(
        /attachment; filename="certificate-LMS-/,
      );
      expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

      await http()
        .get(`${API}/certificates/${certificateId}/pdf`)
        .set(as('student2'))
        .expect(404);
      await http()
        .get(`${API}/certificates/verify/${certificateCode}/pdf`)
        .expect(200);
    });

    it('certificates are issued only once', async () => {
      await http()
        .delete(`${API}/lessons/${articleId}/complete`)
        .set(as('student'))
        .expect(200);
      await http()
        .post(`${API}/lessons/${articleId}/complete`)
        .set(as('student'))
        .expect(200);
      const mine = await http()
        .get(`${API}/certificates/me`)
        .set(as('student'));
      expect(mine.body.meta.total).toBe(1);
    });

    // -------------------------------------------------------------------------
    describe('Q&A', () => {
      let questionId: string;
      let answerId: string;

      it('only participants can ask; the instructor is notified', async () => {
        await http()
          .post(`${API}/courses/${courseId}/questions`)
          .set(as('student2'))
          .send({
            title: 'Can I join?',
            body: 'I am not enrolled in this course.',
          })
          .expect(403);
        const res = await http()
          .post(`${API}/courses/${courseId}/questions`)
          .set(as('student'))
          .send({
            title: 'Question about the quiz',
            body: 'Why is MongoDB considered a database here?',
            lessonId: quizId,
          })
          .expect(201);
        questionId = res.body.id;
        expect(res.body.author).toEqual({
          id: ctx.sessions.student.id,
          userName: 'student',
          avatar: null,
          avatarVariants: null,
        });
        expect(await titles('teacher2')).toContain('New question');
      });

      it('instructor answers are highlighted; the author is notified', async () => {
        const answer = await http()
          .post(`${API}/questions/${questionId}/answers`)
          .set(as('teacher2'))
          .send({ body: 'Because it stores and queries data.' })
          .expect(201);
        answerId = answer.body.id;
        expect(answer.body.isInstructor).toBe(true);
        expect(await titles('student')).toContain('New answer');
      });

      it('the asker accepts an answer; the thread is resolved', async () => {
        await http()
          .post(`${API}/answers/${answerId}/accept`)
          .set(as('teacher'))
          .expect(403);
        const res = await http()
          .post(`${API}/answers/${answerId}/accept`)
          .set(as('student'))
          .expect(200);
        expect(res.body).toMatchObject({
          isResolved: true,
          acceptedAnswerId: answerId,
          answersCount: 1,
        });

        const open = await http()
          .get(`${API}/courses/${courseId}/questions?unresolved=true`)
          .set(as('student'))
          .expect(200);
        expect(open.body.meta.total).toBe(0);
        await http()
          .get(`${API}/courses/${courseId}/questions`)
          .set(as('student2'))
          .expect(403);
      });

      it('moderation: the instructor can delete posts, others cannot', async () => {
        await http()
          .delete(`${API}/answers/${answerId}`)
          .set(as('student2'))
          .expect(403);
        await http()
          .delete(`${API}/answers/${answerId}`)
          .set(as('teacher2'))
          .expect(200);
        const thread = await http()
          .get(`${API}/questions/${questionId}`)
          .set(as('student'));
        expect(thread.body).toMatchObject({
          answersCount: 0,
          isResolved: false,
          answers: [],
        });
      });
    });
  });

  // ---------------------------------------------------------------------------
  describe('Protected video delivery', () => {
    it('lesson videos are served through signed URLs only', async () => {
      const course = (
        await http()
          .post(`${API}/courses`)
          .set(as('teacher'))
          .send({ title: 'Video course', description: DESCRIPTION, categoryId })
      ).body.id;
      const section = (
        await http()
          .post(`${API}/courses/${course}/sections`)
          .set(as('teacher'))
          .send({ title: 'Section 1' })
      ).body.id;
      const lesson = await http()
        .post(`${API}/sections/${section}/lessons`)
        .set(as('teacher'))
        .field('title', 'Watch me')
        .attach('video', Buffer.from('mp4'), {
          filename: 'v.mp4',
          contentType: 'video/mp4',
        })
        .expect(201);
      expect(lesson.body.videoDelivery).toBe('authenticated');

      const view = async () =>
        (
          await http()
            .get(`${API}/lessons/${lesson.body.id}`)
            .set(as('teacher'))
            .expect(200)
        ).body as {
          videoUrl: string;
          hlsUrl: string | null;
          publicId?: string;
        };
      const before = await view();
      expect(before.videoUrl).toMatch(
        /^https:\/\/cdn\.test\/video\/authenticated\/s--signed--\/.+\.mp4$/,
      );
      expect(before.hlsUrl).toBeNull(); // HLS still being prepared
      expect(before.publicId).toBeUndefined();

      const [{ publicId }] = await ctx.db.query<{ publicId: string }[]>(
        `SELECT "publicId" FROM lessons WHERE id = $1`,
        [lesson.body.id],
      );
      await ctx
        .cloudinaryNotify({
          notification_type: 'eager',
          public_id: publicId,
          eager: [{ transformation: 'sp_auto/m3u8' }],
        })
        .expect(200);
      expect((await view()).hlsUrl).toMatch(
        /^https:\/\/cdn\.test\/video\/authenticated\/s--signed--\/.+\.m3u8$/,
      );
    });
  });
});
