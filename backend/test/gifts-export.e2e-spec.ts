/**
 * Buying courses as a gift (emailed code, redeemed by any account, revoked
 * by a refund) and downloading a copy of one's data.
 */
import { Role } from '../src/common/enums/role.enum';
import {
  API,
  createTestApp,
  PASSWORD,
  SECRET_FIELDS,
  TestContext,
} from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';
const CODE = /[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/;

interface Course {
  id: string;
  lessonId: string;
}

describe('Gifts and data export (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  let courseA: Course;
  let courseB: Course;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);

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

  /** Checks out a gift and pays it; returns the order id. */
  async function giveAway(
    who: string,
    courseIds: string[],
    gift: Record<string, string>,
  ) {
    const checkout = await http()
      .post(`${API}/orders/checkout`)
      .set(as(who))
      .send({ courseIds, gift })
      .expect(201);
    await http()
      .get(`${API}/payments/fake/${checkout.body.order.id}/complete`)
      .expect(200);
    await ctx.settle();
    return checkout.body.order.id as string;
  }

  const codeSentTo = async (email: string) => {
    const mail = (await ctx.mailsTo(email)).at(-1)!;
    return CODE.exec(mail.html)![0];
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('buyer');
    await ctx.signUp('owner');
    await ctx.createAdmin('admin');
    categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Gifts' })
        .expect(201)
    ).body.id;
    courseA = await publishedCourse('Course A', 300);
    courseB = await publishedCourse('Course B', 200);
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  describe('a gift', () => {
    let orderId: string;
    let code: string;

    it('is checked before paying', async () => {
      const bundle = await http()
        .post(`${API}/bundles`)
        .set(as('teacher'))
        .send({
          title: 'A and B',
          price: 400,
          courseIds: [courseA.id, courseB.id],
        })
        .expect(201);
      await http()
        .patch(`${API}/bundles/${bundle.body.id}`)
        .set(as('teacher'))
        .send({ isPublished: true })
        .expect(200);
      await http()
        .post(`${API}/orders/checkout`)
        .set(as('buyer'))
        .send({
          bundleIds: [bundle.body.id],
          gift: { recipientEmail: 'friend@test.com' },
        })
        .expect(400);
      const own = await http()
        .post(`${API}/orders/checkout`)
        .set(as('buyer'))
        .send({
          courseIds: [courseA.id],
          gift: { recipientEmail: 'BUYER@test.com' },
        })
        .expect(400);
      expect(own.body.message).toBe(
        'This is your own email: buy the courses for yourself instead',
      );
      await http()
        .post(`${API}/orders/checkout`)
        .set(as('buyer'))
        .send({
          courseIds: [courseA.id],
          gift: { recipientEmail: 'not-an-email' },
        })
        .expect(400);
    });

    it('is emailed to the recipient once paid; the buyer gets no access', async () => {
      orderId = await giveAway('buyer', [courseA.id], {
        recipientEmail: 'Friend@Test.com',
        recipientName: 'Omar',
        message: 'Happy birthday!',
      });
      code = await codeSentTo('friend@test.com');
      const mail = (await ctx.mailsTo('friend@test.com')).at(-1)!;
      expect(mail.subject).toMatch(/^buyer sent you a course on /);
      expect(mail.html).toContain('Happy birthday!');
      expect(mail.html).toContain(`/gifts/redeem?code=${code}`);

      await http()
        .get(`${API}/lessons/${courseA.lessonId}`)
        .set(as('buyer'))
        .expect(403);
      const order = await http()
        .get(`${API}/orders/${orderId}`)
        .set(as('buyer'))
        .expect(200);
      expect(order.body).toMatchObject({
        status: 'paid',
        isGift: true,
        gift: {
          recipientEmail: 'friend@test.com',
          recipientName: 'Omar',
          status: 'sent',
        },
      });
      expect(JSON.stringify(order.body)).not.toContain('codeHash');
      const inbox = await http()
        .get(`${API}/notifications/me`)
        .set(as('buyer'))
        .expect(200);
      expect(inbox.body.data[0].title).toBe('Gift sent');
      const sent = await http()
        .get(`${API}/gifts/sent`)
        .set(as('buyer'))
        .expect(200);
      expect(sent.body.data[0]).toMatchObject({
        orderId,
        status: 'sent',
        courses: [{ id: courseA.id, title: 'Course A' }],
      });
    });

    it('can be looked at with the code, then redeemed by any account', async () => {
      const preview = await http()
        .post(`${API}/gifts/preview`)
        .send({ code })
        .expect(200);
      expect(preview.body).toMatchObject({
        status: 'sent',
        from: { userName: 'buyer' },
        recipientName: 'Omar',
        message: 'Happy birthday!',
        courses: [expect.objectContaining({ id: courseA.id })],
      });
      await http()
        .post(`${API}/gifts/preview`)
        .send({ code: 'AAAA-BBBB-CCCC-DDDD' })
        .expect(404);
      // The buyer can't take it back for themselves
      const own = await http()
        .post(`${API}/gifts/redeem`)
        .set(as('buyer'))
        .send({ code })
        .expect(409);
      expect(own.body.message).toBe(
        'You bought this gift: send it to the person it is for',
      );

      await ctx.signUp('omar'); // signs up with another address
      const res = await http()
        .post(`${API}/gifts/redeem`)
        .set(as('omar'))
        .send({ code: code.toLowerCase() })
        .expect(200);
      expect(res.body).toEqual({
        message: 'Gift redeemed',
        courses: [{ id: courseA.id, title: 'Course A' }],
      });
      await http()
        .get(`${API}/lessons/${courseA.lessonId}`)
        .set(as('omar'))
        .expect(200);
      await http()
        .post(`${API}/gifts/redeem`)
        .set(as('owner'))
        .send({ code })
        .expect(409);

      await ctx.settle();
      const inbox = await http()
        .get(`${API}/notifications/me`)
        .set(as('buyer'))
        .expect(200);
      expect(inbox.body.data[0]).toMatchObject({
        title: 'Your gift was redeemed',
        // The account that redeemed it, not the name the buyer typed
        message: 'omar can now learn "Course A".',
      });
    });

    it('once redeemed, is refunded by support only; the refund takes the access back', async () => {
      const order = await http()
        .get(`${API}/orders/${orderId}`)
        .set(as('buyer'))
        .expect(200);
      expect(order.body.refund.blockedBy).toBe('gift_redeemed');

      await http()
        .post(`${API}/orders/${orderId}/refund`)
        .set(as('admin'))
        .send({ reason: 'Asked by the buyer' })
        .expect(200);
      await http()
        .get(`${API}/lessons/${courseA.lessonId}`)
        .set(as('omar'))
        .expect(403);
      const after = await http()
        .get(`${API}/orders/${orderId}`)
        .set(as('buyer'))
        .expect(200);
      expect(after.body.gift.status).toBe('revoked');
    });
  });

  it('stays unredeemed for someone who has everything, and can be resent', async () => {
    // "owner" already bought course B
    const own = await http()
      .post(`${API}/orders/checkout`)
      .set(as('owner'))
      .send({ courseIds: [courseB.id] })
      .expect(201);
    await http()
      .get(`${API}/payments/fake/${own.body.order.id}/complete`)
      .expect(200);

    const orderId = await giveAway('buyer', [courseB.id], {
      recipientEmail: 'typo@test.com',
    });
    const first = await codeSentTo('typo@test.com');
    const gift = (await http().get(`${API}/orders/${orderId}`).set(as('buyer')))
      .body.gift as { id: string };

    const refused = await http()
      .post(`${API}/gifts/redeem`)
      .set(as('owner'))
      .send({ code: first })
      .expect(409);
    expect(refused.body.message).toBe(
      'You already have every course of this gift',
    );

    const resent = await http()
      .post(`${API}/gifts/${gift.id}/resend`)
      .set(as('buyer'))
      .send({ recipientEmail: 'fixed@test.com' })
      .expect(200);
    expect(resent.body).toMatchObject({
      recipientEmail: 'fixed@test.com',
      status: 'sent',
    });
    await http()
      .post(`${API}/gifts/${gift.id}/resend`)
      .set(as('owner'))
      .send({})
      .expect(404);
    const second = await codeSentTo('fixed@test.com');
    await http().post(`${API}/gifts/preview`).send({ code: first }).expect(404);

    // Refunded before anyone redeemed it: the code stops working
    await http()
      .post(`${API}/orders/${orderId}/refund`)
      .set(as('admin'))
      .send({})
      .expect(200);
    await ctx.signUp('late');
    const late = await http()
      .post(`${API}/gifts/redeem`)
      .set(as('late'))
      .send({ code: second })
      .expect(409);
    expect(late.body.message).toBe('This gift is no longer valid');
  });

  it('takes back only what it gave: a course the redeemer already had stays', async () => {
    // "keeper" enrolled in F while it was free; its price went up since
    const f = await publishedCourse('Course F', 0);
    await ctx.signUp('keeper');
    await http()
      .post(`${API}/enrollments`)
      .set(as('keeper'))
      .send({ courseId: f.id })
      .expect(201);
    await http()
      .patch(`${API}/courses/${f.id}`)
      .set(as('teacher'))
      .send({ price: 150 })
      .expect(200);

    const orderId = await giveAway('buyer', [courseA.id, f.id], {
      recipientEmail: 'keeper@test.com',
    });
    const redeemed = await http()
      .post(`${API}/gifts/redeem`)
      .set(as('keeper'))
      .send({ code: await codeSentTo('keeper@test.com') })
      .expect(200);
    expect(redeemed.body.courses).toEqual([
      { id: courseA.id, title: 'Course A' },
    ]);

    await http()
      .post(`${API}/orders/${orderId}/refund`)
      .set(as('admin'))
      .send({})
      .expect(200);
    await http()
      .get(`${API}/lessons/${courseA.lessonId}`)
      .set(as('keeper'))
      .expect(403);
    await http()
      .get(`${API}/lessons/${f.lessonId}`)
      .set(as('keeper'))
      .expect(200);
  });

  it('waits while the buyer asks for a refund, and can be sent again if the first email failed', async () => {
    const orderId = await giveAway('buyer', [courseB.id], {
      recipientEmail: 'waiting@test.com',
    });
    const code = await codeSentTo('waiting@test.com');
    await http()
      .post(`${API}/orders/${orderId}/refund-request`)
      .set(as('buyer'))
      .send({ reason: 'bought_by_mistake' })
      .expect(201);
    await ctx.signUp('waiting');
    const res = await http()
      .post(`${API}/gifts/redeem`)
      .set(as('waiting'))
      .send({ code })
      .expect(409);
    expect(res.body.message).toBe(
      "This gift can't be redeemed right now: try again later",
    );

    // A paid gift whose email never went out (stuck before sending)
    const other = await giveAway('buyer', [courseB.id], {
      recipientEmail: 'stuck@test.com',
    });
    await ctx.db.query(
      `UPDATE gifts SET status = 'pending_payment', "codeHash" = NULL WHERE "orderId" = $1`,
      [other],
    );
    const gift = (await http().get(`${API}/orders/${other}`).set(as('buyer')))
      .body.gift as { id: string };
    const resent = await http()
      .post(`${API}/gifts/${gift.id}/resend`)
      .set(as('buyer'))
      .send({})
      .expect(200);
    expect(resent.body.status).toBe('sent');
    expect(await codeSentTo('stuck@test.com')).toMatch(CODE);

    // ...a few times at most
    for (let i = 1; i < 5; i++) {
      await http()
        .post(`${API}/gifts/${gift.id}/resend`)
        .set(as('buyer'))
        .send({})
        .expect(200);
    }
    const capped = await http()
      .post(`${API}/gifts/${gift.id}/resend`)
      .set(as('buyer'))
      .send({})
      .expect(409);
    expect(capped.body.message).toBe(
      'This gift was sent too many times: contact support',
    );
  });

  it('is not there when the feature is off', async () => {
    await http()
      .put(`${API}/admin/feature-flags/gifts`)
      .set(as('admin'))
      .send({ enabled: false })
      .expect(200);
    await http()
      .post(`${API}/orders/checkout`)
      .set(as('buyer'))
      .send({
        courseIds: [courseA.id],
        gift: { recipientEmail: 'someone@test.com' },
      })
      .expect(404);
    await http()
      .delete(`${API}/admin/feature-flags/gifts`)
      .set(as('admin'))
      .expect(200);
  });

  it('gives people a copy of their data, without secrets', async () => {
    const res = await http()
      .get(`${API}/users/me/export`)
      .set(as('buyer'))
      .expect(200);
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="my-data.json"',
    );
    expect(res.body.account).toMatchObject({
      email: 'buyer@test.com',
      userName: 'buyer',
      twoFactorEnabled: false,
    });
    expect(res.body.signedInDevices.length).toBeGreaterThan(0);
    expect(res.body.purchases.orders).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isGift: true,
          items: [expect.objectContaining({ title: 'Course A' })],
        }),
      ]),
    );
    expect(res.body.purchases.giftsSent.length).toBeGreaterThanOrEqual(2);
    expect(res.body.notifications.length).toBeGreaterThan(0);

    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(SECRET_FIELDS);
    expect(text).not.toMatch(/codeHash|refreshTokenHash|"token"|PASSWORD/);
    expect(text).not.toContain(PASSWORD);

    // Someone else's gift shows who it was from, nothing more
    const omar = await http()
      .get(`${API}/users/me/export`)
      .set(as('omar'))
      .expect(200);
    expect(omar.body.purchases.giftsReceived).toEqual([
      expect.objectContaining({ fromUserName: 'buyer' }),
    ]);
    expect(JSON.stringify(omar.body)).not.toContain('buyer@test.com');
  });
});
