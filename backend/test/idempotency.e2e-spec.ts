/**
 * Idempotency-Key: safe retries of checkout, refunds, payouts and other
 * creating routes.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Idempotency keys (e2e)', () => {
  let ctx: TestContext;
  let courseId: string;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const orderCount = async (who: string) =>
    (
      await ctx.db.query<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM orders WHERE "userId" = $1`,
        [ctx.sessions[who].id],
      )
    )[0].n;

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('other');
    await ctx.createAdmin('admin');
    const category = await http()
      .post(`${API}/categories`)
      .set(as('admin'))
      .send({ name: 'Idempotency' })
      .expect(201);
    const course = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({
        title: 'Paid course',
        description: DESCRIPTION,
        categoryId: category.body.id,
        price: 100,
      })
      .expect(201);
    const section = await http()
      .post(`${API}/courses/${course.body.id}/sections`)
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
      .post(`${API}/courses/${course.body.id}/submit`)
      .set(as('teacher'))
      .expect(200);
    await http()
      .post(`${API}/courses/${course.body.id}/approve`)
      .set(as('admin'))
      .expect(200);
    courseId = course.body.id;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const checkout = (
    who: string,
    key?: string,
    body: object = { courseIds: [courseId] },
  ) => {
    const req = http().post(`${API}/orders/checkout`).set(as(who));
    if (key) req.set('Idempotency-Key', key);
    return req.send(body);
  };

  it('replays the first response to a retry instead of running it again', async () => {
    const first = await checkout('student', 'checkout-key-0001').expect(201);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    const retry = await checkout('student', 'checkout-key-0001').expect(201);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.body).toEqual(first.body);
    expect(await orderCount('student')).toBe(1);
  });

  it('refuses the same key for a different request', async () => {
    const res = await checkout('student', 'checkout-key-0001', {
      courseIds: [courseId],
      couponCode: 'NOPE10',
    }).expect(422);
    expect(res.body.message).toBe(
      'This Idempotency-Key was already used for a different request',
    );
  });

  it('scopes keys to the user', async () => {
    await checkout('other', 'checkout-key-0001').expect(201);
    expect(await orderCount('other')).toBe(1);
  });

  it('frees the key when the request fails, so it can be retried', async () => {
    await checkout('other', 'checkout-key-0002', {
      courseIds: ['00000000-0000-4000-8000-000000000000'],
    }).expect(404);
    const res = await checkout('other', 'checkout-key-0002').expect(201);
    expect(res.headers['idempotent-replayed']).toBeUndefined();
  });

  it('runs concurrent duplicates once', async () => {
    const before = await orderCount('student');
    const [a, b] = await Promise.all([
      checkout('student', 'checkout-key-0003'),
      checkout('student', 'checkout-key-0003'),
    ]);
    // One ran; the other was a replay (201) or found it still running (409).
    expect([a.status, b.status]).toContain(201);
    expect([201, 409]).toContain(a.status);
    expect([201, 409]).toContain(b.status);
    expect(await orderCount('student')).toBe(before + 1);
  });

  it('rejects malformed keys, and works as before without one', async () => {
    await checkout('student', 'short').expect(400);
    await checkout('student').expect(201);
  });

  it('does not repeat side effects (audit) on a replayed refund', async () => {
    const order = await checkout('student', 'checkout-key-0004').expect(201);
    await http()
      .get(`${API}/payments/fake/${order.body.order.id}/complete`)
      .expect(200);
    const refund = () =>
      http()
        .post(`${API}/orders/${order.body.order.id}/refund`)
        .set(as('admin'))
        .set('Idempotency-Key', 'refund-key-000001')
        .send({ reason: 'Customer request' })
        .expect(200);
    const first = await refund();
    const again = await refund();
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.status).toBe('refunded');
    expect(again.body).toEqual(first.body);
    const logs = await ctx.db.query<{ n: number }[]>(
      `SELECT COUNT(*)::int AS n FROM audit_logs WHERE action = 'order.refund_issued' AND "targetId" = $1`,
      [order.body.order.id],
    );
    expect(logs[0].n).toBe(1);
  });

  it('takes over a key whose request died while processing', async () => {
    await checkout('other', 'checkout-key-0005').expect(201);
    await ctx.db.query(
      `UPDATE idempotency_keys SET status = 'processing', "responseBody" = NULL WHERE key = 'checkout-key-0005'`,
    );
    // Still running as far as anyone can tell: refused
    await checkout('other', 'checkout-key-0005').expect(409);
    await ctx.db.query(
      `UPDATE idempotency_keys SET "createdAt" = now() - interval '11 minutes' WHERE key = 'checkout-key-0005'`,
    );
    const res = await checkout('other', 'checkout-key-0005').expect(201);
    expect(res.headers['idempotent-replayed']).toBeUndefined();
  });

  it('never runs again a request whose response could not be stored', async () => {
    await checkout('other', 'checkout-key-0006').expect(201);
    await ctx.db.query(
      `UPDATE idempotency_keys SET status = 'ran', "responseBody" = NULL, "createdAt" = now() - interval '1 hour' WHERE key = 'checkout-key-0006'`,
    );
    const res = await checkout('other', 'checkout-key-0006').expect(409);
    expect(res.body.message).toBe(
      'This request already succeeded, but its response is no longer available',
    );
  });

  it('forgets keys after 24 hours', async () => {
    await ctx.db.query(
      `UPDATE idempotency_keys SET "expiresAt" = now() - interval '1 minute' WHERE key = 'checkout-key-0001'`,
    );
    const res = await checkout('student', 'checkout-key-0001').expect(201);
    expect(res.headers['idempotent-replayed']).toBeUndefined();
  });
});
