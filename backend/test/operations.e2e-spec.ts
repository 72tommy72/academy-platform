/**
 * Phase 7 end to end: account soft delete, catalog cache, image variants,
 * real-time (Socket.IO), Stripe checkout + webhooks, several payment
 * providers, Prometheus metrics.
 */
import { JwtService } from '@nestjs/jwt';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import Stripe from 'stripe';
import { Role } from '../src/common/enums/role.enum';
import { PaymentProvider } from '../src/modules/commerce/commerce.enums';
import {
  PAYMENT_GATEWAYS,
  PaymentGateways,
} from '../src/modules/commerce/payments/payment-gateway';
import { StripeGateway } from '../src/modules/commerce/payments/stripe.gateway';
import { API, createTestApp, PASSWORD, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';
const THUMBNAIL =
  'https://res.cloudinary.com/demo/image/upload/v1712/lms/images/cover.jpg';

describe('Operations (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  let baseUrl: string;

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
    return {
      id: course.body.id as string,
      sectionId: section.body.id as string,
      lessonId: lesson.body.id as string,
    };
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.listen(0); // real port for Socket.IO clients
    const server = ctx.app.getHttpServer() as unknown as Server;
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('student2');
    await ctx.signUp('leaver');
    await ctx.createAdmin('admin');
    categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Ops' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  // ---------------------------------------------------------------------------
  describe('Account soft delete', () => {
    it('lets users close their own account (password required)', async () => {
      await http()
        .delete(`${API}/users/me`)
        .set(as('leaver'))
        .send({ password: 'wrong-password' })
        .expect(403);
      await http()
        .delete(`${API}/users/me`)
        .set(as('leaver'))
        .send({ password: PASSWORD })
        .expect(200);

      await http().get(`${API}/users/me`).set(as('leaver')).expect(401);
      await http()
        .post(`${API}/auth/login`)
        .send({ email: 'leaver@test.com', password: PASSWORD })
        .expect(401);
    });

    it('keeps the account for admins, and frees the email', async () => {
      const deleted = await http()
        .get(`${API}/users?deleted=true`)
        .set(as('admin'))
        .expect(200);
      expect(deleted.body.data).toEqual([
        expect.objectContaining({
          id: idOf('leaver'),
          deletedAt: expect.any(String),
        }),
      ]);
      const active = await http()
        .get(`${API}/users?search=leaver`)
        .set(as('admin'))
        .expect(200);
      expect(active.body.data).toEqual([]);

      // Admins can't close their own account this way
      await http()
        .delete(`${API}/users/me`)
        .set(as('admin'))
        .send({})
        .expect(400);
    });

    it('recovers a deleted account unless its email was taken since', async () => {
      await http()
        .post(`${API}/users/${idOf('leaver')}/recover`)
        .set(as('admin'))
        .expect(200);
      await ctx.login('leaver');
      await http().get(`${API}/users/me`).set(as('leaver')).expect(200);

      // Delete again, someone registers with the same email, recovery refused
      await http()
        .delete(`${API}/users/${idOf('leaver')}`)
        .set(as('admin'))
        .expect(200);
      await http()
        .post(`${API}/auth/register`)
        .send({
          userName: 'newcomer',
          email: 'leaver@test.com',
          password: PASSWORD,
        })
        .expect(201);
      await http()
        .post(`${API}/users/${idOf('leaver')}/recover`)
        .set(as('admin'))
        .expect(409);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Catalog cache & images', () => {
    let course: { id: string; sectionId: string; lessonId: string };

    beforeAll(async () => {
      course = await publishedCourse('teacher', 'Cached course', {
        thumbnail: THUMBNAIL,
      });
    });

    it('serves optimised thumbnail variants', async () => {
      const res = await http().get(`${API}/courses/${course.id}`).expect(200);
      expect(res.body.thumbnailVariants).toEqual({
        small: expect.stringContaining(
          '/f_auto,q_auto,c_fill,g_auto,w_320,h_180/v1712/',
        ),
        medium: expect.stringContaining('w_640,h_360'),
        large: expect.stringContaining('w_1280,h_720'),
      });
      const list = await http().get(`${API}/courses?search=cached`).expect(200);
      expect(list.body.data[0].thumbnailVariants.small).toContain('w_320');
    });

    it('is invalidated when the course changes', async () => {
      const before = await http()
        .get(`${API}/courses/${course.id}`)
        .expect(200);
      expect(before.body.subtitle).toBeNull();

      await http()
        .patch(`${API}/courses/${course.id}`)
        .set(as('admin'))
        .send({ subtitle: 'Now with a subtitle' })
        .expect(200);
      const after = await http().get(`${API}/courses/${course.id}`).expect(200);
      expect(after.body.subtitle).toBe('Now with a subtitle');
    });

    it('is invalidated when counters change (raw SQL) and when lessons are added', async () => {
      await http()
        .post(`${API}/enrollments`)
        .set(as('student'))
        .send({ courseId: course.id })
        .expect(201);
      const page = await http().get(`${API}/courses/${course.id}`).expect(200);
      expect(page.body.studentsCount).toBe(1);

      await http()
        .post(`${API}/sections/${course.sectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Bonus')
        .field('type', 'article')
        .field('content', 'More content')
        .expect(201);
      const list = await http().get(`${API}/courses?search=cached`).expect(200);
      expect(list.body.data[0].lessonsCount).toBe(2);
    });

    it('keeps per-user data out of the shared cache', async () => {
      type Page = { curriculum: { lessons: { locked: boolean }[] }[] };
      const locks = (page: Page) =>
        page.curriculum.flatMap((s) => s.lessons.map((l) => l.locked));
      const anonymous = await http()
        .get(`${API}/courses/${course.id}`)
        .expect(200);
      expect(anonymous.body.viewer).toMatchObject({ enrolled: false });
      expect(locks(anonymous.body as Page)).toEqual([true, true]);

      // A student's page is built on the cached one: lessons unlocked
      const enrolled = await http()
        .get(`${API}/courses/${course.id}`)
        .set(as('student'))
        .expect(200);
      expect(enrolled.body.viewer).toMatchObject({
        enrolled: true,
        canManage: false,
        progressPercent: 0,
      });
      expect(locks(enrolled.body as Page)).toEqual([false, false]);
      const outsider = await http()
        .get(`${API}/courses/${course.id}`)
        .set(as('student2'))
        .expect(200);
      expect(outsider.body.viewer).toMatchObject({ enrolled: false });
      expect(locks(outsider.body as Page)).toEqual([true, true]);

      // ...without changing the cached page
      const again = await http().get(`${API}/courses/${course.id}`).expect(200);
      expect(again.body.viewer).toMatchObject({ enrolled: false });
      expect(locks(again.body as Page)).toEqual([true, true]);

      // The owner's page is computed in full
      const owner = await http()
        .get(`${API}/courses/${course.id}`)
        .set(as('teacher'))
        .expect(200);
      expect(owner.body.viewer).toMatchObject({ canManage: true });
      expect(locks(owner.body as Page)).toEqual([false, false]);
    });

    it('hides deleted courses immediately', async () => {
      const temp = await publishedCourse('teacher', 'Short lived course');
      await http().get(`${API}/courses/${temp.id}`).expect(200);
      await http()
        .delete(`${API}/courses/${temp.id}`)
        .set(as('teacher'))
        .expect(200);
      await http().get(`${API}/courses/${temp.id}`).expect(404);
      const list = await http().get(`${API}/courses?search=short`).expect(200);
      expect(list.body.data).toEqual([]);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Real-time (Socket.IO)', () => {
    const sockets: Socket[] = [];

    const connect = (token?: string) => {
      const socket = io(`${baseUrl}/realtime`, {
        auth: token ? { token } : {},
        transports: ['websocket'],
        reconnection: false,
      });
      sockets.push(socket);
      return socket;
    };
    const next = <T>(socket: Socket, event: string, timeoutMs = 3000) =>
      new Promise<T>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`No "${event}" within ${timeoutMs}ms`)),
          timeoutMs,
        );
        socket.once(event, (payload: T) => {
          clearTimeout(timer);
          resolve(payload);
        });
      });

    afterAll(() => sockets.forEach((s) => s.disconnect()));

    it('refuses connections without a valid token', async () => {
      const socket = connect('not-a-token');
      await next(socket, 'disconnect');
      expect(socket.connected).toBe(false);
    });

    it('pushes new notifications live', async () => {
      const socket = connect(ctx.sessions.student2.accessToken);
      const ready = await next<{ userId: string; unreadNotifications: number }>(
        socket,
        'ready',
      );
      expect(ready.userId).toBe(idOf('student2'));

      const incoming = next<{
        notification: { title: string };
        unreadCount: number;
      }>(socket, 'notification:new');
      await http()
        .post(`${API}/notifications`)
        .set(as('admin'))
        .send({ userId: idOf('student2'), title: 'Hello live', message: 'Hi!' })
        .expect(201);
      const pushed = await incoming;
      expect(pushed.notification.title).toBe('Hello live');
      expect(pushed.unreadCount).toBe(ready.unreadNotifications + 1);
    });

    it('course rooms: participants only, live questions and new lessons', async () => {
      const course = await publishedCourse('teacher', 'Live course');
      const outsider = connect(ctx.sessions.student2.accessToken);
      await next(outsider, 'ready');
      const refused = (await outsider.emitWithAck('course:join', {
        courseId: course.id,
      })) as { ok: boolean };
      expect(refused.ok).toBe(false);

      await http()
        .post(`${API}/enrollments`)
        .set(as('student'))
        .send({ courseId: course.id })
        .expect(201);
      const member = connect(ctx.sessions.student.accessToken);
      await next(member, 'ready');
      expect(
        await member.emitWithAck('course:join', { courseId: course.id }),
      ).toEqual({ ok: true, courseId: course.id });

      const question = next<{ title: string }>(member, 'question:new');
      await http()
        .post(`${API}/courses/${course.id}/questions`)
        .set(as('teacher'))
        .send({ title: 'Welcome thread', body: 'Ask anything here' })
        .expect(201);
      expect((await question).title).toBe('Welcome thread');

      const lesson = next<{ title: string }>(member, 'lesson:new');
      await http()
        .post(`${API}/sections/${course.sectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Fresh lesson')
        .field('type', 'article')
        .field('content', 'New!')
        .expect(201);
      expect((await lesson).title).toBe('Fresh lesson');
    });

    it('tells the buyer when an order is paid', async () => {
      const course = await publishedCourse('teacher', 'Live paid course', {
        price: 100,
      });
      const socket = connect(ctx.sessions.student2.accessToken);
      await next(socket, 'ready');
      const checkout = await http()
        .post(`${API}/orders/checkout`)
        .set(as('student2'))
        .send({ courseIds: [course.id] })
        .expect(201);
      const update = next<{ orderId: string; status: string }>(
        socket,
        'order:updated',
      );
      await http()
        .get(`${API}/payments/fake/${checkout.body.order.id}/complete`)
        .expect(200);
      expect(await update).toMatchObject({
        orderId: checkout.body.order.id,
        status: 'paid',
      });
    });

    it('takes students out of the course room when their enrollment ends', async () => {
      const course = await publishedCourse('teacher', 'Room exit course');
      const enrollment = await http()
        .post(`${API}/enrollments`)
        .set(as('student'))
        .send({ courseId: course.id })
        .expect(201);
      const socket = connect(ctx.sessions.student.accessToken);
      await next(socket, 'ready');
      expect(
        await socket.emitWithAck('course:join', { courseId: course.id }),
      ).toMatchObject({ ok: true });

      await http()
        .delete(`${API}/enrollments/${enrollment.body.id}`)
        .set(as('student'))
        .expect(200);
      let received = false;
      socket.on('lesson:new', () => (received = true));
      await http()
        .post(`${API}/sections/${course.sectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'After leaving')
        .field('type', 'article')
        .field('content', 'Not for them')
        .expect(201);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(received).toBe(false);
    });

    it('closes the connection when the access token expires', async () => {
      const [{ tokenVersion }] = await ctx.db.query<{ tokenVersion: number }[]>(
        `SELECT "tokenVersion" FROM users WHERE id = $1`,
        [idOf('student')],
      );
      const shortLived = await ctx.app
        .get(JwtService)
        .signAsync(
          { sub: idOf('student'), role: Role.STUDENT, tv: tokenVersion },
          { secret: process.env.JWT_ACCESS_SECRET, expiresIn: 2 },
        );
      const socket = connect(shortLived);
      await next(socket, 'ready');
      const expired = next(socket, 'session:expired', 4000);
      const closed = next<string>(socket, 'disconnect', 4000);
      await expired;
      expect(await closed).toBe('io server disconnect');
    });

    it('disconnects every socket of a user whose sessions end', async () => {
      const first = connect(ctx.sessions.student2.accessToken);
      const second = connect(ctx.sessions.student2.accessToken);
      await Promise.all([next(first, 'ready'), next(second, 'ready')]);
      const gone = Promise.all([
        next<string>(first, 'disconnect'),
        next<string>(second, 'disconnect'),
      ]);
      await http().post(`${API}/auth/logout`).set(as('student2')).expect(200);
      expect(await gone).toEqual([
        'io server disconnect',
        'io server disconnect',
      ]);

      // The old token can't reconnect; a fresh login can.
      const stale = connect(ctx.sessions.student2.accessToken);
      await next(stale, 'disconnect');
      await ctx.login('student2');
      await next(connect(ctx.sessions.student2.accessToken), 'ready');
    });
  });

  // ---------------------------------------------------------------------------
  describe('Stripe', () => {
    let stripe: StripeGateway;
    let course: { id: string };

    beforeAll(async () => {
      stripe = ctx.app
        .get<PaymentGateways>(PAYMENT_GATEWAYS)
        .get(PaymentProvider.STRIPE) as StripeGateway;
      course = await publishedCourse('teacher', 'Stripe course', {
        price: 250,
      });
    });

    const webhook = (
      event: Record<string, unknown>,
      secret = 'whsec_test_secret',
    ) => {
      const payload = JSON.stringify(event);
      return http()
        .post(`${API}/payments/stripe/webhook`)
        .set('Content-Type', 'application/json')
        .set(
          'stripe-signature',
          Stripe.webhooks.generateTestHeaderString({ payload, secret }),
        )
        .send(payload);
    };

    it('lists the enabled payment methods', async () => {
      const res = await http().get(`${API}/payments/providers`).expect(200);
      expect(res.body).toEqual({
        providers: ['fake', 'stripe'],
        default: 'fake',
      });
    });

    it('opens a Stripe Checkout session for the order', async () => {
      const create = jest
        .spyOn(stripe.stripe.checkout.sessions, 'create')
        .mockResolvedValue({
          id: 'cs_test_123',
          url: 'https://checkout.stripe.com/c/pay/cs_test_123',
        } as never);
      const res = await http()
        .post(`${API}/orders/checkout`)
        .set(as('student'))
        .send({ courseIds: [course.id], provider: 'stripe' })
        .expect(201);
      expect(res.body.checkoutUrl).toBe(
        'https://checkout.stripe.com/c/pay/cs_test_123',
      );
      expect(res.body.order).toMatchObject({
        provider: 'stripe',
        providerOrderId: 'cs_test_123',
      });
      const params = create.mock.calls[0][0]!;
      expect(params).toMatchObject({
        mode: 'payment',
        client_reference_id: res.body.order.id,
        customer_email: 'student@test.com',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'egp',
              unit_amount: 25000,
              product_data: { name: 'Stripe course' },
            },
          },
        ],
      });
      create.mockRestore();
    });

    it('refuses unknown payment methods', async () => {
      await http()
        .post(`${API}/orders/checkout`)
        .set(as('student'))
        .send({ courseIds: [course.id], provider: 'paymob' })
        .expect(400);
    });

    it('rejects webhooks with a bad signature', async () => {
      await webhook(
        {
          id: 'evt_1',
          type: 'checkout.session.completed',
          data: { object: {} },
        },
        'whsec_wrong',
      ).expect(401);
      await http()
        .post(`${API}/payments/stripe/webhook`)
        .send({ type: 'checkout.session.completed' })
        .expect(401);
    });

    it('marks the order paid from a signed checkout.session.completed', async () => {
      const [{ id: orderId }] = await ctx.db.query<{ id: string }[]>(
        `SELECT id FROM orders WHERE "providerOrderId" = 'cs_test_123'`,
      );
      const session = {
        id: 'cs_test_123',
        object: 'checkout.session',
        client_reference_id: orderId,
        payment_status: 'paid',
        amount_total: 25000,
        currency: 'egp',
        payment_intent: 'pi_test_123',
      };

      // A tampered amount is refused
      const tampered = await webhook({
        id: 'evt_2',
        type: 'checkout.session.completed',
        data: { object: { ...session, amount_total: 100 } },
      }).expect(200);
      expect(tampered.body.status).toBe('failed');

      const res = await webhook({
        id: 'evt_3',
        type: 'checkout.session.completed',
        data: { object: session },
      }).expect(200);
      expect(res.body.status).toBe('paid');
      const order = await http()
        .get(`${API}/orders/${orderId}`)
        .set(as('student'))
        .expect(200);
      expect(order.body).toMatchObject({
        status: 'paid',
        providerTransactionId: 'pi_test_123',
      });
    });

    it('refunds through Stripe and applies refunds made in the Stripe dashboard', async () => {
      const [{ id: orderId }] = await ctx.db.query<{ id: string }[]>(
        `SELECT id FROM orders WHERE "providerOrderId" = 'cs_test_123'`,
      );
      const refund = jest
        .spyOn(stripe.stripe.refunds, 'create')
        .mockResolvedValue({ id: 're_test_1', status: 'succeeded' } as never);
      const res = await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({ reason: 'Asked for it' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'refunded',
        providerRefundId: 're_test_1',
      });
      // A full refund: Stripe computes the amount (no rounding on our side)
      expect(refund).toHaveBeenCalledWith(
        expect.objectContaining({ payment_intent: 'pi_test_123' }),
      );
      expect(refund.mock.calls[0][0]).not.toHaveProperty('amount');
      refund.mockRestore();

      // Stripe then confirms with charge.refunded: nothing happens twice
      const confirm = await webhook({
        id: 'evt_4',
        type: 'charge.refunded',
        data: {
          object: {
            id: 'ch_1',
            object: 'charge',
            amount: 25000,
            amount_refunded: 25000,
            payment_intent: 'pi_test_123',
          },
        },
      }).expect(200);
      expect(confirm.body.status).toBe('refunded');
    });

    // -- helpers for the next tests -------------------------------------------
    let sessions = 0;
    /** Checkout through (mocked) Stripe: the order, its session and the params sent. */
    async function stripeCheckout(who: string, courseId: string) {
      const sessionId = `cs_test_${++sessions}`;
      const create = jest
        .spyOn(stripe.stripe.checkout.sessions, 'create')
        .mockResolvedValue({
          id: sessionId,
          url: `https://checkout.stripe.com/c/pay/${sessionId}`,
        } as never);
      const res = await http()
        .post(`${API}/orders/checkout`)
        .set(as(who))
        .send({ courseIds: [courseId], provider: 'stripe' })
        .expect(201);
      const params = create.mock.calls[0][0]!;
      create.mockRestore();
      return { orderId: res.body.order.id as string, sessionId, params };
    }
    const sessionEvent = (
      type: string,
      orderId: string,
      sessionId: string,
      object: Record<string, unknown>,
    ) =>
      webhook({
        id: `evt_${type}_${sessionId}`,
        type,
        data: {
          object: {
            id: sessionId,
            object: 'checkout.session',
            client_reference_id: orderId,
            payment_intent: `pi_${sessionId}`,
            ...object,
          },
        },
      });
    const chargeRefunded = (
      sessionId: string,
      amount: number,
      refunded: number,
    ) =>
      webhook({
        id: `evt_refund_${sessionId}_${refunded}`,
        type: 'charge.refunded',
        data: {
          object: {
            id: `ch_${sessionId}`,
            object: 'charge',
            amount,
            amount_refunded: refunded,
            payment_intent: `pi_${sessionId}`,
          },
        },
      });
    const orderStatus = async (orderId: string) =>
      (
        await ctx.db.query<{ status: string }[]>(
          `SELECT status FROM orders WHERE id = $1`,
          [orderId],
        )
      )[0].status;
    const enrolled = async (who: string, courseId: string) =>
      (
        await ctx.db.query<{ n: number }[]>(
          `SELECT COUNT(*)::int AS n FROM enrollments WHERE "studentId" = $1 AND "courseId" = $2`,
          [idOf(who), courseId],
        )
      )[0].n === 1;
    const adminAlerts = async () =>
      (
        await http()
          .get(`${API}/notifications/me?limit=100`)
          .set(as('admin'))
          .expect(200)
      ).body.data
        .filter((n: { title: string }) => n.title === 'Order needs attention')
        .map((n: { message: string }) => n.message) as string[];

    it('charges zero-decimal currencies in whole units', async () => {
      const yen = await publishedCourse('teacher', 'Yen course', {
        price: 1000,
        currency: 'JPY',
      });
      const { orderId, sessionId, params } = await stripeCheckout(
        'student2',
        yen.id,
      );
      expect(params.line_items![0].price_data).toMatchObject({
        currency: 'jpy',
        unit_amount: 1000, // not 100000
      });
      const paid = await sessionEvent(
        'checkout.session.completed',
        orderId,
        sessionId,
        { payment_status: 'paid', amount_total: 1000, currency: 'jpy' },
      ).expect(200);
      expect(paid.body.status).toBe('paid');
    });

    it('refuses three-decimal currencies for Stripe (other methods still work)', async () => {
      const dinar = await publishedCourse('teacher', 'Dinar course', {
        price: 10,
        currency: 'KWD',
      });
      const res = await http()
        .post(`${API}/orders/checkout`)
        .set(as('student2'))
        .send({ courseIds: [dinar.id], provider: 'stripe' })
        .expect(400);
      expect(res.body.message).toContain('KWD');
      await http()
        .post(`${API}/orders/checkout`)
        .set(as('student2'))
        .send({ courseIds: [dinar.id], provider: 'fake' })
        .expect(201);
    });

    it('applies a full refund made in the Stripe dashboard', async () => {
      const paidCourse = await publishedCourse('teacher', 'Dashboard refund', {
        price: 120,
      });
      const { orderId, sessionId } = await stripeCheckout(
        'student2',
        paidCourse.id,
      );
      await sessionEvent('checkout.session.completed', orderId, sessionId, {
        payment_status: 'paid',
        amount_total: 12000,
        currency: 'egp',
      }).expect(200);
      expect(await enrolled('student2', paidCourse.id)).toBe(true);

      const res = await chargeRefunded(sessionId, 12000, 12000).expect(200);
      expect(res.body.status).toBe('refunded');
      expect(await orderStatus(orderId)).toBe('refunded');
      expect(await enrolled('student2', paidCourse.id)).toBe(false);
    });

    it('leaves partial dashboard refunds to the admins', async () => {
      const paidCourse = await publishedCourse('teacher', 'Partial refund', {
        price: 300,
      });
      const { orderId, sessionId } = await stripeCheckout(
        'student2',
        paidCourse.id,
      );
      await sessionEvent('checkout.session.completed', orderId, sessionId, {
        payment_status: 'paid',
        amount_total: 30000,
        currency: 'egp',
      }).expect(200);

      const res = await chargeRefunded(sessionId, 30000, 10000).expect(200);
      expect(res.body).toMatchObject({ partialRefund: true, status: 'paid' });
      expect(await orderStatus(orderId)).toBe('paid');
      expect(await enrolled('student2', paidCourse.id)).toBe(true);
      expect(await adminAlerts()).toContainEqual(
        expect.stringContaining('partial refund at Stripe (100 EGP)'),
      );
    });

    it('waits for delayed payments, and fails failed or expired sessions', async () => {
      const slow = await publishedCourse('teacher', 'Bank transfer course', {
        price: 80,
      });
      const first = await stripeCheckout('student2', slow.id);
      const unpaid = await sessionEvent(
        'checkout.session.completed',
        first.orderId,
        first.sessionId,
        { payment_status: 'unpaid', amount_total: 8000, currency: 'egp' },
      ).expect(200);
      expect(unpaid.body).toMatchObject({ pending: true });
      expect(await orderStatus(first.orderId)).toBe('pending');
      await sessionEvent(
        'checkout.session.async_payment_failed',
        first.orderId,
        first.sessionId,
        { payment_status: 'unpaid' },
      ).expect(200);
      expect(await orderStatus(first.orderId)).toBe('failed');

      const second = await stripeCheckout('student2', slow.id);
      await sessionEvent(
        'checkout.session.expired',
        second.orderId,
        second.sessionId,
        { payment_status: 'unpaid' },
      ).expect(200);
      expect(await orderStatus(second.orderId)).toBe('failed');
      expect(await enrolled('student2', slow.id)).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Deleted courses & accounts: money and access', () => {
    const pay = async (who: string, courseId: string) => {
      const checkout = await http()
        .post(`${API}/orders/checkout`)
        .set(as(who))
        .send({ courseIds: [courseId], provider: 'fake' })
        .expect(201);
      return checkout.body.order.id as string;
    };
    const complete = (orderId: string) =>
      http().get(`${API}/payments/fake/${orderId}/complete`).expect(200);
    const enrollmentCount = async (who: string, courseId: string) =>
      (
        await ctx.db.query<{ n: number }[]>(
          `SELECT COUNT(*)::int AS n FROM enrollments WHERE "studentId" = $1 AND "courseId" = $2`,
          [idOf(who), courseId],
        )
      )[0].n;

    it('a refund removes access even while the course is deleted', async () => {
      const course = await publishedCourse('teacher', 'Refund after delete', {
        price: 90,
      });
      const orderId = await pay('student2', course.id);
      await complete(orderId);
      expect(await enrollmentCount('student2', course.id)).toBe(1);

      await http()
        .delete(`${API}/courses/${course.id}`)
        .set(as('admin'))
        .expect(200);
      await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({ reason: 'Course removed' })
        .expect(200);
      await http()
        .post(`${API}/admin/deleted-courses/${course.id}/recover`)
        .set(as('admin'))
        .expect(200);
      expect(await enrollmentCount('student2', course.id)).toBe(0);
    });

    it('a payment completed after its course was deleted enrolls the buyer and alerts the admins', async () => {
      const course = await publishedCourse('teacher', 'Deleted while paying', {
        price: 70,
      });
      const orderId = await pay('student2', course.id);
      await http()
        .delete(`${API}/courses/${course.id}`)
        .set(as('teacher'))
        .expect(200);
      await complete(orderId);

      expect(await enrollmentCount('student2', course.id)).toBe(1);
      const alerts = (
        await http()
          .get(`${API}/notifications/me?limit=100`)
          .set(as('admin'))
          .expect(200)
      ).body.data.map((n: { message: string }) => n.message) as string[];
      expect(alerts).toContainEqual(
        expect.stringContaining(
          `Order ${orderId}: paid for 1 course(s) deleted`,
        ),
      );
    });

    it('answers 404, not 500, for the content of a deleted course', async () => {
      const course = await publishedCourse('teacher', 'Gone course');
      await http()
        .delete(`${API}/courses/${course.id}`)
        .set(as('teacher'))
        .expect(200);
      await http()
        .patch(`${API}/lessons/${course.lessonId}`)
        .set(as('teacher'))
        .field('title', 'Renamed')
        .expect(404);
      await http()
        .post(`${API}/sections/${course.sectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'New')
        .field('type', 'article')
        .field('content', 'x')
        .expect(404);
      await http()
        .get(`${API}/lessons/${course.lessonId}/quiz`)
        .set(as('teacher'))
        .expect(404);
    });

    it('lets students leave a course that was deleted', async () => {
      const course = await publishedCourse('teacher', 'Leave deleted course');
      const enrollment = await http()
        .post(`${API}/enrollments`)
        .set(as('student2'))
        .send({ courseId: course.id })
        .expect(201);
      await http()
        .delete(`${API}/courses/${course.id}`)
        .set(as('admin'))
        .expect(200);
      await http()
        .delete(`${API}/enrollments/${enrollment.body.id}`)
        .set(as('student2'))
        .expect(200);
    });

    it('stops selling the courses of a deleted instructor', async () => {
      await ctx.signUp('goner', Role.INSTRUCTOR);
      const course = await publishedCourse('goner', 'Orphan course', {
        price: 50,
      });
      const review = await http()
        .post(`${API}/courses`)
        .set(as('goner'))
        .send({ title: 'Waiting course', description: DESCRIPTION, categoryId })
        .expect(201);
      await ctx.db.query(
        `UPDATE courses SET status = 'pending_review' WHERE id = $1`,
        [review.body.id],
      );

      await http()
        .delete(`${API}/users/${idOf('goner')}`)
        .set(as('admin'))
        .expect(200);
      const rows = await ctx.db.query<{ id: string; status: string }[]>(
        `SELECT id, status FROM courses WHERE id IN ($1, $2)`,
        [course.id, review.body.id],
      );
      expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({
        [course.id]: 'archived',
        [review.body.id]: 'draft',
      });
      await http()
        .post(`${API}/orders/checkout`)
        .set(as('student2'))
        .send({ courseIds: [course.id] })
        .expect(404);
    });

    it('shows instructor profile changes at once (cache invalidated)', async () => {
      const before = await http()
        .get(`${API}/instructors/${idOf('teacher')}`)
        .expect(200);
      expect(before.body.bio).not.toBe('Teaching since 2010');
      await http()
        .patch(`${API}/users/me`)
        .set(as('teacher'))
        .send({ bio: 'Teaching since 2010' })
        .expect(200);
      const after = await http()
        .get(`${API}/instructors/${idOf('teacher')}`)
        .expect(200);
      expect(after.body.bio).toBe('Teaching since 2010');
    });
  });

  // ---------------------------------------------------------------------------
  describe('Metrics', () => {
    it('exposes Prometheus metrics with route patterns, not raw URLs', async () => {
      const res = await http().get(`${API}/metrics`).expect(200);
      expect(res.headers['content-type']).toContain('text/plain');
      expect(res.text).toMatch(
        /lms_http_request_duration_seconds_count\{method="GET",route="\/api\/v1\/courses\/:idOrSlug",status="200"\} \d+/,
      );
      // Course pages were requested by id and slug: none may become a label
      const courses = await ctx.db.query<{ id: string; slug: string }[]>(
        `SELECT id, slug FROM courses`,
      );
      for (const course of courses) {
        expect(res.text).not.toContain(course.id);
        expect(res.text).not.toContain(course.slug);
      }
      expect(res.text).toMatch(
        /lms_orders_paid_total\{provider="stripe",currency="EGP"\} [1-9]/,
      );
      expect(res.text).toMatch(
        /lms_orders_paid_total\{provider="stripe",currency="JPY"\} 1/,
      );
      expect(res.text).toMatch(/lms_cache_operations\{result="hit"\} [1-9]/);
      expect(res.text).toContain('lms_process_resident_memory_bytes');
      expect(res.text).toContain('# TYPE lms_jobs_failed_total counter');
    });
  });
});
