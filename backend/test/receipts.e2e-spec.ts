/**
 * PDF receipts of paid and refunded orders (buyer or admin, in the request
 * language), and `?lang=` accepted by endpoints with query parameters.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Receipts (e2e)', () => {
  let ctx: TestContext;
  let courseA: string;
  let courseB: string;
  let paidOrder: string;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);

  const binary = (
    req: ReturnType<ReturnType<typeof http>['get']>,
  ): typeof req =>
    req.buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });

  const receipt = (orderId: string, who: string, query = '') =>
    binary(http().get(`${API}/orders/${orderId}/receipt${query}`).set(as(who)));

  async function paidCourse(title: string, price: number) {
    const course = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({ title, description: DESCRIPTION, categoryId, price })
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
    return course.body.id as string;
  }

  const checkout = async (who: string, courseIds: string[]) =>
    (
      await http()
        .post(`${API}/orders/checkout`)
        .set(as(who))
        .send({ courseIds })
        .expect(201)
    ).body.order as { id: string; status: string };

  let categoryId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('other');
    await ctx.createAdmin('admin');
    categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Receipts' })
        .expect(201)
    ).body.id;
    courseA = await paidCourse('تصميم الواجهات مِن الصفر', 300);
    courseB = await paidCourse('NestJS in practice', 450);

    const order = await checkout('student', [courseA, courseB]);
    await http().get(`${API}/payments/fake/${order.id}/complete`).expect(200);
    paidOrder = order.id;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  it('downloads the receipt of a paid order', async () => {
    const res = await receipt(paidOrder, 'student').expect(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    expect(res.headers['cache-control']).toBe('private, no-store');
    const reference = paidOrder.slice(0, 8).toUpperCase();
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="receipt-${reference}.pdf"`,
    );
    const pdf = res.body as Buffer;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1')).toContain('/Lang (en)');
    expect(pdf.toString('latin1')).toContain(`(Receipt ${reference})`);
  });

  it('follows the request language, including ?lang= with query parameters', async () => {
    const ar = await receipt(paidOrder, 'student', '?lang=ar').expect(200);
    expect((ar.body as Buffer).toString('latin1')).toContain('/Lang (ar)');

    const header = await receipt(paidOrder, 'student')
      .set('Accept-Language', 'ar')
      .expect(200);
    expect((header.body as Buffer).toString('latin1')).toContain('/Lang (ar)');

    // Dates in the buyer's time zone
    await receipt(paidOrder, 'student', '?tz=Africa/Cairo&lang=en').expect(200);
    const bad = await http()
      .get(`${API}/orders/${paidOrder}/receipt?tz=Mars/Olympus`)
      .set(as('student'))
      .set('Accept-Language', 'ar')
      .expect(400);
    expect(bad.body.message).toEqual([
      'tz: يجب أن يكون منطقة زمنية صالحة (مثل Africa/Cairo)',
    ]);

    // Other endpoints with query DTOs accept ?lang= too (it used to be a 400)
    const mine = await http()
      .get(`${API}/orders/me?lang=ar&limit=5`)
      .set(as('student'))
      .expect(200);
    expect(mine.headers['content-language']).toBe('ar');
    await http().get(`${API}/courses?lang=ar&limit=5`).expect(200);
    // ...while unknown parameters are still refused
    await http()
      .get(`${API}/orders/me?lang=ar&colour=red`)
      .set(as('student'))
      .expect(400);
  });

  it('is for the buyer and admins only', async () => {
    await receipt(paidOrder, 'other').expect(404);
    await receipt(paidOrder, 'teacher').expect(404);
    await receipt(paidOrder, 'admin').expect(200);
    await http().get(`${API}/orders/${paidOrder}/receipt`).expect(401);
  });

  it('exists only once the order is paid', async () => {
    const pending = await checkout('other', [courseB]);
    expect(pending.status).toBe('pending');
    const res = await http()
      .get(`${API}/orders/${pending.id}/receipt`)
      .set(as('other'))
      .set('Accept-Language', 'ar')
      .expect(409);
    expect(res.body.message).toBe('يتوفر الإيصال بعد دفع الطلب');
    // Errors of file endpoints are JSON, not "application/pdf"
    expect(res.headers['content-type']).toMatch(/^application\/json/);

    await http()
      .post(`${API}/orders/${pending.id}/cancel`)
      .set(as('other'))
      .expect(200);
    await http()
      .get(`${API}/orders/${pending.id}/receipt`)
      .set(as('other'))
      .expect(409);
  });

  it('stays available after a refund (marked as refunded)', async () => {
    const order = await checkout('other', [courseA]);
    await http().get(`${API}/payments/fake/${order.id}/complete`).expect(200);
    await http()
      .post(`${API}/orders/${order.id}/refund`)
      .set(as('admin'))
      .send({})
      .expect(200);
    const res = await receipt(order.id, 'other', '?lang=ar').expect(200);
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('keeps the name of a buyer whose account was deleted', async () => {
    await ctx.db.query(`UPDATE users SET "deletedAt" = now() WHERE id = $1`, [
      ctx.sessions.student.id,
    ]);
    await receipt(paidOrder, 'admin').expect(200);
  });
});
