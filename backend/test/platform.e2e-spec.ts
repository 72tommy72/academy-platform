/**
 * Phase 5 end to end: transactional emails, refunds (through the gateway and
 * from Paymob callbacks), direct video uploads, the audit log, maintenance
 * jobs and the health check.
 */
import { Role } from '../src/common/enums/role.enum';
import { PaymentProvider } from '../src/modules/commerce/commerce.enums';
import { OrdersService } from '../src/modules/commerce/orders.service';
import {
  PAYMENT_GATEWAYS,
  PaymentGateways,
  PaymentGateway,
  TransactionState,
} from '../src/modules/commerce/payments/payment-gateway';
import { computePaymobHmac } from '../src/modules/commerce/payments/paymob-hmac';
import { VideoProcessingService } from '../src/modules/lessons/video-processing.service';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Platform (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;

  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const mailsTo = (who: string) => ctx.mailsTo(`${who}@test.com`);
  const lastMailTo = async (who: string) => (await mailsTo(who)).at(-1)!;

  async function draftCourse(teacher: string, title: string, price = 0) {
    const course = await http()
      .post(`${API}/courses`)
      .set(as(teacher))
      .send({ title, description: DESCRIPTION, categoryId, price })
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
    return {
      id: course.body.id as string,
      sectionId: section.body.id as string,
      lessonId: lesson.body.id as string,
    };
  }

  async function publishedCourse(teacher: string, title: string, price = 0) {
    const course = await draftCourse(teacher, title, price);
    await http()
      .post(`${API}/courses/${course.id}/submit`)
      .set(as(teacher))
      .expect(200);
    await http()
      .post(`${API}/courses/${course.id}/approve`)
      .set(as('admin'))
      .expect(200);
    return course;
  }

  /** Buys a course with the development gateway; returns the paid order id. */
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

  const order = async (id: string) =>
    (await http().get(`${API}/orders/${id}`).set(as('admin')).expect(200))
      .body as Record<string, unknown>;

  const adminAlerts = async () =>
    (
      (
        await http()
          .get(`${API}/notifications/me?limit=100`)
          .set(as('admin'))
          .expect(200)
      ).body.data as { title: string; message: string }[]
    )
      .filter((n) => n.title === 'Order needs attention')
      .map((n) => n.message);

  const auditLogs = async (query: string) =>
    (
      await http()
        .get(`${API}/admin/audit-logs?${query}`)
        .set(as('admin'))
        .expect(200)
    ).body as {
      data: Record<string, unknown>[];
      meta: { total: number };
    };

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
  describe('Transactional emails', () => {
    it('sends the verification email through the job queue', async () => {
      const mail = (await mailsTo('student'))[0];
      expect(mail.subject).toBe('Confirm your email');
      expect(mail.html).toContain(
        `/activate/${ctx.mail.activation.get('student@test.com')}`,
      );
    });

    it('tells instructors about review decisions, with the feedback escaped', async () => {
      const course = await draftCourse('teacher', 'Review me');
      await http()
        .post(`${API}/courses/${course.id}/submit`)
        .set(as('teacher'))
        .expect(200);
      await http()
        .post(`${API}/courses/${course.id}/reject`)
        .set(as('admin'))
        .send({ reason: '<b>Add</b> exercises & a final quiz please' })
        .expect(200);

      const rejected = await lastMailTo('teacher');
      expect(rejected.subject).toBe('"Review me" needs changes');
      expect(rejected.html).toContain(
        '&lt;b&gt;Add&lt;/b&gt; exercises &amp; a final quiz please',
      );
      expect(rejected.html).not.toContain('<b>Add</b>');

      await http()
        .post(`${API}/courses/${course.id}/submit`)
        .set(as('teacher'))
        .expect(200);
      await http()
        .post(`${API}/courses/${course.id}/approve`)
        .set(as('admin'))
        .expect(200);
      expect((await lastMailTo('teacher')).subject).toBe('"Review me" is live');
    });

    it('sends a receipt after a purchase', async () => {
      const course = await publishedCourse('teacher', 'Receipt course', 450);
      const orderId = await buy('student', course.id);

      const receipt = await lastMailTo('student');
      expect(receipt.subject).toBe(
        `Your receipt — order ${orderId.slice(0, 8).toUpperCase()}`,
      );
      expect(receipt.html).toContain('Receipt course');
      expect(receipt.html).toContain('450.00 EGP');
      expect(receipt.html).toContain('Test payment');
    });

    it('sends the certificate when a course is completed', async () => {
      const course = await publishedCourse('teacher', 'Short free course');
      await http()
        .post(`${API}/enrollments`)
        .set(as('student2'))
        .send({ courseId: course.id })
        .expect(201);
      await http()
        .post(`${API}/lessons/${course.lessonId}/complete`)
        .set(as('student2'))
        .expect(200);

      const mail = await lastMailTo('student2');
      expect(mail.subject).toBe('Your certificate for "Short free course"');
      expect(mail.html).toMatch(
        /http:\/\/api\.test\/api\/v1\/certificates\/verify\/LMS-[A-Z0-9]{4}-[A-Z0-9]{4}\/pdf/,
      );
    });
  });

  // ---------------------------------------------------------------------------
  describe('Refunds', () => {
    let course: { id: string; lessonId: string };

    beforeAll(async () => {
      course = await publishedCourse('teacher', 'Refundable course', 500);
    });

    it('refunds through the gateway, keeps the reason and removes access', async () => {
      const orderId = await buy('student', course.id);
      await http()
        .get(`${API}/lessons/${course.lessonId}`)
        .set(as('student'))
        .expect(200);

      const res = await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({ reason: 'Bought by mistake' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'refunded',
        refundReason: 'Bought by mistake',
        providerRefundId: `fake-refund-${orderId}`,
      });
      await http()
        .get(`${API}/lessons/${course.lessonId}`)
        .set(as('student'))
        .expect(403);
      expect((await lastMailTo('student')).subject).toBe(
        `Refund for order ${orderId.slice(0, 8).toUpperCase()}`,
      );

      await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({})
        .expect(409);
    });

    it('asks for a manual refund when the gateway can not refund the order', async () => {
      const orderId = await buy('student', course.id);
      // Paid with Paymob while the server now runs another gateway
      await ctx.db.query(
        `UPDATE orders SET provider = 'paymob', "providerTransactionId" = '111222' WHERE id = $1`,
        [orderId],
      );

      const refused = await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({})
        .expect(409);
      expect(refused.body.message).toContain('"manual": true');
      expect((await order(orderId)).status).toBe('paid');

      const res = await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({ manual: true, reason: 'Refunded from the Paymob dashboard' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'refunded',
        providerRefundId: null,
      });
    });

    it('validates the refund request', async () => {
      const orderId = await buy('student2', course.id);
      await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({ manual: 'yes', reason: 'x'.repeat(501) })
        .expect(400);
      await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({ reason: 'Duplicate purchase' })
        .expect(200);
    });

    it('keeps access another paid order covers, and flags the duplicate payment', async () => {
      const dup = await publishedCourse('teacher', 'Bought twice', 200);
      const first = await http()
        .post(`${API}/orders/checkout`)
        .set(as('student2'))
        .send({ courseIds: [dup.id] })
        .expect(201);
      // Going back to checkout supersedes (cancels) the first order...
      const second = await http()
        .post(`${API}/orders/checkout`)
        .set(as('student2'))
        .send({ courseIds: [dup.id] })
        .expect(201);
      await http()
        .get(`${API}/payments/fake/${second.body.order.id}/complete`)
        .expect(200);
      // ...but the buyer still pays the first payment page too
      await http()
        .get(`${API}/payments/fake/${first.body.order.id}/complete`)
        .expect(200);
      expect((await order(first.body.order.id as string)).status).toBe('paid');
      expect(await adminAlerts()).toContainEqual(
        expect.stringContaining(
          `Order ${first.body.order.id}: paid for 1 course(s) the buyer already owned`,
        ),
      );

      await http()
        .post(`${API}/orders/${second.body.order.id}/refund`)
        .set(as('admin'))
        .send({ reason: 'Duplicate payment' })
        .expect(200);
      await http()
        .get(`${API}/lessons/${dup.lessonId}`)
        .set(as('student2'))
        .expect(200); // still paid by the first order

      await http()
        .post(`${API}/orders/${first.body.order.id}/refund`)
        .set(as('admin'))
        .send({})
        .expect(200);
      await http()
        .get(`${API}/lessons/${dup.lessonId}`)
        .set(as('student2'))
        .expect(403);
      expect(
        (await order(first.body.order.id as string)).accessRevokedAt,
      ).toBeTruthy();
    });

    it('waits for the provider when a refund is still pending', async () => {
      const orderId = await buy('student', course.id);
      const gateway = ctx.app
        .get<PaymentGateways>(PAYMENT_GATEWAYS)
        .get(PaymentProvider.FAKE)!;
      jest.spyOn(gateway, 'refund').mockResolvedValueOnce({
        transactionId: 'rf-pending-1',
        pending: true,
      });

      const res = await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({ reason: 'Wallet refund' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'paid',
        refundPending: true,
        providerRefundId: 'rf-pending-1',
        refundReason: 'Wallet refund',
      });
      await http()
        .get(`${API}/lessons/${course.lessonId}`)
        .set(as('student'))
        .expect(200);

      const again = await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({})
        .expect(409);
      expect(again.body.message).toContain('already in progress');

      const done = await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({ manual: true })
        .expect(200);
      expect(done.body).toMatchObject({
        status: 'refunded',
        refundReason: 'Wallet refund', // kept from the first call
        providerRefundId: 'rf-pending-1',
      });
    });

    describe('Paymob callbacks', () => {
      /** The enabled gateways, keyed by provider (white-box, for tests). */
      const registry = () =>
        (
          ctx.app.get<PaymentGateways>(PAYMENT_GATEWAYS) as unknown as {
            byProvider: Map<PaymentProvider, PaymentGateway>;
          }
        ).byProvider;
      afterEach(() => {
        registry().delete(PaymentProvider.PAYMOB);
      });

      /** Pretend Paymob is configured and answers a transaction inquiry. */
      const paymobAnswers = (state: TransactionState | null) => {
        const inquiry = jest.fn().mockResolvedValue(state);
        registry().set(PaymentProvider.PAYMOB, {
          provider: PaymentProvider.PAYMOB,
          requiresPhone: true,
          createCheckout: jest.fn(),
          refund: jest.fn(),
          fetchTransaction: inquiry,
        });
        return inquiry;
      };

      const sign = (obj: Record<string, unknown>) =>
        computePaymobHmac(obj, 'test_hmac_secret');
      const transaction = (
        orderId: string,
        paymobOrderId: number,
        overrides: Record<string, unknown> = {},
      ) => ({
        id: 777001,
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
        order: { id: paymobOrderId, merchant_order_id: orderId },
        source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
        ...overrides,
      });
      const send = (obj: Record<string, unknown>) =>
        http()
          .post(`${API}/payments/paymob/webhook?hmac=${sign(obj)}`)
          .send({ type: 'TRANSACTION', obj })
          .expect(200);

      /** A paid order as if it had been paid with Paymob. */
      async function paymobOrder(
        who: string,
        paymobOrderId: number,
        txId: number,
      ) {
        const orderId = await buy(who, course.id);
        await ctx.db.query(
          `UPDATE orders SET provider = 'paymob', "providerOrderId" = $2, "providerTransactionId" = $3 WHERE id = $1`,
          [orderId, String(paymobOrderId), String(txId)],
        );
        return orderId;
      }

      let orderId: string;

      it('ignores refund transactions themselves and other transactions', async () => {
        orderId = await paymobOrder('student', 5001, 777001);

        const child = await send(
          transaction(orderId, 5001, {
            id: 777002,
            has_parent_transaction: true,
          }),
        );
        expect(child.body.ignored).toBe('child transaction');

        const other = await send(
          transaction(orderId, 5001, { id: 777999, is_refunded: true }),
        );
        expect(other.body.ignored).toBe('not the paying transaction');
        expect((await order(orderId)).status).toBe('paid');
      });

      it('never trusts the unsigned refunded amount: asks an admin when it can not check', async () => {
        const res = await send(
          transaction(orderId, 5001, {
            is_refunded: true,
            refunded_amount_cents: 50000, // not covered by the HMAC
          }),
        );
        expect(res.body).toMatchObject({ status: 'paid', needsReview: true });
        expect((await order(orderId)).status).toBe('paid');
        expect(await adminAlerts()).toContainEqual(
          expect.stringContaining(`Order ${orderId}: Paymob reports a refund`),
        );
      });

      it('checks the refund with Paymob: a partial refund leaves the order alone', async () => {
        const inquiry = paymobAnswers({
          amountMinor: 50000,
          refundedMinor: 10000,
          voided: false,
        });
        const res = await send(
          transaction(orderId, 5001, {
            is_refunded: true,
            refunded_amount_cents: 50000,
          }),
        );
        expect(inquiry).toHaveBeenCalledWith('777001');
        expect(res.body).toMatchObject({ status: 'paid', partialRefund: true });
        expect((await order(orderId)).status).toBe('paid');
      });

      it('applies a full refund confirmed by Paymob, once', async () => {
        paymobAnswers({
          amountMinor: 50000,
          refundedMinor: 50000,
          voided: false,
        });
        const res = await send(
          transaction(orderId, 5001, { is_refunded: true }),
        );
        expect(res.body.status).toBe('refunded');
        expect(await order(orderId)).toMatchObject({
          status: 'refunded',
          refundReason: 'Refunded at the payment provider',
        });
        await http()
          .get(`${API}/lessons/${course.lessonId}`)
          .set(as('student'))
          .expect(403);

        const logs = await auditLogs(
          `action=order.refunded_by_provider&targetId=${orderId}`,
        );
        expect(logs.data).toHaveLength(1);
        expect(logs.data[0]).toMatchObject({
          actorId: null,
          metadata: {
            provider: 'paymob',
            transactionId: '777001',
            voided: false,
          },
        });

        // Paymob retries the callback: nothing happens twice
        const refundMails = async () =>
          (await mailsTo('student')).filter((m) =>
            m.subject.startsWith('Refund for order'),
          ).length;
        const before = await refundMails();
        await send(transaction(orderId, 5001, { is_refunded: true }));
        expect(await refundMails()).toBe(before);
      });

      it('applies a void (signed) without asking Paymob', async () => {
        const voidedId = await paymobOrder('student2', 5002, 888001);
        await send(
          transaction(voidedId, 5002, { id: 888001, is_voided: true }),
        );
        expect(await order(voidedId)).toMatchObject({
          status: 'refunded',
          refundReason: 'Voided at the payment provider',
        });
      });
    });
  });

  // ---------------------------------------------------------------------------
  describe('Direct video uploads', () => {
    let course: { id: string; sectionId: string };
    let lessonId: string;
    let prefix: string;

    beforeAll(async () => {
      course = await draftCourse('teacher', 'Video course');
      lessonId = (
        await http()
          .post(`${API}/sections/${course.sectionId}/lessons`)
          .set(as('teacher'))
          .field('title', 'Intro video')
          .field('type', 'video')
          .expect(201)
      ).body.id;
      prefix = `online-learning-platform/lessons/${course.id}/videos/${lessonId}-`;
    });

    const uploadParams = (who: string, id = lessonId) =>
      http().post(`${API}/lessons/${id}/video/upload-url`).set(as(who));
    const newPublicId = async () =>
      (await uploadParams('teacher').expect(200)).body.publicId as string;

    it('gives signed upload parameters to the owner only', async () => {
      await uploadParams('teacher2').expect(403);
      await uploadParams('student').expect(403);

      const res = await uploadParams('teacher').expect(200);
      expect(res.body.uploadUrl).toMatch(
        /^https:\/\/api\.cloudinary\.com\/v1_1\/.*\/video\/upload$/,
      );
      expect(res.body.publicId.startsWith(prefix)).toBe(true);
      expect(res.body.fields).toMatchObject({
        public_id: res.body.publicId,
        type: 'authenticated',
        eager: 'sp_auto/m3u8',
        eager_async: 'true',
        overwrite: 'false',
        notification_url:
          'http://api.test/api/v1/uploads/cloudinary/notifications',
        signature:
          'signed(allowed_formats,eager,eager_async,notification_url,overwrite,public_id,timestamp,type)',
      });
      expect(res.body.maxBytes).toBe(500 * 1024 * 1024);
      expect(new Date(res.body.expiresAt as string).getTime()).toBeGreaterThan(
        Date.now(),
      );
    });

    it('only attaches videos really uploaded for this lesson', async () => {
      const publicId = await newPublicId();

      // Not uploaded yet
      await http()
        .put(`${API}/lessons/${lessonId}/video`)
        .set(as('teacher'))
        .send({ publicId })
        .expect(400);

      // Uploaded for another lesson / anywhere else
      ctx.uploads.directUploads.set('someone/else/video', 1000);
      await http()
        .put(`${API}/lessons/${lessonId}/video`)
        .set(as('teacher'))
        .send({ publicId: 'someone/else/video' })
        .expect(400);

      // Not the owner
      ctx.uploads.directUploads.set(publicId, 10_000_000);
      await http()
        .put(`${API}/lessons/${lessonId}/video`)
        .set(as('teacher2'))
        .send({ publicId })
        .expect(403);
    });

    it('attaches the uploaded video, then replaces it', async () => {
      const first = await newPublicId();
      ctx.uploads.directUploads.set(first, 50_000_000);
      const res = await http()
        .put(`${API}/lessons/${lessonId}/video`)
        .set(as('teacher'))
        .send({ publicId: first, originalName: 'intro.mp4' })
        .expect(200);
      expect(res.body).toMatchObject({
        publicId: first,
        durationSeconds: 300,
        videoDelivery: 'authenticated',
      });
      // Same call again is harmless
      await http()
        .put(`${API}/lessons/${lessonId}/video`)
        .set(as('teacher'))
        .send({ publicId: first })
        .expect(200);

      // HLS is prepared in the background: the MP4 plays meanwhile
      const lesson = async () =>
        (
          await http()
            .get(`${API}/lessons/${lessonId}`)
            .set(as('teacher'))
            .expect(200)
        ).body as {
          hlsStatus: string;
          hlsUrl: string | null;
          videoUrl: string;
        };
      expect(await lesson()).toMatchObject({
        hlsStatus: 'processing',
        hlsUrl: null,
        videoUrl: expect.stringContaining(first),
      });

      // Cloudinary's notification: forged ones are refused
      const done = {
        notification_type: 'eager',
        public_id: first,
        eager: [{ transformation: 'sp_auto/m3u8' }],
      };
      await ctx.cloudinaryNotify(done, 'wrong-secret').expect(401);
      // A malformed signature is refused too (not a server error)
      await http()
        .post(`${API}/uploads/cloudinary/notifications`)
        .set('X-Cld-Timestamp', String(Math.floor(Date.now() / 1000)))
        .set('X-Cld-Signature', `zz${'0'.repeat(38)}`)
        .send(done)
        .expect(401);
      await http()
        .post(`${API}/uploads/cloudinary/notifications`)
        .send(done)
        .expect(401);
      const notified = await ctx.cloudinaryNotify(done).expect(200);
      expect(notified.body).toEqual({ received: true, updated: 1 });
      const ready = await lesson();
      expect(ready.hlsStatus).toBe('ready');
      expect(ready.hlsUrl).toContain(`s--signed--/sp_auto/${first}`);

      const second = await newPublicId();
      ctx.uploads.directUploads.set(second, 60_000_000);
      await http()
        .put(`${API}/lessons/${lessonId}/video`)
        .set(as('teacher'))
        .send({ publicId: second })
        .expect(200);
      expect(ctx.uploads.destroyed).toContain(first);
      expect((await lesson()).hlsStatus).toBe('processing');

      // No notification (APP_URL unreachable): the periodic check finds it
      const videos = ctx.app.get(VideoProcessingService);
      await ctx.db.query(
        `UPDATE lessons SET "updatedAt" = now() - interval '10 minutes' WHERE id = $1`,
        [lessonId],
      );
      expect(await videos.checkPending()).toEqual({
        checked: 1,
        ready: 0,
        failed: 0,
      });
      // Checked a moment ago: the next run looks at other videos first
      expect(await videos.checkPending()).toEqual({
        checked: 0,
        ready: 0,
        failed: 0,
      });
      ctx.uploads.derived.set(second, ['sp_auto/m3u8']);
      await ctx.db.query(
        `UPDATE lessons SET "hlsCheckedAt" = now() - interval '11 minutes' WHERE id = $1`,
        [lessonId],
      );
      expect(await videos.checkPending()).toEqual({
        checked: 1,
        ready: 1,
        failed: 0,
      });
      expect((await lesson()).hlsStatus).toBe('ready');

      const uploads = await ctx.db.query(
        `SELECT "originalName", purpose, "lessonId" FROM uploads WHERE "publicId" = $1`,
        [second],
      );
      expect(uploads).toEqual([
        {
          originalName: second.split('/').pop(),
          purpose: 'lesson_video',
          lessonId,
        },
      ]);

      // A video gone from Cloudinary is marked failed (the MP4 link stays)
      const third = await newPublicId();
      ctx.uploads.directUploads.set(third, 1_000_000);
      await http()
        .put(`${API}/lessons/${lessonId}/video`)
        .set(as('teacher'))
        .send({ publicId: third })
        .expect(200);
      ctx.uploads.derived.set(third, null);
      await ctx.db.query(
        `UPDATE lessons SET "updatedAt" = now() - interval '10 minutes' WHERE id = $1`,
        [lessonId],
      );
      expect(await videos.checkPending()).toEqual({
        checked: 1,
        ready: 0,
        failed: 1,
      });
      expect(await lesson()).toMatchObject({
        hlsStatus: 'failed',
        hlsUrl: null,
      });
    });

    it('refuses videos above the size limit and deletes them', async () => {
      const publicId = await newPublicId();
      ctx.uploads.directUploads.set(publicId, 600 * 1024 * 1024);
      const res = await http()
        .put(`${API}/lessons/${lessonId}/video`)
        .set(as('teacher'))
        .send({ publicId })
        .expect(400);
      expect(res.body.message).toContain('500 MB');
      expect(ctx.uploads.destroyed).toContain(publicId);
    });

    it('is only for video lessons, and validates the public id', async () => {
      const article: string = (
        await http()
          .post(`${API}/sections/${course.sectionId}/lessons`)
          .set(as('teacher'))
          .field('title', 'Notes')
          .field('type', 'article')
          .field('content', 'Text')
          .expect(201)
      ).body.id;
      await uploadParams('teacher', article).expect(400);
      await http()
        .put(`${API}/lessons/${lessonId}/video`)
        .set(as('teacher'))
        .send({ publicId: '../../etc?x=1' })
        .expect(400);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Audit log', () => {
    it('records who refunded what, from where, with the relevant fields', async () => {
      const logs = await auditLogs('action=order.refund_issued&limit=100');
      const withReason = logs.data.find(
        (l) =>
          (l.metadata as Record<string, unknown> | null)?.reason ===
          'Bought by mistake',
      );
      expect(withReason).toMatchObject({
        actorEmail: 'admin@test.com',
        actorRole: 'admin',
        targetType: 'order',
        actor: { email: 'admin@test.com', userName: 'admin' },
      });
      expect(withReason!.ip).toBeTruthy();
      expect(withReason!.requestId).toBeTruthy();
      expect(logs.data.map((l) => l.metadata)).toContainEqual({
        manual: true,
        reason: 'Refunded from the Paymob dashboard',
      });

      // Only successful calls are recorded (the 409s and the 400 are not):
      // mistake, dashboard, duplicate purchase, 2 duplicate payments, pending + its manual completion
      expect(logs.meta.total).toBe(7);
    });

    it('filters by action prefix and by target', async () => {
      const course = await logsFor('course.');
      expect(new Set(course.map((l) => l.action))).toEqual(
        new Set(['course.approved', 'course.rejected']),
      );
      const rejected = course.find((l) => l.action === 'course.rejected')!;
      expect(rejected.metadata).toEqual({
        reason: '<b>Add</b> exercises & a final quiz please',
      });

      const byTarget = await auditLogs(
        `targetType=course&targetId=${rejected.targetId as string}`,
      );
      expect(byTarget.data.map((l) => l.action).sort()).toEqual([
        'course.approved',
        'course.rejected',
      ]);

      async function logsFor(prefix: string) {
        return (await auditLogs(`action=${prefix}&limit=100`)).data;
      }
    });

    it('records admin-only actions only when an admin does them', async () => {
      const course = await publishedCourse('teacher2', 'Archivable');
      await http()
        .post(`${API}/courses/${course.id}/archive`)
        .set(as('teacher2'))
        .expect(200);
      await http()
        .post(`${API}/courses/${course.id}/restore`)
        .set(as('admin'))
        .expect(200);

      const logs = await auditLogs(`targetId=${course.id}&limit=100`);
      expect(logs.data.map((l) => l.action).sort()).toEqual([
        'course.approved',
        'course.restored',
      ]);
    });

    it('records role changes and category changes', async () => {
      const student2 = ctx.sessions.student2.id;
      await http()
        .patch(`${API}/users/${student2}/role`)
        .set(as('admin'))
        .send({ role: Role.INSTRUCTOR })
        .expect(200);
      const roles = await auditLogs('action=user.role_changed');
      expect(roles.data[0]).toMatchObject({
        targetType: 'user',
        targetId: student2,
        metadata: { role: 'instructor' },
      });

      const categories = await auditLogs('action=category.created');
      expect(categories.data[0]).toMatchObject({
        targetId: categoryId,
        metadata: { name: 'Dev' },
      });
    });

    it('is for admins only and validates filters', async () => {
      await http()
        .get(`${API}/admin/audit-logs`)
        .set(as('teacher'))
        .expect(403);
      await http()
        .get(`${API}/admin/audit-logs?action=DROP TABLE`)
        .set(as('admin'))
        .expect(400);
      await http()
        .get(`${API}/admin/audit-logs?from=not-a-date`)
        .set(as('admin'))
        .expect(400);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Maintenance', () => {
    it('expires unpaid orders after a day; a late payment still completes them', async () => {
      const course = await publishedCourse('teacher', 'Maintenance course', 99);
      const fresh = await http()
        .post(`${API}/orders/checkout`)
        .set(as('student'))
        .send({ courseIds: [course.id] })
        .expect(201);
      const staleId = fresh.body.order.id as string;
      await ctx.db.query(
        `UPDATE orders SET "createdAt" = now() - interval '25 hours' WHERE id = $1`,
        [staleId],
      );

      const expired = await ctx.app.get(OrdersService).expireStalePending();
      expect(expired).toBe(1);
      expect(await order(staleId)).toMatchObject({
        status: 'cancelled',
        failureReason: 'Expired: not paid in time',
      });

      await http().get(`${API}/payments/fake/${staleId}/complete`).expect(200);
      expect((await order(staleId)).status).toBe('paid');
    });
  });

  // ---------------------------------------------------------------------------
  describe('Health', () => {
    it('checks the database (and Redis only when configured)', async () => {
      const res = await http().get(`${API}/health`).expect(200);
      expect(res.body.info.database.status).toBe('up');
      if (process.env.REDIS_URL) {
        expect(res.body.info.redis.status).toBe('up');
      } else {
        expect(res.body.info.redis).toBeUndefined();
      }
    });
  });
});
