/**
 * Refund requests: buyers ask within the refund window, admins approve (the
 * normal refund) or decline with a note.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

interface Course {
  id: string;
  lessonId: string;
}

describe('Refund requests (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  let courseA: Course;
  let courseB: Course;
  let courseC: Course;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const ask = (who: string, orderId: string, body: object) =>
    http()
      .post(`${API}/orders/${orderId}/refund-request`)
      .set(as(who))
      .send(body);
  const orderOf = async (who: string, orderId: string) =>
    (await http().get(`${API}/orders/${orderId}`).set(as(who)).expect(200))
      .body as {
      status: string;
      refund: {
        canRequest: boolean;
        blockedBy: string | null;
        deadline: string | null;
        request: { id: string; status: string } | null;
      };
    };
  const titles = async (who: string) => {
    await ctx.settle();
    return (
      (
        await http()
          .get(`${API}/notifications/me?limit=100`)
          .set(as(who))
          .expect(200)
      ).body.data as { title: string; data: Record<string, string> }[]
    ).map((n) => ({ title: n.title, data: n.data }));
  };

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
    const lesson = await http()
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
    return { id, lessonId: lesson.body.id as string };
  }

  async function buy(who: string, courseId: string) {
    const checkout = await http()
      .post(`${API}/orders/checkout`)
      .set(as(who))
      .send({ courseIds: [courseId] })
      .expect(201);
    await http()
      .get(`${API}/payments/fake/${checkout.body.order.id}/complete`)
      .expect(200);
    return checkout.body.order.id as string;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('student2');
    await ctx.createAdmin('admin');
    categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Refunds' })
        .expect(201)
    ).body.id;
    courseA = await publishedCourse('Course A', 500);
    courseB = await publishedCourse('Course B', 300);
    courseC = await publishedCourse('Course C', 200);
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  describe('asking and approving', () => {
    let orderId: string;
    let requestId: string;

    beforeAll(async () => {
      orderId = await buy('student', courseA.id);
    });

    it('tells the buyer on the order whether a refund can be asked for', async () => {
      const order = await orderOf('student', orderId);
      expect(order.refund).toEqual({
        canRequest: true,
        blockedBy: null,
        deadline: expect.any(String),
        request: null,
      });
      const days =
        (new Date(order.refund.deadline!).getTime() - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(13.9);
      expect(days).toBeLessThanOrEqual(14);

      // Someone else's order doesn't exist for them; admins see it, can't ask
      await http()
        .get(`${API}/orders/${orderId}`)
        .set(as('student2'))
        .expect(404);
      expect((await orderOf('admin', orderId)).refund.canRequest).toBe(false);
      await ask('student2', orderId, { reason: 'quality' }).expect(404);
    });

    it('records the request, tells the admins, and keeps one waiting per order', async () => {
      await ask('student', orderId, { reason: 'because' }).expect(400);
      const res = await ask('student', orderId, {
        reason: 'not_as_described',
        details: 'The course is about something else.',
      }).expect(201);
      requestId = res.body.id;
      expect(res.body).toMatchObject({
        orderId,
        status: 'pending',
        reason: 'not_as_described',
        details: 'The course is about something else.',
        order: { id: orderId, status: 'paid', total: 500 },
      });
      expect(res.body.decidedById).toBeUndefined();

      const again = await ask('student', orderId, { reason: 'quality' }).expect(
        409,
      );
      expect(again.body.message).toBe(
        'You already asked for a refund of this order',
      );
      expect((await orderOf('student', orderId)).refund).toMatchObject({
        canRequest: false,
        blockedBy: 'already_requested',
        request: { id: requestId, status: 'pending' },
      });

      const mine = await http()
        .get(`${API}/orders/me`)
        .set(as('student'))
        .expect(200);
      expect(mine.body.data[0]).toMatchObject({
        id: orderId,
        refundRequestStatus: 'pending',
      });
      expect(
        (await http().get(`${API}/refund-requests/me`).set(as('student'))).body
          .data,
      ).toEqual([expect.objectContaining({ id: requestId })]);

      expect(await titles('admin')).toContainEqual({
        title: 'Refund requested',
        data: expect.objectContaining({
          type: 'admin_refund_request',
          refundRequestId: requestId,
          orderId,
        }),
      });
      const dashboard = await http()
        .get(`${API}/dashboard/admin`)
        .set(as('admin'))
        .expect(200);
      expect(dashboard.body.refundRequestsPending).toBe(1);
    });

    it('lists the queue for admins with the buyer and their progress', async () => {
      await http()
        .get(`${API}/admin/refund-requests`)
        .set(as('student'))
        .expect(403);
      const queue = await http()
        .get(`${API}/admin/refund-requests?status=pending`)
        .set(as('admin'))
        .expect(200);
      expect(queue.body.data).toEqual([
        expect.objectContaining({
          id: requestId,
          user: expect.objectContaining({ userName: 'student' }),
          order: expect.objectContaining({ id: orderId, provider: 'fake' }),
          progress: [
            {
              courseId: courseA.id,
              courseTitle: 'Course A',
              progressPercent: 0,
              certificateIssued: false,
            },
          ],
        }),
      ]);
    });

    it('approving refunds the order the usual way', async () => {
      const res = await http()
        .post(`${API}/admin/refund-requests/${requestId}/approve`)
        .set(as('admin'))
        .send({ note: 'Sorry it was not what you expected.' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'approved',
        adminNote: 'Sorry it was not what you expected.',
        decidedBy: { id: ctx.sessions.admin.id },
        order: { status: 'refunded' },
        refundPending: false,
      });
      await http()
        .get(`${API}/lessons/${courseA.lessonId}`)
        .set(as('student'))
        .expect(403);
      expect(await titles('student')).toContainEqual({
        title: 'Refund approved',
        data: { type: 'order', orderId },
      });
      expect((await ctx.mailsTo('student@test.com')).at(-1)!.subject).toMatch(
        /^Refund for order/,
      );

      await http()
        .post(`${API}/admin/refund-requests/${requestId}/approve`)
        .set(as('admin'))
        .send({})
        .expect(409);
      const log = await http()
        .get(`${API}/admin/audit-logs?action=refund_request.approved`)
        .set(as('admin'))
        .expect(200);
      expect(log.body.data[0]).toMatchObject({ targetId: requestId });
      expect((await orderOf('student', orderId)).refund.blockedBy).toBe(
        'not_paid',
      );
    });
  });

  it('declining tells and emails the buyer; they keep access and cannot ask again', async () => {
    const orderId = await buy('student', courseB.id);
    const { body } = await ask('student', orderId, {
      reason: 'bought_by_mistake',
    }).expect(201);
    await http()
      .post(`${API}/admin/refund-requests/${body.id}/reject`)
      .set(as('admin'))
      .send({})
      .expect(400);
    const res = await http()
      .post(`${API}/admin/refund-requests/${body.id}/reject`)
      .set(as('admin'))
      .send({ note: 'You watched most of the course.' })
      .expect(200);
    expect(res.body).toMatchObject({
      status: 'rejected',
      adminNote: 'You watched most of the course.',
    });

    const mail = (await ctx.mailsTo('student@test.com')).at(-1)!;
    expect(mail.subject).toBe('Your refund request was declined');
    expect(mail.html).toContain('You watched most of the course.');
    expect(await titles('student')).toContainEqual({
      title: 'Refund request declined',
      data: { type: 'order', orderId },
    });
    await http()
      .get(`${API}/lessons/${courseB.lessonId}`)
      .set(as('student'))
      .expect(200);

    const again = await ask('student', orderId, { reason: 'other' }).expect(
      409,
    );
    expect(again.body.message).toBe(
      'Your refund request for this order was declined: contact support if you need help',
    );
    expect((await orderOf('student', orderId)).refund.blockedBy).toBe(
      'declined',
    );
  });

  it('can be withdrawn while waiting; a refund made directly closes it', async () => {
    const orderId = await buy('student', courseC.id);
    const first = await ask('student', orderId, { reason: 'quality' }).expect(
      201,
    );
    await http()
      .post(`${API}/refund-requests/${first.body.id}/cancel`)
      .set(as('student2'))
      .expect(404);
    const cancelled = await http()
      .post(`${API}/refund-requests/${first.body.id}/cancel`)
      .set(as('student'))
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    await http()
      .post(`${API}/refund-requests/${first.body.id}/cancel`)
      .set(as('student'))
      .expect(409);

    const second = await ask('student', orderId, {
      reason: 'technical_problem',
    }).expect(201);
    await http()
      .post(`${API}/orders/${orderId}/refund`)
      .set(as('admin'))
      .send({ reason: 'Video broken' })
      .expect(200);
    const mine = await http()
      .get(`${API}/refund-requests/me?status=approved`)
      .set(as('student'))
      .expect(200);
    expect(mine.body.data.map((r: { id: string }) => r.id)).toContain(
      second.body.id,
    );
  });

  it('only within the refund window, and not for a completed course', async () => {
    const late = await buy('student2', courseA.id);
    await ctx.db.query(
      `UPDATE orders SET "paidAt" = now() - interval '20 days' WHERE id = $1`,
      [late],
    );
    const res = await ask('student2', late, { reason: 'quality' }).expect(409);
    expect(res.body.message).toBe(
      'Refunds can be asked for within 14 days of the purchase',
    );
    expect((await orderOf('student2', late)).refund.blockedBy).toBe(
      'window_over',
    );

    const done = await buy('student2', courseB.id);
    await http()
      .post(`${API}/lessons/${courseB.lessonId}/complete`)
      .set(as('student2'))
      .expect(200);
    await ctx.settle();
    const completed = await ask('student2', done, {
      reason: 'quality',
    }).expect(409);
    expect(completed.body.message).toBe(
      'You completed a course of this order and got its certificate: it cannot be refunded',
    );
  });

  it('is not there when the feature is off', async () => {
    const orderId = await buy('student2', courseC.id);
    await http()
      .put(`${API}/admin/feature-flags/refund_requests`)
      .set(as('admin'))
      .send({ enabled: false })
      .expect(200);
    await ask('student2', orderId, { reason: 'quality' }).expect(404);
    expect((await orderOf('student2', orderId)).refund).toMatchObject({
      canRequest: false,
      blockedBy: 'unavailable',
    });
    await http()
      .delete(`${API}/admin/feature-flags/refund_requests`)
      .set(as('admin'))
      .expect(200);
    await ask('student2', orderId, { reason: 'quality' }).expect(201);
  });
});
