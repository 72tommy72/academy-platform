/**
 * Phase 6 end to end: the instructor earnings ledger, payouts, reports &
 * moderation, and account suspension.
 */
import { Role } from '../src/common/enums/role.enum';
import { EarningsService } from '../src/modules/payouts/earnings.service';
import { API, createTestApp, PASSWORD, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';
const IBAN = 'EG380019000500000000263180002';

interface Balance {
  currency: string;
  pending: number;
  available: number;
  inPayout: number;
  paidOut: number;
  grossSales: number;
  refunded: number;
  platformFees: number;
  netEarnings: number;
  nextAvailableAt: string | null;
}

describe('Marketplace (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;

  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const idOf = (who: string) => ctx.sessions[who].id;

  const notificationTitles = async (who: string) =>
    (
      (
        await http()
          .get(`${API}/notifications/me?limit=100`)
          .set(as(who))
          .expect(200)
      ).body.data as { title: string }[]
    ).map((n) => n.title);

  async function publishedCourse(teacher: string, title: string, price = 0) {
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
      lessonId: lesson.body.id as string,
    };
  }

  async function buy(who: string, courseIds: string[], couponCode?: string) {
    const checkout = await http()
      .post(`${API}/orders/checkout`)
      .set(as(who))
      .send({ courseIds, couponCode })
      .expect(201);
    if (checkout.body.order.status === 'pending') {
      await http()
        .get(`${API}/payments/fake/${checkout.body.order.id}/complete`)
        .expect(200);
    }
    return checkout.body.order.id as string;
  }

  const refund = (orderId: string) =>
    http()
      .post(`${API}/orders/${orderId}/refund`)
      .set(as('admin'))
      .send({})
      .expect(200);

  const balance = async (who: string): Promise<Balance | undefined> =>
    (
      (await http().get(`${API}/earnings/me`).set(as(who)).expect(200)).body
        .balances as Balance[]
    ).find((b) => b.currency === 'EGP');

  /** Skip the refund window for everything earned so far. */
  const endHoldPeriod = (who: string) =>
    ctx.db.query(
      `UPDATE earnings SET "availableAt" = now() - interval '1 minute' WHERE "instructorId" = $1`,
      [idOf(who)],
    );

  const saveAccount = (who: string, body: Record<string, unknown>) =>
    http().put(`${API}/payouts/account`).set(as(who)).send(body);

  /** Pretend the payout details were changed long ago (cooldown over). */
  const endCooldown = (who: string) =>
    ctx.db.query(
      `UPDATE payout_accounts SET "destinationUpdatedAt" = now() - interval '2 days' WHERE "userId" = $1`,
      [idOf(who)],
    );

  const startPayout = (id: unknown, admin = 'admin') =>
    http()
      .post(`${API}/admin/payouts/${String(id)}/start`)
      .set(as(admin));

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('teacher2', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('student2');
    await ctx.signUp('student3');
    await ctx.createAdmin('admin');
    await ctx.createAdmin('admin2');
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
  describe('Earnings ledger', () => {
    let course: { id: string; lessonId: string };

    beforeAll(async () => {
      course = await publishedCourse('teacher', 'Earning course', 500);
    });

    it("records the instructor's share of a sale, on hold for the refund window", async () => {
      await buy('student', [course.id]);

      const b = await balance('teacher');
      expect(b).toMatchObject({
        pending: 400,
        available: 0,
        grossSales: 500,
        platformFees: 100,
        netEarnings: 400,
      });
      const hold = new Date(b!.nextAvailableAt!).getTime() - Date.now();
      expect(hold / 86_400_000).toBeCloseTo(14, 0);

      const entries = await http()
        .get(`${API}/earnings/me/entries`)
        .set(as('teacher'))
        .expect(200);
      expect(entries.body.data).toEqual([
        expect.objectContaining({
          type: 'sale',
          courseTitle: 'Earning course',
          gross: 500,
          platformFee: 100,
          net: 400,
          feePercent: 20,
          state: 'pending',
        }),
      ]);
    });

    it('splits a cart between instructors, after coupons', async () => {
      const other = await publishedCourse('teacher2', 'Other course', 300);
      const coupon = await http()
        .post(`${API}/coupons`)
        .set(as('teacher2'))
        .send({
          code: 'HALF',
          type: 'percentage',
          value: 50,
          courseId: other.id,
        })
        .expect(201);
      expect(coupon.body.code).toBe('HALF');

      await buy('student2', [course.id, other.id], 'HALF');
      expect(await balance('teacher2')).toMatchObject({
        grossSales: 150,
        platformFees: 30,
        pending: 120,
      });
      expect((await balance('teacher'))?.pending).toBe(800);
    });

    it('a refund during the hold cancels the sale', async () => {
      const orderId = await buy('student3', [course.id]);
      expect((await balance('teacher'))?.pending).toBe(1200);

      await refund(orderId);
      expect(await balance('teacher')).toMatchObject({
        pending: 800,
        refunded: 500,
        netEarnings: 800,
      });
      const entries = (
        await http()
          .get(`${API}/earnings/me/entries`)
          .set(as('teacher'))
          .expect(200)
      ).body.data as { type: string; net: number; orderId: string }[];
      expect(
        entries
          .filter((e) => e.orderId === orderId)
          .map((e) => [e.type, e.net]),
      ).toEqual(
        expect.arrayContaining([
          ['sale', 400],
          ['refund', -400],
        ]),
      );
    });

    it('free courses earn nothing', async () => {
      const free = await publishedCourse('teacher2', 'Free course');
      await http()
        .post(`${API}/enrollments`)
        .set(as('student'))
        .send({ courseId: free.id })
        .expect(201);
      expect((await balance('teacher2'))?.grossSales).toBe(150);
    });

    it('reconciles the ledger from the orders if an event was missed', async () => {
      await ctx.db.query(`DELETE FROM earnings WHERE "instructorId" = $1`, [
        idOf('teacher2'),
      ]);
      expect(await balance('teacher2')).toBeUndefined();
      expect(await ctx.app.get(EarningsService).sync()).toBe(1);
      expect((await balance('teacher2'))?.pending).toBe(120);
      expect(await ctx.app.get(EarningsService).sync()).toBe(0);
    });

    it('is open to anyone who can earn (affiliates too): empty without earnings', async () => {
      const res = await http()
        .get(`${API}/earnings/me`)
        .set(as('student'))
        .expect(200);
      expect(res.body).toMatchObject({ balances: [], openPayouts: [] });
      await http()
        .post(`${API}/payouts`)
        .set(as('student'))
        .send({})
        .expect(400);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Payouts', () => {
    let payoutId: string;

    it('needs payout details first', async () => {
      const res = await http()
        .post(`${API}/payouts`)
        .set(as('teacher'))
        .send({})
        .expect(400);
      expect(res.body.message).toContain('payout details');
      await http().get(`${API}/payouts/account`).set(as('teacher')).expect(404);
    });

    it('validates payout details for each method', async () => {
      await saveAccount('teacher', {
        method: 'mobile_wallet',
        accountName: 'Teacher One',
        accountNumber: '0123',
      }).expect(400);
      await saveAccount('teacher', {
        method: 'bank_transfer',
        accountName: 'Teacher One',
        accountNumber: IBAN,
      }).expect(400); // bankName missing
      await saveAccount('teacher', {
        method: 'instapay',
        accountName: 'Teacher One',
        accountNumber: 'not an address',
      }).expect(400);
      const typo = await saveAccount('teacher', {
        method: 'bank_transfer',
        accountName: 'Teacher One',
        accountNumber: 'EG380019000500000000263180003', // wrong check digits
        bankName: 'CIB',
      }).expect(400);
      expect(typo.body.message).toContain('not a valid IBAN');
      await saveAccount('teacher', {
        method: 'bank_transfer',
        accountName: 'Teacher One',
        accountNumber: 'ZZ00ABCDEFGHIJKL',
        bankName: 'CIB',
      }).expect(400);

      const res = await saveAccount('teacher', {
        method: 'bank_transfer',
        accountName: 'Teacher One',
        accountNumber: 'eg38 0019 0005 0000 0000 2631 80002',
        bankName: 'CIB',
      }).expect(200);
      expect(res.body).toMatchObject({
        method: 'bank_transfer',
        accountNumber: IBAN,
        bankName: 'CIB',
      });

      await saveAccount('teacher2', {
        method: 'mobile_wallet',
        accountName: 'Teacher Two',
        accountNumber: '01012345678',
      }).expect(200);
    });

    it('warns the owner by email and audits the change without the account number', async () => {
      const mail = (await ctx.mailsTo('teacher@test.com')).at(-1)!;
      expect(mail.subject).toBe('Your payout details were changed');
      expect(mail.html).toContain('•••• 0002');
      expect(mail.html).not.toContain(IBAN);

      const logs = await http()
        .get(`${API}/admin/audit-logs?action=payout_account.updated`)
        .set(as('admin'))
        .expect(200);
      const entry = logs.body.data.find(
        (l: { targetId: string }) => l.targetId === idOf('teacher'),
      );
      expect(entry.metadata).toEqual({
        method: 'bank_transfer',
        bankName: 'CIB',
      });
    });

    it('blocks payouts for a day after the destination changed', async () => {
      const summary = await http()
        .get(`${API}/earnings/me`)
        .set(as('teacher'))
        .expect(200);
      expect(
        new Date(summary.body.payoutsBlockedUntil as string).getTime(),
      ).toBeGreaterThan(Date.now() + 23 * 3600_000);

      const res = await http()
        .post(`${API}/payouts`)
        .set(as('teacher'))
        .send({})
        .expect(409);
      expect(res.body.message).toContain('changed recently');

      // Re-saving the same destination (e.g. fixing the name) doesn't restart it
      await endCooldown('teacher');
      await saveAccount('teacher', {
        method: 'bank_transfer',
        accountName: 'Teacher One Fixed',
        accountNumber: IBAN,
        bankName: 'CIB',
      }).expect(200);
      expect(
        (await http().get(`${API}/earnings/me`).set(as('teacher')).expect(200))
          .body.payoutsBlockedUntil,
      ).toBeNull();
      await endCooldown('teacher2');
    });

    it('refuses a payout below the minimum or while earnings are on hold', async () => {
      const res = await http()
        .post(`${API}/payouts`)
        .set(as('teacher'))
        .send({})
        .expect(400);
      expect(res.body.message).toContain('below the minimum payout of 100 EGP');
    });

    it('requests the whole available balance, once', async () => {
      await endHoldPeriod('teacher');
      expect((await balance('teacher'))?.available).toBe(800);

      const [a, b] = await Promise.all([
        http().post(`${API}/payouts`).set(as('teacher')).send({}),
        http().post(`${API}/payouts`).set(as('teacher')).send({}),
      ]);
      const created = [a, b].filter((r) => r.status === 201);
      expect(created).toHaveLength(1);
      expect([a.status, b.status].sort()).toEqual([201, 409]);

      payoutId = created[0].body.id;
      expect(created[0].body).toMatchObject({
        status: 'requested',
        amount: 800,
        currency: 'EGP',
        destination: { method: 'bank_transfer', accountNumber: IBAN },
      });
      expect(await balance('teacher')).toMatchObject({
        available: 0,
        inPayout: 800,
      });
      expect(await notificationTitles('admin')).toContain('Payout requested');
    });

    it('shows admins the queue, the destination and the earnings covered', async () => {
      await http().get(`${API}/admin/payouts`).set(as('teacher')).expect(403);
      const list = await http()
        .get(`${API}/admin/payouts?status=requested`)
        .set(as('admin'))
        .expect(200);
      expect(list.body.data).toEqual([
        expect.objectContaining({
          id: payoutId,
          instructor: expect.objectContaining({ email: 'teacher@test.com' }),
          sources: ['sales'],
          blockedReason: null,
        }),
      ]);

      const one = await http()
        .get(`${API}/admin/payouts/${payoutId}`)
        .set(as('admin'))
        .expect(200);
      const nets = (one.body.entries as { net: number }[]).map((e) => e.net);
      expect(nets.reduce((s, n) => s + n, 0)).toBe(800);

      const dashboard = await http()
        .get(`${API}/dashboard/admin`)
        .set(as('admin'))
        .expect(200);
      expect(dashboard.body.payoutsToProcess).toEqual([
        { currency: 'EGP', count: 1, amount: 800 },
      ]);
    });

    it('an admin starts the payout: the amount is frozen and the instructor can no longer cancel', async () => {
      // Paying before starting is refused: the amount isn't final yet
      const early = await http()
        .post(`${API}/admin/payouts/${payoutId}/pay`)
        .set(as('admin'))
        .send({ reference: 'too-soon' })
        .expect(409);
      expect(early.body.message).toContain('Start the payout first');

      const started = await startPayout(payoutId).expect(200);
      expect(started.body).toMatchObject({
        status: 'processing',
        amount: 800,
        processedById: idOf('admin'),
      });
      await startPayout(payoutId).expect(409);

      const cancel = await http()
        .post(`${API}/payouts/${payoutId}/cancel`)
        .set(as('teacher'))
        .expect(409);
      expect(cancel.body.message).toContain('being processed');
      expect((await balance('teacher'))?.inPayout).toBe(800);
    });

    it('admin records the transfer; the instructor is told', async () => {
      const res = await http()
        .post(`${API}/admin/payouts/${payoutId}/pay`)
        .set(as('admin'))
        .send({ reference: 'CIB-TRX-00991' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'paid',
        reference: 'CIB-TRX-00991',
        processedById: idOf('admin'),
      });
      await http()
        .post(`${API}/admin/payouts/${payoutId}/pay`)
        .set(as('admin'))
        .send({ reference: 'again' })
        .expect(409);

      expect(await balance('teacher')).toMatchObject({
        inPayout: 0,
        paidOut: 800,
      });
      expect(await notificationTitles('teacher')).toContain('Payout sent 💸');
      expect((await ctx.mailsTo('teacher@test.com')).at(-1)!.subject).toBe(
        'Payout sent: 800.00 EGP',
      );

      const instructorDashboard = await http()
        .get(`${API}/dashboard/instructor`)
        .set(as('teacher'))
        .expect(200);
      expect(instructorDashboard.body.earnings[0]).toMatchObject({
        paidOut: 800,
      });
    });

    it('deducts a refund made after the payout from the next one', async () => {
      const orderId = (
        await ctx.db.query<{ id: string }[]>(
          `SELECT o.id FROM orders o JOIN order_items oi ON oi."orderId" = o.id
            WHERE o."userId" = $1 AND o.status = 'paid' AND oi."teacherId" = $2 LIMIT 1`,
          [idOf('student'), idOf('teacher')],
        )
      )[0].id;
      await refund(orderId);
      expect((await balance('teacher'))?.available).toBe(-400);

      const res = await http()
        .post(`${API}/payouts`)
        .set(as('teacher'))
        .send({})
        .expect(400);
      expect(res.body.message).toContain('(-400 EGP)');
    });

    it('a refund between the request and the transfer is deducted when the admin starts', async () => {
      const course = await publishedCourse(
        'teacher',
        'Late refund course',
        1000,
      );
      const kept = await buy('student2', [course.id]);
      const refunded = await buy('student3', [course.id]);
      await endHoldPeriod('teacher');
      // -400 (earlier refund) + 800 + 800
      expect((await balance('teacher'))?.available).toBe(1200);

      const requested = await http()
        .post(`${API}/payouts`)
        .set(as('teacher'))
        .send({})
        .expect(201);
      expect(requested.body.amount).toBe(1200);

      await refund(refunded);
      const started = await startPayout(requested.body.id).expect(200);
      expect(started.body.amount).toBe(400); // 1200 - 800 refunded
      // the new -800 plus the -400 the earlier refund left in the balance
      expect(
        (started.body.entries as { type: string; net: number }[])
          .filter((e) => e.type === 'refund')
          .map((e) => e.net)
          .sort((a, b) => a - b),
      ).toEqual([-800, -400]);
      expect(await balance('teacher')).toMatchObject({
        available: 0,
        inPayout: 400,
      });

      await http()
        .post(`${API}/admin/payouts/${requested.body.id}/pay`)
        .set(as('admin'))
        .send({ reference: 'CIB-TRX-00992' })
        .expect(200);
      expect((await balance('teacher'))?.paidOut).toBe(1200);

      // Everything refunded before the admin got to it: nothing to send
      const another = await buy('student', [course.id]);
      await endHoldPeriod('teacher');
      const second = await http()
        .post(`${API}/payouts`)
        .set(as('teacher'))
        .send({})
        .expect(201);
      expect(second.body.amount).toBe(800);
      await refund(another);
      const rejected = await startPayout(second.body.id).expect(200);
      expect(rejected.body).toMatchObject({
        status: 'rejected',
        amount: 0,
        note: expect.stringContaining('refunded before it was processed'),
      });
      expect((await balance('teacher'))?.available).toBe(0);
      void kept;
    });

    it('holds sales whose refund is still pending at the provider', async () => {
      const course = await publishedCourse(
        'teacher',
        'Pending refund course',
        500,
      );
      const orderId = await buy('student2', [course.id]);
      await endHoldPeriod('teacher');
      expect((await balance('teacher'))?.available).toBe(400);

      await ctx.db.query(
        `UPDATE orders SET "providerRefundId" = 'rf-pending' WHERE id = $1`,
        [orderId],
      );
      expect(await balance('teacher')).toMatchObject({
        available: 0,
        pending: 400,
      });
      const entries = await http()
        .get(`${API}/earnings/me/entries?limit=1`)
        .set(as('teacher'))
        .expect(200);
      expect(entries.body.data[0].state).toBe('on_hold');
      const blocked = await http()
        .post(`${API}/payouts`)
        .set(as('teacher'))
        .send({})
        .expect(400);
      expect(blocked.body.message).toContain('below the minimum');

      await ctx.db.query(
        `UPDATE orders SET "providerRefundId" = NULL WHERE id = $1`,
        [orderId],
      );
      expect((await balance('teacher'))?.available).toBe(400);
    });

    it('nobody processes their own payout, and suspended instructors wait', async () => {
      // admin2 is also an instructor with a balance
      await http()
        .patch(`${API}/users/${idOf('admin2')}/role`)
        .set(as('admin'))
        .send({ role: 'instructor' })
        .expect(200);
      await ctx.login('admin2');
      const course = await publishedCourse('admin2', 'Admin course', 500);
      await buy('student', [course.id]);
      await endHoldPeriod('admin2');
      await saveAccount('admin2', {
        method: 'mobile_wallet',
        accountName: 'Admin Two',
        accountNumber: '01099999999',
      }).expect(200);
      await endCooldown('admin2');
      const payout = await http()
        .post(`${API}/payouts`)
        .set(as('admin2'))
        .send({})
        .expect(201);
      await http()
        .patch(`${API}/users/${idOf('admin2')}/role`)
        .set(as('admin'))
        .send({ role: 'admin' })
        .expect(200);
      await ctx.login('admin2');

      const self = await startPayout(payout.body.id, 'admin2').expect(400);
      expect(self.body.message).toContain('your own payout');

      await http()
        .post(`${API}/users/${idOf('teacher2')}/suspend`)
        .set(as('admin'))
        .send({ reason: 'Under investigation' })
        .expect(200);
      const t2Payout = (
        await ctx.db.query<{ id: string }[]>(
          `INSERT INTO payouts ("instructorId", currency, amount, destination)
           VALUES ($1, 'EGP', 50, '{"method":"mobile_wallet","accountName":"x","accountNumber":"01012345678","bankName":null}')
           RETURNING id`,
          [idOf('teacher2')],
        )
      )[0].id;
      const suspended = await startPayout(t2Payout).expect(409);
      expect(suspended.body.message).toContain('suspended');
      const queue = await http()
        .get(`${API}/admin/payouts?instructorId=${idOf('teacher2')}`)
        .set(as('admin'))
        .expect(200);
      expect(queue.body.data[0].instructor.suspendedAt).toBeTruthy();
      await http()
        .post(`${API}/users/${idOf('teacher2')}/unsuspend`)
        .set(as('admin'))
        .expect(200);
      await ctx.login('teacher2'); // the suspension ended their sessions
      await ctx.db.query(`DELETE FROM payouts WHERE id = $1`, [t2Payout]);
      await startPayout(payout.body.id).expect(200);
      await http()
        .post(`${API}/admin/payouts/${payout.body.id}/reject`)
        .set(as('admin'))
        .send({ reason: 'Handled outside the platform' })
        .expect(200);
    });

    it('rejecting or cancelling a payout releases its earnings', async () => {
      await endHoldPeriod('teacher2');
      const requested = await http()
        .post(`${API}/payouts`)
        .set(as('teacher2'))
        .send({ currency: 'egp' })
        .expect(201);
      expect(requested.body.amount).toBe(120);

      await http()
        .post(`${API}/admin/payouts/${requested.body.id}/reject`)
        .set(as('admin'))
        .send({ reason: 'The wallet number is not registered' })
        .expect(200);
      expect((await balance('teacher2'))?.available).toBe(120);
      expect((await ctx.mailsTo('teacher2@test.com')).at(-1)!.html).toContain(
        'The wallet number is not registered',
      );

      const again = await http()
        .post(`${API}/payouts`)
        .set(as('teacher2'))
        .send({})
        .expect(201);
      await http()
        .post(`${API}/payouts/${again.body.id}/cancel`)
        .set(as('teacher'))
        .expect(404); // not theirs
      await http()
        .post(`${API}/payouts/${again.body.id}/cancel`)
        .set(as('teacher2'))
        .expect(200);
      await http()
        .post(`${API}/payouts/${again.body.id}/cancel`)
        .set(as('teacher2'))
        .expect(409);
      expect((await balance('teacher2'))?.available).toBe(120);

      const mine = await http()
        .get(`${API}/payouts/me`)
        .set(as('teacher2'))
        .expect(200);
      expect(
        mine.body.data.map((p: { status: string }) => p.status).sort(),
      ).toEqual(['cancelled', 'rejected']);
    });

    it('audits admin decisions', async () => {
      const logs = await http()
        .get(`${API}/admin/audit-logs?action=payout.`)
        .set(as('admin'))
        .expect(200);
      expect(
        new Set((logs.body.data as { action: string }[]).map((l) => l.action)),
      ).toEqual(new Set(['payout.started', 'payout.paid', 'payout.rejected']));
    });
  });

  // ---------------------------------------------------------------------------
  describe('Reports & moderation', () => {
    let course: { id: string; lessonId: string };
    let reviewId: string;
    let questionId: string;
    let answerId: string;

    beforeAll(async () => {
      course = await publishedCourse('teacher2', 'Moderated course');
      for (const who of ['student', 'student2', 'student3']) {
        await http()
          .post(`${API}/enrollments`)
          .set(as(who))
          .send({ courseId: course.id })
          .expect(201);
      }
      reviewId = (
        await http()
          .post(`${API}/reviews`)
          .set(as('student'))
          .send({
            courseId: course.id,
            rating: 1,
            comment: 'Buy cheap pills at spam.example',
          })
          .expect(201)
      ).body.id;
      questionId = (
        await http()
          .post(`${API}/courses/${course.id}/questions`)
          .set(as('student2'))
          .send({
            title: 'Is this normal?',
            body: 'Something looks odd in lesson 1',
          })
          .expect(201)
      ).body.id;
      answerId = (
        await http()
          .post(`${API}/questions/${questionId}/answers`)
          .set(as('student3'))
          .send({ body: 'Visit my site for answers: spam.example' })
          .expect(201)
      ).body.id;
    });

    const report = (who: string, body: Record<string, unknown>) =>
      http().post(`${API}/reports`).set(as(who)).send(body);

    it('lets users report content — not their own, and once', async () => {
      await report('student2', {
        targetType: 'review',
        targetId: reviewId,
        reason: 'spam',
        details: 'Advertising',
      }).expect(201);
      await report('student2', {
        targetType: 'review',
        targetId: reviewId,
        reason: 'spam',
      }).expect(409);
      await report('student', {
        targetType: 'review',
        targetId: reviewId,
        reason: 'spam',
      }).expect(400);
      await report('student2', {
        targetType: 'answer',
        targetId: '00000000-0000-4000-8000-000000000000',
        reason: 'spam',
      }).expect(404);
      await report('student2', {
        targetType: 'course',
        targetId: course.id,
        reason: 'nonsense',
      }).expect(400);

      const mine = await http()
        .get(`${API}/reports/me`)
        .set(as('student2'))
        .expect(200);
      expect(mine.body.data).toHaveLength(1);
      expect(mine.body.data[0]).not.toHaveProperty('resolution');
    });

    it("can't report drafts nobody else can see", async () => {
      const draft = await http()
        .post(`${API}/courses`)
        .set(as('teacher'))
        .send({ title: 'Secret draft', description: DESCRIPTION, categoryId })
        .expect(201);
      await report('student', {
        targetType: 'course',
        targetId: draft.body.id,
        reason: 'copyright',
      }).expect(404);
    });

    it('alerts admins once per reported item and previews it in the queue', async () => {
      await report('student3', {
        targetType: 'review',
        targetId: reviewId,
        reason: 'inappropriate',
      }).expect(201);
      const alerts = (await notificationTitles('admin')).filter(
        (t) => t === 'New report',
      );
      expect(alerts).toHaveLength(1);

      const queue = await http()
        .get(`${API}/admin/reports?status=open&targetType=review`)
        .set(as('admin'))
        .expect(200);
      expect(queue.body.data).toHaveLength(2);
      expect(queue.body.data[0]).toMatchObject({
        reporter: { userName: 'student2' },
        target: {
          exists: true,
          ownerId: idOf('student'),
          summary: '1★ Buy cheap pills at spam.example',
        },
      });
      await http().get(`${API}/admin/reports`).set(as('student')).expect(403);
    });

    it('removing a review closes every report on it and thanks the reporters', async () => {
      const [first] = (
        await http()
          .get(`${API}/admin/reports?targetId=${reviewId}`)
          .set(as('admin'))
          .expect(200)
      ).body.data as { id: string }[];

      const res = await http()
        .post(`${API}/admin/reports/${first.id}/resolve`)
        .set(as('admin'))
        .send({ action: 'remove_content', note: 'Spam' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'resolved',
        action: 'remove_content',
        closedReports: 2,
      });
      await http().get(`${API}/reviews/${reviewId}`).expect(404);
      const courseNow = await http()
        .get(`${API}/courses/${course.id}`)
        .expect(200);
      expect(courseNow.body.ratingCount).toBe(0);

      expect(await notificationTitles('student3')).toContain(
        'Thanks for your report',
      );
      await http()
        .post(`${API}/admin/reports/${first.id}/resolve`)
        .set(as('admin'))
        .send({ action: 'dismiss' })
        .expect(409);
    });

    it('dismissing leaves the content in place', async () => {
      const created = await report('student', {
        targetType: 'question',
        targetId: questionId,
        reason: 'other',
      }).expect(201);
      await http()
        .post(`${API}/admin/reports/${created.body.id}/resolve`)
        .set(as('admin'))
        .send({ action: 'dismiss' })
        .expect(200);
      await http()
        .get(`${API}/questions/${questionId}`)
        .set(as('student2'))
        .expect(200);
      const mine = await http()
        .get(`${API}/reports/me?status=dismissed`)
        .set(as('student'))
        .expect(200);
      expect(mine.body.data).toHaveLength(1);

      // No re-reporting the same thing right after it was reviewed
      const again = await report('student', {
        targetType: 'question',
        targetId: questionId,
        reason: 'other',
      }).expect(409);
      expect(again.body.message).toContain('found no violation');
    });

    it('keeps the author on the report, so deleting the content is no escape', async () => {
      const spam = (
        await http()
          .post(`${API}/questions/${questionId}/answers`)
          .set(as('student3'))
          .send({ body: 'More spam here: spam.example/2' })
          .expect(201)
      ).body.id;
      const created = await report('student', {
        targetType: 'answer',
        targetId: spam,
        reason: 'spam',
      }).expect(201);
      await http()
        .delete(`${API}/answers/${spam}`)
        .set(as('student3'))
        .expect(200);

      const queue = await http()
        .get(`${API}/admin/reports?targetId=${spam}`)
        .set(as('admin'))
        .expect(200);
      expect(queue.body.data[0].target).toEqual({
        exists: false,
        ownerId: idOf('student3'),
        summary: 'More spam here: spam.example/2',
      });

      await http()
        .post(`${API}/admin/reports/${created.body.id}/resolve`)
        .set(as('admin'))
        .send({ action: 'suspend_user', note: 'Repeated spam' })
        .expect(200);
      expect(
        (
          await http()
            .get(`${API}/users/${idOf('student3')}`)
            .set(as('admin'))
        ).body.suspendedAt,
      ).toBeTruthy();
      await http()
        .post(`${API}/users/${idOf('student3')}/unsuspend`)
        .set(as('admin'))
        .expect(200);
      await ctx.login('student3');
    });

    it('suspending the author ends their sessions and blocks logging in', async () => {
      const created = await report('student', {
        targetType: 'answer',
        targetId: answerId,
        reason: 'spam',
      }).expect(201);
      await http()
        .post(`${API}/admin/reports/${created.body.id}/resolve`)
        .set(as('admin'))
        .send({ action: 'suspend_user', note: 'Posting spam links' })
        .expect(200);

      await http().get(`${API}/users/me`).set(as('student3')).expect(401);
      await http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: ctx.sessions.student3.refreshToken })
        .expect(401);
      const login = await http()
        .post(`${API}/auth/login`)
        .send({ email: 'student3@test.com', password: PASSWORD })
        .expect(403);
      expect(login.body.message).toBe('This account is suspended');

      const mail = (await ctx.mailsTo('student3@test.com')).at(-1)!;
      expect(mail.subject).toBe('Your account was suspended');
      expect(mail.html).toContain('Posting spam links');

      const suspended = await http()
        .get(`${API}/users?suspended=true`)
        .set(as('admin'))
        .expect(200);
      expect(suspended.body.data).toEqual([
        expect.objectContaining({
          id: idOf('student3'),
          suspensionReason: 'Posting spam links',
        }),
      ]);
    });

    it('lifting the suspension lets the user back in', async () => {
      await http()
        .post(`${API}/users/${idOf('student3')}/unsuspend`)
        .set(as('admin'))
        .expect(200);
      await http()
        .post(`${API}/users/${idOf('student3')}/unsuspend`)
        .set(as('admin'))
        .expect(409);
      await ctx.login('student3');
      await http().get(`${API}/users/me`).set(as('student3')).expect(200);
    });

    it('takes a reported course down; enrolled students keep access, the owner cannot bring it back', async () => {
      const created = await report('student', {
        targetType: 'course',
        targetId: course.id,
        reason: 'misleading',
      }).expect(201);
      await http()
        .post(`${API}/admin/reports/${created.body.id}/resolve`)
        .set(as('admin'))
        .send({ action: 'remove_content' })
        .expect(200);

      const catalog = await http()
        .get(`${API}/courses?search=moderated`)
        .expect(200);
      expect(catalog.body.data).toEqual([]);
      await http()
        .get(`${API}/lessons/${course.lessonId}`)
        .set(as('student2'))
        .expect(200);
      const mine = await http()
        .get(`${API}/courses/${course.id}`)
        .set(as('teacher2'))
        .expect(200);
      expect(mine.body).toMatchObject({
        status: 'archived',
        takedownReason: 'Reported for misleading',
      });
      expect(mine.body.takenDownAt).toBeTruthy();

      // The owner can't restore or resubmit it...
      await http()
        .post(`${API}/courses/${course.id}/restore`)
        .set(as('teacher2'))
        .expect(403);
      await http()
        .post(`${API}/courses/${course.id}/submit`)
        .set(as('teacher2'))
        .expect(403);
      // ...nor can anyone report it while it's down (not public any more)
      await report('student3', {
        targetType: 'course',
        targetId: course.id,
        reason: 'spam',
      }).expect(404);

      // An admin can
      const restored = await http()
        .post(`${API}/courses/${course.id}/restore`)
        .set(as('admin'))
        .expect(200);
      expect(restored.body).toMatchObject({
        status: 'published',
        takenDownAt: null,
        takedownReason: null,
      });
    });

    it('protects admins and users from misuse', async () => {
      await http()
        .post(`${API}/users/${idOf('admin')}/suspend`)
        .set(as('admin'))
        .send({ reason: 'Testing myself' })
        .expect(400);
      await http()
        .post(`${API}/users/${idOf('admin2')}/suspend`)
        .set(as('admin'))
        .send({ reason: 'Another admin' })
        .expect(400);
      await http()
        .post(`${API}/users/${idOf('student2')}/suspend`)
        .set(as('teacher'))
        .send({ reason: 'Not an admin' })
        .expect(403);

      const userReport = await report('student2', {
        targetType: 'user',
        targetId: idOf('student'),
        reason: 'harassment',
      }).expect(201);
      await http()
        .post(`${API}/admin/reports/${userReport.body.id}/resolve`)
        .set(as('admin'))
        .send({ action: 'remove_content' })
        .expect(400);

      const dashboard = await http()
        .get(`${API}/dashboard/admin`)
        .set(as('admin'))
        .expect(200);
      expect(dashboard.body.openReports).toEqual({ reports: 1, items: 1 });
    });
  });
});
