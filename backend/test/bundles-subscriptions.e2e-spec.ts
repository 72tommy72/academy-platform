/**
 * Course bundles and prepaid subscriptions: pricing, access, earnings and
 * refunds, behind their feature flags.
 */
import { Role } from '../src/common/enums/role.enum';
import { SubscriptionsService } from '../src/modules/subscriptions/subscriptions.service';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Bundles & subscriptions (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const idOf = (who: string) => ctx.sessions[who].id;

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
    return { id: course.body.id as string, lessonId: lesson.body.id as string };
  }

  const pay = async (who: string, body: object, path = 'orders/checkout') => {
    const checkout = await http()
      .post(`${API}/${path}`)
      .set(as(who))
      .send(body)
      .expect(201);
    await http()
      .get(`${API}/payments/fake/${checkout.body.order.id}/complete`)
      .expect(200);
    return checkout.body.order as {
      id: string;
      total: number;
      items: {
        courseId: string;
        bundleId: string;
        finalPrice: number;
        kind: string;
      }[];
    };
  };
  const enrolled = async (who: string, courseId: string) =>
    (
      await ctx.db.query<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM enrollments WHERE "studentId" = $1 AND "courseId" = $2`,
        [idOf(who), courseId],
      )
    )[0].n === 1;

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('rival', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('owner');
    await ctx.signUp('subscriber');
    await ctx.signUp('latecomer');
    await ctx.signUp('lapsed');
    await ctx.createAdmin('admin');
    categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Growth' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  // ---------------------------------------------------------------------------
  describe('Bundles', () => {
    let a: { id: string };
    let b: { id: string };
    let bundle: { id: string; slug: string };

    beforeAll(async () => {
      a = await publishedCourse('teacher', 'Course A', { price: 200 });
      b = await publishedCourse('teacher', 'Course B', { price: 100 });
    });

    it('lets instructors bundle their own courses below their total price', async () => {
      const other = await publishedCourse('rival', 'Rival course', {
        price: 50,
      });
      await http()
        .post(`${API}/bundles`)
        .set(as('teacher'))
        .send({ title: 'Mixed', price: 100, courseIds: [a.id, other.id] })
        .expect(400);
      await http()
        .post(`${API}/bundles`)
        .set(as('teacher'))
        .send({ title: 'Too dear', price: 300, courseIds: [a.id, b.id] })
        .expect(400)
        .expect((res) => {
          expect(res.body.message).toBe(
            "The bundle price must be lower than the courses' total (300 EGP)",
          );
        });
      await http()
        .post(`${API}/bundles`)
        .set(as('student'))
        .send({ title: 'Nope', price: 10, courseIds: [a.id, b.id] })
        .expect(403);

      const res = await http()
        .post(`${API}/bundles`)
        .set(as('teacher'))
        .send({ title: 'Full stack pack', price: 240, courseIds: [a.id, b.id] })
        .expect(201);
      expect(res.body).toMatchObject({
        price: 240,
        currency: 'EGP',
        listPrice: 300,
        savings: 60,
        savingsPercent: 20,
        isPublished: false,
      });
      bundle = res.body;
    });

    it('lists only published bundles', async () => {
      await http().get(`${API}/bundles/${bundle.id}`).expect(404);
      await http()
        .patch(`${API}/bundles/${bundle.id}`)
        .set(as('teacher'))
        .send({ isPublished: true })
        .expect(200);
      const list = await http().get(`${API}/bundles`).expect(200);
      expect(list.body.data.map((x: { id: string }) => x.id)).toEqual([
        bundle.id,
      ]);
      const page = await http()
        .get(`${API}/bundles/${bundle.slug}`)
        .expect(200);
      expect(page.body.courses.map((c: { id: string }) => c.id)).toEqual([
        a.id,
        b.id,
      ]);
    });

    it('sells the courses at the bundle price, split in proportion', async () => {
      const order = await pay('student', { bundleIds: [bundle.id] });
      expect(order.total).toBe(240);
      expect(
        order.items.map((i) => [i.courseId, i.bundleId, i.finalPrice]),
      ).toEqual([
        [a.id, bundle.id, 160],
        [b.id, bundle.id, 80],
      ]);
      expect(await enrolled('student', a.id)).toBe(true);
      expect(await enrolled('student', b.id)).toBe(true);

      // Each instructor share comes from its course's part of the bundle price
      const earnings = await ctx.db.query<
        { courseId: string; gross: string; net: string }[]
      >(
        `SELECT "courseId", gross, net FROM earnings WHERE "orderId" = $1 ORDER BY gross DESC`,
        [order.id],
      );
      expect(
        earnings.map((e) => [e.courseId, Number(e.gross), Number(e.net)]),
      ).toEqual([
        [a.id, 160, 128],
        [b.id, 80, 64],
      ]);
    });

    it('charges less when the buyer already owns some of the courses', async () => {
      await pay('owner', { courseIds: [a.id] });
      const page = await http()
        .get(`${API}/bundles/${bundle.id}`)
        .set(as('owner'))
        .expect(200);
      expect(page.body.viewer).toEqual({ ownedCourseIds: [a.id], price: 80 });
      const order = await pay('owner', { bundleIds: [bundle.id] });
      expect(order.items.map((i) => [i.courseId, i.finalPrice])).toEqual([
        [b.id, 80],
      ]);

      await http()
        .post(`${API}/orders/checkout`)
        .set(as('owner'))
        .send({ bundleIds: [bundle.id] })
        .expect(400);
    });

    it('splits by the prices the bundle was built with, whatever they are today', async () => {
      const setPrice = (courseId: string, price: number) =>
        http()
          .patch(`${API}/courses/${courseId}`)
          .set(as('teacher'))
          .send({ price })
          .expect(200);
      await setPrice(a.id, 2000);
      // Editing only the text of the bundle keeps the agreed split
      await http()
        .patch(`${API}/bundles/${bundle.id}`)
        .set(as('teacher'))
        .send({ title: 'Full stack pack (2026)' })
        .expect(200);
      const order = await pay('latecomer', { bundleIds: [bundle.id] });
      expect(order.items.map((i) => [i.courseId, i.finalPrice])).toEqual([
        [a.id, 160],
        [b.id, 80],
      ]);
      await setPrice(a.id, 200);

      // Cheaper as separate courses now (200 + 10 < 240): not on sale
      await setPrice(b.id, 10);
      await http().get(`${API}/bundles/${bundle.id}`).expect(404);
      await http()
        .post(`${API}/orders/quote`)
        .set(as('subscriber'))
        .send({ bundleIds: [bundle.id] })
        .expect(404);
      await setPrice(b.id, 100);
      await http().get(`${API}/bundles/${bundle.id}`).expect(200);
    });

    it('stops selling a bundle when one of its courses leaves the catalog', async () => {
      await http()
        .post(`${API}/courses/${b.id}/archive`)
        .set(as('teacher'))
        .expect(200);
      await http().get(`${API}/bundles/${bundle.id}`).expect(404);
      await http()
        .post(`${API}/orders/quote`)
        .set(as('subscriber'))
        .send({ bundleIds: [bundle.id] })
        .expect(404);
      await http()
        .post(`${API}/courses/${b.id}/restore`)
        .set(as('teacher'))
        .expect(200);
      await http().get(`${API}/bundles/${bundle.id}`).expect(200);
    });

    it('disappears when the feature is turned off', async () => {
      await http()
        .put(`${API}/admin/feature-flags/bundles`)
        .set(as('admin'))
        .send({ enabled: false })
        .expect(200);
      await http().get(`${API}/bundles`).expect(404);
      await http()
        .post(`${API}/orders/quote`)
        .set(as('subscriber'))
        .send({ bundleIds: [bundle.id] })
        .expect(404);
      const flags = await http().get(`${API}/feature-flags`).expect(200);
      expect(flags.body.flags.bundles).toBe(false);

      await http()
        .delete(`${API}/admin/feature-flags/bundles`)
        .set(as('admin'))
        .expect(200);
      await http().get(`${API}/bundles`).expect(200);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Subscriptions', () => {
    let plan: { id: string };
    let included: { id: string; lessonId: string };
    let excluded: { id: string };
    let firstOrderId: string;

    const status = async () =>
      (
        await http()
          .get(`${API}/subscriptions/me`)
          .set(as('subscriber'))
          .expect(200)
      ).body as { active: boolean; activeUntil: string; currentPlan: unknown };
    const lesson = (who: string) =>
      http().get(`${API}/lessons/${included.lessonId}`).set(as(who));

    beforeAll(async () => {
      included = await publishedCourse('teacher', 'Included course', {
        price: 300,
        includedInSubscription: true,
      });
      excluded = await publishedCourse('teacher', 'Excluded course', {
        price: 300,
      });
    });

    it('lets admins create plans', async () => {
      await http()
        .post(`${API}/admin/subscription-plans`)
        .set(as('teacher'))
        .send({ name: 'Monthly', interval: 'month', price: 150 })
        .expect(403);
      plan = (
        await http()
          .post(`${API}/admin/subscription-plans`)
          .set(as('admin'))
          .send({ name: 'Monthly', interval: 'month', price: 150 })
          .expect(201)
      ).body;
      const plans = await http().get(`${API}/subscriptions/plans`).expect(200);
      expect(plans.body).toEqual([
        expect.objectContaining({
          id: plan.id,
          price: 150,
          currency: 'EGP',
          interval: 'month',
        }),
      ]);
      const list = await http()
        .get(`${API}/courses?includedInSubscription=true`)
        .expect(200);
      expect(list.body.data.map((c: { id: string }) => c.id)).toEqual([
        included.id,
      ]);
    });

    it('opens included courses to subscribers only', async () => {
      await http()
        .post(`${API}/enrollments`)
        .set(as('subscriber'))
        .send({ courseId: included.id })
        .expect(402);

      const order = await pay(
        'subscriber',
        { planId: plan.id },
        'subscriptions/checkout',
      );
      firstOrderId = order.id;
      expect(order.items).toEqual([
        expect.objectContaining({
          kind: 'subscription',
          courseId: null,
          finalPrice: 150,
        }),
      ]);
      const me = await status();
      expect(me).toMatchObject({
        active: true,
        currentPlan: { id: plan.id, name: 'Monthly' },
      });
      const days =
        (new Date(me.activeUntil).getTime() - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(27);
      expect(days).toBeLessThan(32);

      await http()
        .post(`${API}/enrollments`)
        .set(as('subscriber'))
        .send({ courseId: included.id })
        .expect(201);
      await http()
        .post(`${API}/enrollments`)
        .set(as('subscriber'))
        .send({ courseId: excluded.id })
        .expect(402);
      await lesson('subscriber').expect(200);
      const page = await http()
        .get(`${API}/courses/${included.id}`)
        .set(as('subscriber'))
        .expect(200);
      expect(page.body.viewer).toMatchObject({
        enrolled: true,
        viaSubscription: true,
        subscriptionExpired: false,
      });
    });

    it('stacks a new purchase after the current period', async () => {
      const before = (await status()).activeUntil;
      await pay('subscriber', { planId: plan.id }, 'subscriptions/checkout');
      const after = (await status()).activeUntil;
      const days =
        (new Date(after).getTime() - new Date(before).getTime()) / 86_400_000;
      expect(days).toBeGreaterThan(27);
      expect(days).toBeLessThan(32);
    });

    it('reminds the subscriber a few days before the end', async () => {
      // Pretend only the first period exists and ends in two days
      await ctx.db.query(
        `UPDATE subscription_periods SET "refundedAt" = now() WHERE "orderId" <> $1 AND "userId" = $2`,
        [firstOrderId, idOf('subscriber')],
      );
      await ctx.db.query(
        `UPDATE subscription_periods SET "endsAt" = now() + interval '2 days' WHERE "orderId" = $1`,
        [firstOrderId],
      );
      const service = ctx.app.get(SubscriptionsService);
      expect(await service.sendReminders()).toBe(1);
      expect((await ctx.mailsTo('subscriber@test.com')).at(-1)!.subject).toBe(
        'Your subscription ends soon',
      );
      expect(await service.sendReminders()).toBe(0); // once
    });

    it('pauses access when the subscription ends, and shares the revenue', async () => {
      // Work on the included course, then the period ends
      await http()
        .post(`${API}/lessons/${included.lessonId}/complete`)
        .set(as('subscriber'))
        .expect(200);
      await ctx.db.query(
        `UPDATE subscription_periods SET "startsAt" = now() - interval '31 days', "endsAt" = now() - interval '1 minute' WHERE "orderId" = $1`,
        [firstOrderId],
      );
      await ctx.db.query(
        `UPDATE lesson_progress SET "updatedAt" = now() - interval '2 days', "completedAt" = now() - interval '2 days' WHERE "studentId" = $1`,
        [idOf('subscriber')],
      );

      expect((await status()).active).toBe(false);
      await lesson('subscriber').expect(403);
      const page = await http()
        .get(`${API}/courses/${included.id}`)
        .set(as('subscriber'))
        .expect(200);
      expect(page.body.viewer).toMatchObject({
        enrolled: false,
        subscriptionExpired: true,
      });

      const service = ctx.app.get(SubscriptionsService);
      expect(await service.distributeFinished()).toBe(1);
      const [share] = await ctx.db.query<
        {
          instructorId: string;
          gross: string;
          net: string;
          courseId: string;
          type: string;
        }[]
      >(
        `SELECT "instructorId", gross, net, "courseId", type FROM earnings WHERE "subscriptionPeriodId" IS NOT NULL`,
      );
      expect({
        ...share,
        gross: Number(share.gross),
        net: Number(share.net),
      }).toEqual({
        instructorId: idOf('teacher'),
        courseId: included.id,
        type: 'subscription',
        gross: 150,
        net: 75, // SUBSCRIPTION_INSTRUCTOR_SHARE_PERCENT = 50
      });
      expect(await service.distributeFinished()).toBe(0); // once
      const earnings = await http()
        .get(`${API}/earnings/me`)
        .set(as('teacher'))
        .expect(200);
      expect(
        (earnings.body.balances as { currency: string }[]).find(
          (b) => b.currency === 'EGP',
        ),
      ).toMatchObject({ subscriptionShares: 75 });

      // The work was recorded against the period as it happened
      const usage = await ctx.db.query<{ courseId: string }[]>(
        `SELECT u."courseId" FROM subscription_usage u
           JOIN subscription_periods p ON p.id = u."periodId"
          WHERE p."orderId" = $1`,
        [firstOrderId],
      );
      expect(usage).toEqual([{ courseId: included.id }]);
    });

    let boughtOutright: string;

    it('keeps courses bought outright after the subscription ends', async () => {
      boughtOutright = (await pay('subscriber', { courseIds: [included.id] }))
        .id;
      await lesson('subscriber').expect(200);
      const [row] = await ctx.db.query<{ viaSubscription: boolean }[]>(
        `SELECT "viaSubscription" FROM enrollments WHERE "studentId" = $1 AND "courseId" = $2`,
        [idOf('subscriber'), included.id],
      );
      expect(row.viaSubscription).toBe(false);
    });

    it('gives a refunded purchase back to the subscription (progress kept)', async () => {
      await http()
        .post(`${API}/orders/${boughtOutright}/refund`)
        .set(as('admin'))
        .send({})
        .expect(200);
      const rows = await ctx.db.query<{ viaSubscription: boolean }[]>(
        `SELECT "viaSubscription" FROM enrollments WHERE "studentId" = $1 AND "courseId" = $2`,
        [idOf('subscriber'), included.id],
      );
      expect(rows).toEqual([{ viaSubscription: true }]);
      // The subscription has ended: paused, not gone
      await lesson('subscriber').expect(403);
    });

    it('takes the shares back when the period is refunded', async () => {
      await http()
        .post(`${API}/orders/${firstOrderId}/refund`)
        .set(as('admin'))
        .send({ reason: 'Asked for it' })
        .expect(200);
      const rows = await ctx.db.query<{ type: string; net: string }[]>(
        `SELECT type, net FROM earnings WHERE "subscriptionPeriodId" IS NOT NULL ORDER BY "createdAt"`,
      );
      expect(rows.map((r) => [r.type, Number(r.net)])).toEqual([
        ['subscription', 75],
        ['subscription_refund', -75],
      ]);
    });

    it('catches up with missed payment and refund events (hourly reconcile)', async () => {
      const order = await pay(
        'lapsed',
        { planId: plan.id },
        'subscriptions/checkout',
      );
      // As if the "paid" event had been lost
      await ctx.db.query(
        `DELETE FROM subscription_periods WHERE "orderId" = $1`,
        [order.id],
      );
      await ctx.db.query(
        `UPDATE orders SET "paidAt" = now() - interval '10 minutes' WHERE id = $1`,
        [order.id],
      );
      const service = ctx.app.get(SubscriptionsService);
      await service.reconcile();
      const periods = () =>
        ctx.db.query<{ refundedAt: Date | null }[]>(
          `SELECT "refundedAt" FROM subscription_periods WHERE "orderId" = $1`,
          [order.id],
        );
      expect(await periods()).toEqual([{ refundedAt: null }]);

      // As if the "refunded" event had been lost
      await ctx.db.query(
        `UPDATE orders SET status = 'refunded' WHERE id = $1`,
        [order.id],
      );
      await service.reconcile();
      expect((await periods())[0].refundedAt).not.toBeNull();
      await service.reconcile(); // nothing more to do
      expect(await periods()).toHaveLength(1);
    });

    it('freezes a plan as soon as someone orders it, even unpaid', async () => {
      const yearly = (
        await http()
          .post(`${API}/admin/subscription-plans`)
          .set(as('admin'))
          .send({ name: 'Yearly', interval: 'year', price: 1200 })
          .expect(201)
      ).body as { id: string };
      await http()
        .post(`${API}/subscriptions/checkout`)
        .set(as('latecomer'))
        .send({ planId: yearly.id })
        .expect(201); // pending: not paid yet
      await http()
        .patch(`${API}/admin/subscription-plans/${yearly.id}`)
        .set(as('admin'))
        .send({ interval: 'month' })
        .expect(400);
      await http()
        .patch(`${API}/admin/subscription-plans/${yearly.id}`)
        .set(as('admin'))
        .send({ isActive: false })
        .expect(200);
    });

    it('freezes the price of a plan once sold', async () => {
      await http()
        .patch(`${API}/admin/subscription-plans/${plan.id}`)
        .set(as('admin'))
        .send({ price: 99 })
        .expect(400);
      await http()
        .patch(`${API}/admin/subscription-plans/${plan.id}`)
        .set(as('admin'))
        .send({ isActive: false })
        .expect(200);
      const plans = await http().get(`${API}/subscriptions/plans`).expect(200);
      expect(plans.body).toEqual([]);
      await http()
        .post(`${API}/subscriptions/checkout`)
        .set(as('student'))
        .send({ planId: plan.id })
        .expect(404);
    });
  });
});
