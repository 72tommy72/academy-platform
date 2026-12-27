/**
 * Data the dashboards need in one call: the instructor's unanswered
 * questions, plan subscribers, the admin orders screen (buyer, filters,
 * orders needing attention), category course counts, deleted courses and
 * accounts, feature flag testers, the affiliate program terms.
 */
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Events } from '../src/common/events';
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, PASSWORD, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Screens data (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  let freeCourse: string;
  let paidCourse: string;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const idOf = (who: string) => ctx.sessions[who].id;

  async function course(title: string, price: number, publish = true) {
    const created = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({ title, description: DESCRIPTION, categoryId, price })
      .expect(201);
    const section = await http()
      .post(`${API}/courses/${created.body.id}/sections`)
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
    if (publish) {
      await http()
        .post(`${API}/courses/${created.body.id}/submit`)
        .set(as('teacher'))
        .expect(200);
      await http()
        .post(`${API}/courses/${created.body.id}/approve`)
        .set(as('admin'))
        .expect(200);
    }
    return created.body.id as string;
  }

  const checkout = async (who: string, body: object, path = 'orders') =>
    (
      await http()
        .post(`${API}/${path}/checkout`)
        .set(as(who))
        .send(body)
        .expect(201)
    ).body.order as { id: string; status: string };
  const complete = (orderId: string) =>
    http().get(`${API}/payments/fake/${orderId}/complete`).expect(200);

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('buyer');
    await ctx.signUp('leaver');
    await ctx.createAdmin('admin');
    categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Screens' })
        .expect(201)
    ).body.id;
    freeCourse = await course('Free screens course', 0);
    paidCourse = await course('Paid screens course', 200);
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  it("counts the questions waiting for the instructor's answer", async () => {
    await http()
      .post(`${API}/enrollments`)
      .set(as('student'))
      .send({ courseId: freeCourse })
      .expect(201);
    const asked = await http()
      .post(`${API}/courses/${freeCourse}/questions`)
      .set(as('student'))
      .send({ title: 'How do I start?', body: 'Where should I begin?' })
      .expect(201);
    // A classmate's answer doesn't count as the instructor's
    await http()
      .post(`${API}/courses/${freeCourse}/questions`)
      .set(as('student'))
      .send({ title: 'Second question', body: 'Another one' })
      .expect(201);

    const overview = async () =>
      (
        await http()
          .get(`${API}/analytics/overview?refresh=true`)
          .set(as('teacher'))
          .expect(200)
      ).body as {
        totals: { unansweredQuestions: number };
        courses: { id: string; unansweredQuestions: number }[];
      };
    let data = await overview();
    expect(data.totals.unansweredQuestions).toBe(2);
    expect(data.courses.find((c) => c.id === freeCourse)).toMatchObject({
      unansweredQuestions: 2,
    });
    const waiting = await http()
      .get(`${API}/courses/${freeCourse}/questions?unanswered=true`)
      .set(as('teacher'))
      .expect(200);
    expect(waiting.body.data).toHaveLength(2);

    await http()
      .post(`${API}/questions/${asked.body.id}/answers`)
      .set(as('teacher'))
      .send({ body: 'Start with the first section.' })
      .expect(201);
    data = await overview();
    expect(data.totals.unansweredQuestions).toBe(1);
    const still = await http()
      .get(`${API}/courses/${freeCourse}/questions?unanswered=true`)
      .set(as('teacher'))
      .expect(200);
    expect(still.body.data.map((q: { title: string }) => q.title)).toEqual([
      'Second question',
    ]);
    const answered = await http()
      .get(`${API}/courses/${freeCourse}/questions?unanswered=false`)
      .set(as('teacher'))
      .expect(200);
    expect(answered.body.data.map((q: { id: string }) => q.id)).toEqual([
      asked.body.id,
    ]);
  });

  it('shows subscribers per plan and which plans are frozen', async () => {
    const sold = (
      await http()
        .post(`${API}/admin/subscription-plans`)
        .set(as('admin'))
        .send({ name: 'Monthly', interval: 'month', price: 150 })
        .expect(201)
    ).body;
    const unsold = (
      await http()
        .post(`${API}/admin/subscription-plans`)
        .set(as('admin'))
        .send({ name: 'Yearly', interval: 'year', price: 1500 })
        .expect(201)
    ).body;
    await complete(
      (await checkout('buyer', { planId: sold.id }, 'subscriptions')).id,
    );

    const plans = await http()
      .get(`${API}/admin/subscription-plans`)
      .set(as('admin'))
      .expect(200);
    expect(plans.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: sold.id,
          activeSubscribers: 1,
          totalSubscribers: 1,
          sold: true,
        }),
        expect.objectContaining({
          id: unsold.id,
          activeSubscribers: 0,
          totalSubscribers: 0,
          sold: false,
        }),
      ]),
    );
    // The public list stays as it was
    const pub = await http().get(`${API}/subscriptions/plans`).expect(200);
    expect(pub.body[0].activeSubscribers).toBeUndefined();
  });

  describe('Admin orders', () => {
    let first: { id: string };
    let second: { id: string };

    it('lists orders with their buyer, filtered and searchable', async () => {
      // Two tries at the same course: the first (superseded) is paid last
      first = await checkout('student', { courseIds: [paidCourse] });
      second = await checkout('student', { courseIds: [paidCourse] });
      await complete(second.id);
      await complete(first.id);
      await complete((await checkout('buyer', { courseIds: [paidCourse] })).id);

      const mine = await http()
        .get(`${API}/orders?userId=${idOf('student')}&provider=fake`)
        .set(as('admin'))
        .expect(200);
      expect(mine.body.meta.total).toBe(2);
      expect(mine.body.data[0].user).toEqual({
        id: idOf('student'),
        userName: 'student',
        email: 'student@test.com',
        avatar: null,
        avatarVariants: null,
      });
      await http()
        .get(`${API}/orders?provider=stripe`)
        .set(as('admin'))
        .expect(200)
        .expect((res) => expect(res.body.meta.total).toBe(0));

      const reference = first.id.slice(0, 8).toUpperCase();
      const byReference = await http()
        .get(`${API}/orders?search=${reference}`)
        .set(as('admin'))
        .expect(200);
      expect(byReference.body.data.map((o: { id: string }) => o.id)).toEqual([
        first.id,
      ]);
      const byEmail = await http()
        .get(`${API}/orders?search=buyer@test`)
        .set(as('admin'))
        .expect(200);
      expect(
        byEmail.body.data.every(
          (o: { userId: string }) => o.userId === idOf('buyer'),
        ),
      ).toBe(true);
      expect(byEmail.body.meta.total).toBe(2); // the plan and the course

      await http()
        .get(`${API}/orders?userId=${idOf('student')}`)
        .set(as('student'))
        .expect(403);
      await http()
        .get(`${API}/orders/me?userId=${idOf('buyer')}`)
        .set(as('student'))
        .expect(400);
    });

    it('keeps orders that need attention in their own list until resolved', async () => {
      await ctx.settle();
      const flagged = await http()
        .get(`${API}/orders?needsAttention=true`)
        .set(as('admin'))
        .expect(200);
      expect(flagged.body.data).toEqual([
        expect.objectContaining({
          id: first.id,
          attentionReason: expect.stringContaining('already owned'),
          attentionAt: expect.any(String),
        }),
      ]);
      const others = await http()
        .get(`${API}/orders?needsAttention=false&userId=${idOf('student')}`)
        .set(as('admin'))
        .expect(200);
      expect(others.body.data.map((o: { id: string }) => o.id)).toEqual([
        second.id,
      ]);

      await http()
        .post(`${API}/orders/${first.id}/attention/resolve`)
        .set(as('student'))
        .send({})
        .expect(403);
      const resolved = await http()
        .post(`${API}/orders/${first.id}/attention/resolve`)
        .set(as('admin'))
        .send({ note: 'Refunded by bank transfer' })
        .expect(200);
      expect(resolved.body).toMatchObject({
        attentionAt: null,
        attentionReason: expect.stringContaining('already owned'),
      });
      await http()
        .post(`${API}/orders/${first.id}/attention/resolve`)
        .set(as('admin'))
        .send({})
        .expect(409);
      await http()
        .get(`${API}/orders?needsAttention=true`)
        .set(as('admin'))
        .expect(200)
        .expect((res) => expect(res.body.data).toEqual([]));
      const audit = await http()
        .get(`${API}/admin/audit-logs?action=order.attention_resolved`)
        .set(as('admin'))
        .expect(200);
      expect(audit.body.data[0]).toMatchObject({
        targetId: first.id,
        metadata: { note: 'Refunded by bank transfer' },
      });
    });

    it('keeps every reason, hides them from the buyer, and a refund settles them', async () => {
      const events = ctx.app.get(EventEmitter2);
      await events.emitAsync(Events.ORDER_NEEDS_ATTENTION, {
        orderId: second.id,
        reason: 'First reason',
      });
      await events.emitAsync(Events.ORDER_NEEDS_ATTENTION, {
        orderId: second.id,
        reason: 'Second reason',
      });
      const admin = await http()
        .get(`${API}/orders/${second.id}`)
        .set(as('admin'))
        .expect(200);
      expect(admin.body.attentionReason).toBe('First reason\nSecond reason');

      const buyer = await http()
        .get(`${API}/orders/${second.id}`)
        .set(as('student'))
        .expect(200);
      expect(buyer.body).not.toHaveProperty('attentionReason');
      expect(buyer.body).not.toHaveProperty('attentionAt');
      const mine = await http()
        .get(`${API}/orders/me`)
        .set(as('student'))
        .expect(200);
      expect(JSON.stringify(mine.body)).not.toContain('attention');

      await http()
        .post(`${API}/orders/${second.id}/refund`)
        .set(as('admin'))
        .send({})
        .expect(200);
      const refunded = await http()
        .get(`${API}/orders/${second.id}`)
        .set(as('admin'))
        .expect(200);
      expect(refunded.body).toMatchObject({
        status: 'refunded',
        attentionAt: null,
      });
    });
  });

  it('counts the courses of each category', async () => {
    await course('Draft screens course', 100, false);
    const pub = await http().get(`${API}/categories`).expect(200);
    const mine = pub.body.find((c: { id: string }) => c.id === categoryId);
    expect(mine).toMatchObject({ coursesCount: 2 });
    expect(mine.totalCoursesCount).toBeUndefined();

    const admin = await http()
      .get(`${API}/categories`)
      .set(as('admin'))
      .expect(200);
    expect(
      admin.body.find((c: { id: string }) => c.id === categoryId),
    ).toMatchObject({ coursesCount: 2, totalCoursesCount: 3 });

    // A newly published course shows up at once (the cache is invalidated)
    await course('Another screens course', 0);
    const after = await http().get(`${API}/categories`).expect(200);
    expect(
      after.body.find((c: { id: string }) => c.id === categoryId),
    ).toMatchObject({ coursesCount: 3 });
  });

  it('shows deleted courses with their instructor and purge date', async () => {
    const doomed = await course('Doomed screens course', 0, false);
    await http()
      .delete(`${API}/courses/${doomed}`)
      .set(as('teacher'))
      .expect(200);
    const deleted = await http()
      .get(`${API}/admin/deleted-courses`)
      .set(as('admin'))
      .expect(200);
    const row = deleted.body.data.find((c: { id: string }) => c.id === doomed);
    expect(row).toMatchObject({
      teacher: { id: idOf('teacher'), userName: 'teacher' },
      purgeAt: expect.any(String),
    });
    const { purgeAt, deletedAt } = row as {
      purgeAt: string;
      deletedAt: string;
    };
    const days =
      (new Date(purgeAt).getTime() - new Date(deletedAt).getTime()) /
      86_400_000;
    expect(days).toBe(30);
  });

  it('opens deleted accounts for admins (to recover them)', async () => {
    await http()
      .delete(`${API}/users/me`)
      .set(as('leaver'))
      .send({ password: PASSWORD })
      .expect((res) => expect([200, 204]).toContain(res.status));
    const user = await http()
      .get(`${API}/users/${idOf('leaver')}`)
      .set(as('admin'))
      .expect(200);
    expect(user.body).toMatchObject({
      id: idOf('leaver'),
      deletedAt: expect.any(String),
    });
    expect(user.body.password).toBeUndefined();
  });

  it('names the testers of a feature flag', async () => {
    const res = await http()
      .put(`${API}/admin/feature-flags/live_sessions`)
      .set(as('admin'))
      .send({ enabled: false, userIds: [idOf('student')] })
      .expect(200);
    expect(res.body.users).toEqual([
      expect.objectContaining({ id: idOf('student'), userName: 'student' }),
    ]);
    const list = await http()
      .get(`${API}/admin/feature-flags`)
      .set(as('admin'))
      .expect(200);
    expect(
      list.body.find((f: { key: string }) => f.key === 'live_sessions').users,
    ).toHaveLength(1);
    const reset = await http()
      .delete(`${API}/admin/feature-flags/live_sessions`)
      .set(as('admin'))
      .expect(200);
    expect(reset.body.users).toEqual([]);
  });

  it('publishes the affiliate program terms before joining', async () => {
    const res = await http().get(`${API}/affiliates/program`).expect(200);
    expect(res.body).toEqual({
      commissionPercent: 10,
      attributionDays: 30,
      holdDays: expect.any(Number),
      payoutMinimum: expect.any(Number),
    });
  });
});
