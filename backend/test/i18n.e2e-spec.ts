/**
 * Arabic API: error and success messages, validation messages, the saved
 * account language, notifications (read and pushed live) and emails.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, PASSWORD, TestContext } from './utils/test-app';

describe('Arabic / English (e2e)', () => {
  let ctx: TestContext;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const AR = { 'Accept-Language': 'ar-EG,ar;q=0.9,en;q=0.5' };

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.createAdmin('admin');
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  it('answers errors in the language of the request', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const en = await http().get(`${API}/courses/${id}`).expect(404);
    expect(en.body).toMatchObject({
      message: 'Course not found',
      error: 'Not Found',
    });
    expect(en.headers['content-language']).toBe('en');

    const ar = await http().get(`${API}/courses/${id}`).set(AR).expect(404);
    expect(ar.body).toMatchObject({
      message: 'الدورة غير موجودة',
      error: 'غير موجود',
      statusCode: 404,
    });
    expect(ar.headers['content-language']).toBe('ar');
    expect(ar.headers.vary).toContain('Accept-Language');

    // ?lang= wins over the header
    const forced = await http()
      .get(`${API}/courses/${id}?lang=en`)
      .set(AR)
      .expect(404);
    expect(forced.body.message).toBe('Course not found');
  });

  it('translates validation messages, keeping field names', async () => {
    const res = await http()
      .post(`${API}/auth/register`)
      .set(AR)
      .send({
        userName: 'x',
        email: 'not-an-email',
        password: 'short',
        studentId: 1,
      })
      .expect(400);
    expect(res.body.error).toBe('طلب غير صالح');
    expect(res.body.message).toEqual(
      expect.arrayContaining([
        'الحقل studentId غير مسموح به',
        'userName: يجب ألا يقل عن 3 حرف',
        'email: يجب أن يكون بريدًا إلكترونيًا صحيحًا',
        'يجب ألا تقل كلمة المرور عن 8 أحرف',
      ]),
    );
  });

  it('translates messages with values and nested enum words', async () => {
    const category = await http()
      .post(`${API}/categories`)
      .set(as('admin'))
      .send({ name: 'Languages' })
      .expect(201);
    const draft = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({
        title: 'Draft course',
        description:
          'A description that is long enough for the course to be created.',
        categoryId: category.body.id,
      })
      .expect(201);
    const res = await http()
      .post(`${API}/courses/${draft.body.id}/approve`)
      .set(as('admin'))
      .set(AR)
      .expect(409);
    expect(res.body.message).toBe('لا يمكن اعتماد دورة حالتها «مسودة»');

    const notReady = await http()
      .post(`${API}/courses/${draft.body.id}/submit`)
      .set(as('teacher'))
      .set(AR)
      .expect(422);
    expect(notReady.body.error).toBe('الدورة ليست جاهزة للمراجعة');
    expect(notReady.body.message).toEqual(
      expect.arrayContaining(['أضف درسًا واحدًا على الأقل']),
    );
  });

  it('translates success messages', async () => {
    const res = await http()
      .patch(`${API}/notifications/read-all`)
      .set(as('teacher'))
      .set(AR)
      .expect(200);
    expect(res.body.message).toBe('تم تعليم كل الإشعارات كمقروءة');
  });

  it('saves the language at registration and uses it for emails', async () => {
    await http()
      .post(`${API}/auth/register`)
      .set(AR)
      .send({ userName: 'mona', email: 'mona@test.com', password: PASSWORD })
      .expect(201)
      .expect((res) => {
        expect(res.body.message).toBe(
          'تم إنشاء الحساب. تحقق من بريدك الإلكتروني لتفعيله.',
        );
      });
    const mail = (await ctx.mailsTo('mona@test.com')).at(-1)!;
    expect(mail.subject).toBe('تأكيد بريدك الإلكتروني');
    expect(mail.html).toContain('dir="rtl"');
    expect(mail.html).toContain('مرحبًا mona،');

    await http()
      .patch(`${API}/auth/activate/${ctx.mail.activation.get('mona@test.com')}`)
      .expect(200);
    await ctx.login('mona');
    const me = await http().get(`${API}/users/me`).set(as('mona')).expect(200);
    expect(me.body.locale).toBe('ar');

    // The saved language applies when the request says nothing
    const res = await http()
      .get(`${API}/courses/00000000-0000-4000-8000-000000000000`)
      .set(as('mona'))
      .expect(404);
    expect(res.body.message).toBe('الدورة غير موجودة');
  });

  it('switches the account language', async () => {
    await http()
      .patch(`${API}/users/me`)
      .set(as('mona'))
      .send({ locale: 'fr' })
      .expect(400);
    await http()
      .patch(`${API}/users/me`)
      .set(as('mona'))
      .send({ locale: 'en' })
      .expect(200);
    await http()
      .post(`${API}/auth/forgot-password`)
      .send({ email: 'mona@test.com' })
      .expect(200);
    expect((await ctx.mailsTo('mona@test.com')).at(-1)!.subject).toBe(
      'Your password reset code',
    );
    await http()
      .patch(`${API}/users/me`)
      .set(as('mona'))
      .send({ locale: 'ar' })
      .expect(200);
  });

  it('shows notifications in the reader language', async () => {
    await http()
      .post(`${API}/notifications`)
      .set(as('admin'))
      .send({
        userId: ctx.sessions.mona.id,
        title: 'Order refunded',
        message: 'Your order of 100 EGP was refunded.',
      })
      .expect(201);
    const en = await http()
      .get(`${API}/notifications/me`)
      .set(as('mona'))
      .set('Accept-Language', 'en')
      .expect(200);
    expect(en.body.data[0]).toMatchObject({
      title: 'Order refunded',
      message: 'Your order of 100 EGP was refunded.',
    });
    const ar = await http()
      .get(`${API}/notifications/me`)
      .set(as('mona'))
      .set(AR)
      .expect(200);
    expect(ar.body.data[0]).toMatchObject({
      title: 'تم استرداد الطلب',
      message: 'تم استرداد طلبك بقيمة 100 EGP.',
    });
  });
});
