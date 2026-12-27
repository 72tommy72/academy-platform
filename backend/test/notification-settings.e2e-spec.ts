/**
 * Notification settings: pushes per category and optional emails can be
 * turned off; the in-app inbox and security / money emails always arrive.
 */
import './utils/fcm-configured';
import axios, { AxiosRequestConfig } from 'axios';
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

interface FcmMessage {
  message: { token: string; data: Record<string, string> };
}

describe('Notification settings (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  let calls: AxiosRequestConfig[] = [];
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const pushed = () =>
    calls
      .filter((c) => c.url?.includes('/messages:send'))
      .map((c) => (c.data as FcmMessage).message);

  async function publishedCourse(title: string) {
    const id = (
      await http()
        .post(`${API}/courses`)
        .set(as('teacher'))
        .send({ title, description: DESCRIPTION, categoryId, price: 0 })
        .expect(201)
    ).body.id as string;
    const section = await http()
      .post(`${API}/courses/${id}/sections`)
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
      .post(`${API}/courses/${id}/submit`)
      .set(as('teacher'))
      .expect(200);
    await http()
      .post(`${API}/courses/${id}/approve`)
      .set(as('admin'))
      .expect(200);
    return id;
  }

  beforeAll(async () => {
    jest
      .spyOn(axios, 'request')
      .mockImplementation((config: AxiosRequestConfig) => {
        calls.push(config);
        return Promise.resolve(
          config.url === 'https://oauth2.googleapis.com/token'
            ? { data: { access_token: 'fcm-access', expires_in: 3600 } }
            : { data: { name: 'projects/lms-test/messages/1' } },
        );
      });
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.createAdmin('admin');
    categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Settings' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await ctx?.app.close();
  });

  beforeEach(() => {
    calls = [];
  });

  it('starts with everything on', async () => {
    const res = await http()
      .get(`${API}/notifications/settings`)
      .set(as('student'))
      .expect(200);
    expect(res.body).toEqual({
      push: { courses: true, purchases: true, earnings: true, admin: true },
      email: { courses: true, purchases: true },
    });
  });

  it('changes only the switches sent, and validates them', async () => {
    const res = await http()
      .patch(`${API}/notifications/settings`)
      .set(as('student'))
      .send({ push: { courses: false } })
      .expect(200);
    expect(res.body.push).toEqual({
      courses: false,
      purchases: true,
      earnings: true,
      admin: true,
    });
    await http()
      .patch(`${API}/notifications/settings`)
      .set(as('student'))
      .send({ push: { courses: 'no' } })
      .expect(400);
    await http()
      .patch(`${API}/notifications/settings`)
      .set(as('student'))
      .send({ push: { marketing: false } })
      .expect(400);
  });

  it('skips pushes of a category turned off; the inbox keeps them', async () => {
    const courseId = await publishedCourse('Quiet course');
    await http()
      .post(`${API}/notifications/devices`)
      .set(as('student'))
      .send({ token: `student-phone-${'x'.repeat(30)}`, platform: 'android' })
      .expect(200);
    calls = [];
    await http()
      .post(`${API}/enrollments`)
      .set(as('student'))
      .send({ courseId })
      .expect(201);
    await ctx.settle();
    expect(pushed().filter((m) => m.data.type === 'course')).toEqual([]);
    const inbox = await http()
      .get(`${API}/notifications/me`)
      .set(as('student'))
      .expect(200);
    expect(inbox.body.data[0].data).toMatchObject({ type: 'course', courseId });

    // A message from an admin always goes through
    await http()
      .post(`${API}/notifications`)
      .set(as('admin'))
      .send({ userId: ctx.sessions.student.id, title: 'Hello', message: 'Hi' })
      .expect(201);
    await ctx.settle();
    expect(pushed()).toHaveLength(1);
  });

  it('skips optional emails but never security or money ones', async () => {
    await http()
      .patch(`${API}/notifications/settings`)
      .set(as('teacher'))
      .send({ email: { courses: false } })
      .expect(200);
    await publishedCourse('Approved quietly');
    const mails = await ctx.mailsTo('teacher@test.com');
    // The first course was approved with emails on, this one with them off
    expect(mails.filter((m) => / is live$/.test(m.subject)).length).toBe(1);
    const titles = (
      await http()
        .get(`${API}/notifications/me?limit=100`)
        .set(as('teacher'))
        .expect(200)
    ).body.data.map((n: { title: string }) => n.title) as string[];
    expect(titles.filter((t) => t === 'Course published')).toHaveLength(2);

    // Password reset codes are always emailed
    await http()
      .post(`${API}/auth/forgot-password`)
      .send({ email: 'teacher@test.com' })
      .expect(200);
    expect(
      (await ctx.mailsTo('teacher@test.com')).some((m) =>
        /reset/i.test(m.subject),
      ),
    ).toBe(true);
  });

  it('keeps both of two changes sent at the same time', async () => {
    await Promise.all([
      http()
        .patch(`${API}/notifications/settings`)
        .set(as('teacher'))
        .send({ push: { earnings: false } })
        .expect(200),
      http()
        .patch(`${API}/notifications/settings`)
        .set(as('teacher'))
        .send({ email: { purchases: false } })
        .expect(200),
    ]);
    const res = await http()
      .get(`${API}/notifications/settings`)
      .set(as('teacher'))
      .expect(200);
    expect(res.body).toEqual({
      push: { courses: true, purchases: true, earnings: false, admin: true },
      email: { courses: false, purchases: false },
    });
  });
});
