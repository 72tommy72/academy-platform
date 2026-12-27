/**
 * Affiliate program: referral codes and clicks, commissions on referred
 * sales (before the instructor / platform split), fraud rules, refunds and
 * payouts for affiliates who aren't instructors.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Affiliate program (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  let courseA: string; // teacher, 1000 EGP
  let courseB: string; // teacher, 500 EGP
  let courseC: string; // teacher2, 300 EGP
  let firstOrder: string;
  let payoutOrder: string;
  let payoutId: string;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const idOf = (who: string) => ctx.sessions[who].id;
  const titles = async (who: string) => {
    await ctx.settle();
    return (
      await http().get(`${API}/notifications/me?limit=100`).set(as(who))
    ).body.data.map((n: { title: string }) => n.title) as string[];
  };

  async function publishedCourse(
    teacher: string,
    title: string,
    price: number,
  ) {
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
    await http()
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
    return course.body.id as string;
  }

  async function buy(who: string, courseIds: string[], affiliateCode?: string) {
    const checkout = await http()
      .post(`${API}/orders/checkout`)
      .set(as(who))
      .send({ courseIds, affiliateCode })
      .expect(201);
    expect(JSON.stringify(checkout.body)).not.toMatch(/affiliate/i);
    await http()
      .get(`${API}/payments/fake/${checkout.body.order.id}/complete`)
      .expect(200);
    return checkout.body.order.id as string;
  }

  const items = (orderId: string) =>
    ctx.db.query<
      {
        courseId: string;
        affiliateId: string | null;
        affiliateCommission: string;
      }[]
    >(
      `SELECT "courseId", "affiliateId", "affiliateCommission" FROM order_items WHERE "orderId" = $1 ORDER BY "finalPrice" DESC`,
      [orderId],
    );
  const ledger = (orderId: string) =>
    ctx.db.query<
      {
        type: string;
        instructorId: string;
        gross: string;
        platformFee: string;
        net: string;
      }[]
    >(
      `SELECT type, "instructorId", gross, "platformFee", net FROM earnings WHERE "orderId" = $1 ORDER BY type::text, gross DESC`,
      [orderId],
    );

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('teacher2', Role.INSTRUCTOR);
    await ctx.signUp('promoter');
    await ctx.signUp('copycat');
    for (const who of ['buyer', 'buyer2', 'buyer3', 'buyer4', 'buyer5']) {
      await ctx.signUp(who);
    }
    await ctx.createAdmin('admin');
    const category = await http()
      .post(`${API}/categories`)
      .set(as('admin'))
      .send({ name: 'Affiliates' })
      .expect(201);
    categoryId = category.body.id;
    courseA = await publishedCourse('teacher', 'Course A', 1000);
    courseB = await publishedCourse('teacher', 'Course B', 500);
    courseC = await publishedCourse('teacher2', 'Course C', 300);
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  describe('joining & links', () => {
    it('lets any user join with a code of their choice', async () => {
      const before = await http()
        .get(`${API}/affiliates/me`)
        .set(as('promoter'))
        .expect(404);
      expect(before.body.message).toBe(
        'You are not an affiliate yet: join the program first',
      );
      const res = await http()
        .post(`${API}/affiliates/me`)
        .set(as('promoter'))
        .send({ code: 'promo2026' })
        .expect(200);
      expect(res.body).toMatchObject({
        code: 'PROMO2026',
        isActive: true,
        commissionPercent: 10,
        attributionDays: 30,
        stats: { clicks: 0, orders: 0, commissions: [] },
      });
      expect(res.body.link).toMatch(/\?ref=PROMO2026$/);
      // Joining again changes nothing
      const again = await http()
        .post(`${API}/affiliates/me`)
        .set(as('promoter'))
        .send({ code: 'OTHER123' })
        .expect(200);
      expect(again.body.code).toBe('PROMO2026');

      const taken = await http()
        .post(`${API}/affiliates/me`)
        .set(as('copycat'))
        .send({ code: 'Promo2026' })
        .expect(409);
      expect(taken.body.message).toBe('This code is taken');
      await http()
        .post(`${API}/affiliates/me`)
        .set(as('copycat'))
        .send({ code: 'no' })
        .expect(400);
      const random = await http()
        .post(`${API}/affiliates/me`)
        .set(as('copycat'))
        .send({})
        .expect(200);
      expect(random.body.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    });

    it('counts link visits once per visitor', async () => {
      const click = (ua: string, code = 'promo2026') =>
        http()
          .post(`${API}/affiliates/clicks`)
          .set('User-Agent', ua)
          .send({ code, courseId: courseA });
      const res = await click('Browser/1').expect(200);
      expect(res.body).toEqual({ code: 'PROMO2026', attributionDays: 30 });
      await click('Browser/1').expect(200);
      await click('Browser/2').expect(200);
      const unknown = await click('Browser/1', 'NOSUCHCODE').expect(404);
      expect(unknown.body.message).toBe('Unknown referral code');
      const me = await http()
        .get(`${API}/affiliates/me`)
        .set(as('promoter'))
        .expect(200);
      expect(me.body.stats).toMatchObject({ clicks: 2, clicksLast30Days: 2 });
    });
  });

  describe('commissions', () => {
    it('pays the affiliate before the instructor / platform split', async () => {
      firstOrder = await buy('buyer', [courseA, courseC], 'promo2026');
      const rows = await items(firstOrder);
      expect(rows).toEqual([
        {
          courseId: courseA,
          affiliateId: idOf('promoter'),
          affiliateCommission: '100.00',
        },
        {
          courseId: courseC,
          affiliateId: idOf('promoter'),
          affiliateCommission: '30.00',
        },
      ]);
      // PLATFORM_FEE_PERCENT = 20 in the tests
      expect(await ledger(firstOrder)).toEqual([
        {
          type: 'affiliate',
          instructorId: idOf('promoter'),
          gross: '100.00',
          platformFee: '0.00',
          net: '100.00',
        },
        {
          type: 'affiliate',
          instructorId: idOf('promoter'),
          gross: '30.00',
          platformFee: '0.00',
          net: '30.00',
        },
        {
          type: 'sale',
          instructorId: idOf('teacher'),
          gross: '900.00',
          platformFee: '180.00',
          net: '720.00',
        },
        {
          type: 'sale',
          instructorId: idOf('teacher2'),
          gross: '270.00',
          platformFee: '54.00',
          net: '216.00',
        },
      ]);
      expect(await titles('promoter')).toContain(
        'You earned a referral commission',
      );

      const order = await http()
        .get(`${API}/orders/${firstOrder}`)
        .set(as('buyer'))
        .expect(200);
      expect(JSON.stringify(order.body)).not.toMatch(/affiliate/i);
    });

    it('shows the affiliate their results, never the buyers', async () => {
      const me = await http()
        .get(`${API}/affiliates/me`)
        .set(as('promoter'))
        .expect(200);
      expect(me.body.stats).toMatchObject({
        orders: 1,
        coursesSold: 2,
        conversionRate: 50,
        commissions: [{ currency: 'EGP', earned: 130, reversed: 0, net: 130 }],
      });
      const referrals = await http()
        .get(`${API}/affiliates/me/referrals`)
        .set(as('promoter'))
        .expect(200);
      expect(referrals.body.meta.total).toBe(2);
      expect(referrals.body.data[0]).toMatchObject({
        courseTitle: expect.any(String),
        commission: expect.any(Number),
        currency: 'EGP',
        status: 'paid',
      });
      expect(JSON.stringify(referrals.body)).not.toMatch(
        new RegExp(`${idOf('buyer')}|buyer@test.com|userId`),
      );
      const earnings = await http()
        .get(`${API}/earnings/me`)
        .set(as('promoter'))
        .expect(200);
      expect(earnings.body.balances[0]).toMatchObject({
        currency: 'EGP',
        pending: 130,
        affiliateCommissions: 130,
      });
    });

    it('shows instructors what went to affiliates', async () => {
      const dashboard = await http()
        .get(`${API}/dashboard/instructor`)
        .set(as('teacher'))
        .expect(200);
      expect(dashboard.body.revenue).toEqual([
        expect.objectContaining({
          currency: 'EGP',
          gross: 1000,
          affiliateCommissions: 100,
          net: 720,
        }),
      ]);
      // The earnings screen breaks it down the same way
      const earnings = await http()
        .get(`${API}/earnings/me`)
        .set(as('teacher'))
        .expect(200);
      expect(earnings.body.balances[0]).toMatchObject({
        currency: 'EGP',
        grossSales: 900, // what was shared, after the commissions
        affiliateCommissionsOnSales: 100,
        subscriptionShares: 0,
      });
    });

    it('never pays for your own purchases or your own courses', async () => {
      const own = await buy('promoter', [courseB], 'PROMO2026');
      expect((await items(own))[0].affiliateId).toBeNull();

      await http()
        .post(`${API}/affiliates/me`)
        .set(as('teacher'))
        .send({ code: 'TEACHER1' })
        .expect(200);
      const mixed = await buy('buyer2', [courseA, courseC], 'teacher1');
      expect(await items(mixed)).toEqual([
        { courseId: courseA, affiliateId: null, affiliateCommission: '0.00' },
        {
          courseId: courseC,
          affiliateId: idOf('teacher'),
          affiliateCommission: '30.00',
        },
      ]);
    });

    it('ignores unknown codes instead of blocking the purchase', async () => {
      const order = await buy('buyer2', [courseB], 'NOSUCHCODE');
      expect((await items(order))[0].affiliateId).toBeNull();
      await http()
        .post(`${API}/orders/checkout`)
        .set(as('buyer2'))
        .send({ courseIds: [courseB], affiliateCode: 'not valid!' })
        .expect(400);
    });

    it('takes the commission back when the sale is refunded', async () => {
      await http()
        .post(`${API}/orders/${firstOrder}/refund`)
        .set(as('admin'))
        .send({})
        .expect(200);
      const reversals = (await ledger(firstOrder)).filter(
        (r) => r.type === 'affiliate_refund',
      );
      expect(reversals.map((r) => r.net).sort()).toEqual(['-100.00', '-30.00']);
      const me = await http()
        .get(`${API}/affiliates/me`)
        .set(as('promoter'))
        .expect(200);
      expect(me.body.stats.commissions).toEqual([
        { currency: 'EGP', earned: 130, reversed: 130, net: 0 },
      ]);
      const referrals = await http()
        .get(`${API}/affiliates/me/referrals`)
        .set(as('promoter'))
        .expect(200);
      expect(
        referrals.body.data.every(
          (r: { status: string }) => r.status === 'refunded',
        ),
      ).toBe(true);
    });
  });

  describe('admin & payouts', () => {
    it('lets admins give an affiliate their own rate, and list affiliates', async () => {
      await http()
        .patch(`${API}/admin/affiliates/${idOf('promoter')}`)
        .set(as('promoter'))
        .send({ commissionPercent: 25 })
        .expect(403);
      const res = await http()
        .patch(`${API}/admin/affiliates/${idOf('promoter')}`)
        .set(as('admin'))
        .send({ commissionPercent: 25, note: 'Top partner' })
        .expect(200);
      expect(res.body).toMatchObject({ commissionPercent: 25 });

      const list = await http()
        .get(`${API}/admin/affiliates?search=promo`)
        .set(as('admin'))
        .expect(200);
      expect(list.body.meta.total).toBe(1);
      expect(list.body.data[0]).toMatchObject({
        userId: idOf('promoter'),
        code: 'PROMO2026',
        commissionPercent: 25,
        clicks: 2,
        sales: 0, // the only referred order was refunded
      });
    });

    it('pays affiliates out like instructors (students included)', async () => {
      const order = await buy('buyer3', [courseB], 'PROMO2026');
      expect((await items(order))[0].affiliateCommission).toBe('125.00');
      await ctx.db.query(
        `UPDATE earnings SET "availableAt" = now() - interval '1 minute' WHERE "instructorId" = $1`,
        [idOf('promoter')],
      );
      await http()
        .put(`${API}/payouts/account`)
        .set(as('promoter'))
        .send({
          method: 'mobile_wallet',
          accountName: 'Promoter',
          accountNumber: '01012345678',
        })
        .expect(200);
      await ctx.db.query(
        `UPDATE payout_accounts SET "destinationUpdatedAt" = now() - interval '2 days' WHERE "userId" = $1`,
        [idOf('promoter')],
      );
      const payout = await http()
        .post(`${API}/payouts`)
        .set(as('promoter'))
        .send({})
        .expect(201);
      expect(payout.body).toMatchObject({
        status: 'requested',
        amount: 125,
        currency: 'EGP',
      });
      await http().get(`${API}/admin/payouts`).set(as('promoter')).expect(403);
      payoutOrder = order;
      payoutId = payout.body.id;
    });

    it('stops paying suspended affiliates', async () => {
      await http()
        .patch(`${API}/admin/affiliates/${idOf('promoter')}`)
        .set(as('admin'))
        .send({ isActive: false })
        .expect(200);
      expect(await titles('promoter')).toContain('Affiliate account suspended');
      await http()
        .post(`${API}/affiliates/clicks`)
        .send({ code: 'PROMO2026' })
        .expect(404);
      const order = await buy('buyer4', [courseA], 'PROMO2026');
      expect((await items(order))[0].affiliateId).toBeNull();

      // Commissions already earned wait until the admin decides
      const held = await http()
        .post(`${API}/admin/payouts/${payoutId}/start`)
        .set(as('admin'))
        .expect(409);
      expect(held.body.message).toBe(
        'This affiliate is suspended: reactivate them or reject the payout',
      );
      // The admin queue says so before anyone clicks "Start"
      const queued = await http()
        .get(`${API}/admin/payouts/${payoutId}`)
        .set(as('admin'))
        .expect(200);
      expect(queued.body).toMatchObject({
        sources: ['affiliate_commissions'],
        blockedReason: 'affiliate_suspended',
      });
    });

    it('deducts a refunded commission when the payout is started', async () => {
      await http()
        .patch(`${API}/admin/affiliates/${idOf('promoter')}`)
        .set(as('admin'))
        .send({ isActive: true })
        .expect(200);
      await http()
        .post(`${API}/orders/${payoutOrder}/refund`)
        .set(as('admin'))
        .send({})
        .expect(200);
      const started = await http()
        .post(`${API}/admin/payouts/${payoutId}/start`)
        .set(as('admin'))
        .expect(200);
      // Nothing left to pay: the payout closes itself
      expect(started.body).toMatchObject({ status: 'rejected', amount: 0 });
      // The commission and its reversal are both free again: they cancel out
      const earnings = await http()
        .get(`${API}/earnings/me`)
        .set(as('promoter'))
        .expect(200);
      expect(earnings.body.balances[0]).toMatchObject({
        available: 0,
        inPayout: 0,
      });
    });

    it('does nothing when the feature is off', async () => {
      await http()
        .put(`${API}/admin/feature-flags/affiliates`)
        .set(as('admin'))
        .send({ enabled: false })
        .expect(200);
      await http().get(`${API}/affiliates/me`).set(as('teacher')).expect(404);
      const order = await buy('buyer5', [courseC], 'TEACHER1');
      expect((await items(order))[0].affiliateId).toBeNull();
      await http()
        .delete(`${API}/admin/feature-flags/affiliates`)
        .set(as('admin'))
        .expect(200);
    });
  });
});
