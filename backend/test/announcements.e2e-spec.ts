/**
 * Course announcements: the instructor writes to every student at once
 * (in-app, push data, live), students read them on the course.
 */
import { DataSource } from 'typeorm';
import { Role } from '../src/common/enums/role.enum';
import { RealtimeService } from '../src/modules/realtime/realtime.service';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Course announcements (e2e)', () => {
  let ctx: TestContext;
  let courseId: string;
  let draftId: string;
  let toCourse: jest.SpyInstance;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const post = (who: string, body: object, id = courseId) =>
    http().post(`${API}/courses/${id}/announcements`).set(as(who)).send(body);
  const inbox = async (who: string) => {
    await ctx.settle();
    return (
      await http()
        .get(`${API}/notifications/me?limit=100`)
        .set(as(who))
        .expect(200)
    ).body.data as {
      title: string;
      message: string;
      data: Record<string, string>;
    }[];
  };

  async function course(title: string, publish: boolean, categoryId: string) {
    const id = (
      await http()
        .post(`${API}/courses`)
        .set(as('teacher'))
        .send({ title, description: DESCRIPTION, categoryId })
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
    if (publish) {
      await http()
        .post(`${API}/courses/${id}/submit`)
        .set(as('teacher'))
        .expect(200);
      await http()
        .post(`${API}/courses/${id}/approve`)
        .set(as('admin'))
        .expect(200);
    }
    return id;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    toCourse = jest.spyOn(ctx.app.get(RealtimeService), 'toCourse');
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('teacher2', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('student2');
    await ctx.signUp('suspended');
    await ctx.signUp('outsider');
    await ctx.createAdmin('admin');
    const categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Announcements' })
        .expect(201)
    ).body.id as string;
    courseId = await course('Announced course', true, categoryId);
    draftId = await course('Draft course', false, categoryId);
    for (const who of ['student', 'student2', 'suspended']) {
      await http()
        .post(`${API}/enrollments`)
        .set(as(who))
        .send({ courseId })
        .expect(201);
    }
    await http()
      .post(`${API}/users/${ctx.sessions.suspended.id}/suspend`)
      .set(as('admin'))
      .send({ reason: 'Spam in the Q&A' })
      .expect(200);
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await ctx?.app.close();
  });

  it('reaches every student of the course at once', async () => {
    const res = await post('teacher', {
      title: 'Live Q&A on Friday',
      body: 'Bring your questions about section 2.',
    }).expect(201);
    expect(res.body).toMatchObject({
      courseId,
      title: 'Live Q&A on Friday',
      author: { id: ctx.sessions.teacher.id, userName: 'teacher' },
    });

    for (const who of ['student', 'student2']) {
      expect((await inbox(who))[0]).toMatchObject({
        title: 'New announcement',
        message: '"Live Q&A on Friday" was posted in "Announced course".',
        data: {
          type: 'announcement',
          announcementId: res.body.id,
          courseId,
        },
      });
    }
    expect(
      (await inbox('outsider')).some((n) => n.title === 'New announcement'),
    ).toBe(false);
    // Suspended students (who can't open the course) aren't notified
    const [{ count }] = await ctx.app
      .get(DataSource)
      .query<{ count: number }[]>(
        `SELECT COUNT(*)::int AS count FROM notifications
          WHERE "userId" = $1 AND title = 'New announcement'`,
        [ctx.sessions.suspended.id],
      );
    expect(count).toBe(0);
    expect(toCourse).toHaveBeenCalledWith(
      courseId,
      'announcement:new',
      expect.objectContaining({ announcementId: res.body.id }),
    );

    // In Arabic for Arabic readers
    const ar = await http()
      .get(`${API}/notifications/me`)
      .set(as('student'))
      .set('Accept-Language', 'ar')
      .expect(200);
    expect(ar.body.data[0]).toMatchObject({
      title: 'إعلان جديد',
      message: 'نُشر "Live Q&A on Friday" في "Announced course".',
    });
  });

  it("is only for the course's instructor, on courses students can take", async () => {
    const body = { title: 'Hello', body: 'Welcome to the course everyone.' };
    await post('student', body).expect(403);
    const other = await post('teacher2', body).expect(403);
    expect(other.body.message).toBe(
      'Only the course instructor can post announcements',
    );
    await post('teacher', body, draftId).expect(409);
    await post('teacher', { title: 'Hi', body: 'short' }).expect(400);
  });

  it('lists announcements for the course’s people only', async () => {
    const list = await http()
      .get(`${API}/courses/${courseId}/announcements`)
      .set(as('student'))
      .expect(200);
    expect(list.body.data.map((a: { title: string }) => a.title)).toEqual([
      'Live Q&A on Friday',
    ]);
    await http()
      .get(`${API}/courses/${courseId}/announcements`)
      .set(as('outsider'))
      .expect(403);
    await http()
      .get(`${API}/courses/${courseId}/announcements`)
      .set(as('admin'))
      .expect(200);
  });

  it('edits without notifying again, deletes, and limits to 3 a day', async () => {
    const [first] = (
      await http()
        .get(`${API}/courses/${courseId}/announcements`)
        .set(as('teacher'))
        .expect(200)
    ).body.data as { id: string }[];
    const before = (await inbox('student')).length;
    const edited = await http()
      .patch(`${API}/announcements/${first.id}`)
      .set(as('teacher'))
      .send({ title: 'Live Q&A on Saturday' })
      .expect(200);
    expect(edited.body.title).toBe('Live Q&A on Saturday');
    expect((await inbox('student')).length).toBe(before);
    await http()
      .patch(`${API}/announcements/${first.id}`)
      .set(as('teacher2'))
      .send({ title: 'Hijacked title' })
      .expect(404);

    // Three at once with one already sent today: two pass, one is refused
    const body = { title: 'Update', body: 'Another update for everyone.' };
    const results = await Promise.all(
      [1, 2, 3].map(() => post('teacher', body)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 429]);
    expect(results.find((r) => r.status === 429)?.body.message).toBe(
      'A course can send up to 3 announcements a day',
    );

    await http()
      .delete(`${API}/announcements/${first.id}`)
      .set(as('student'))
      .expect(403);
    await http()
      .delete(`${API}/announcements/${first.id}`)
      .set(as('admin'))
      .expect(200);
    const list = await http()
      .get(`${API}/courses/${courseId}/announcements`)
      .set(as('student'))
      .expect(200);
    expect(list.body.meta.total).toBe(2);
    // Deleting one doesn't give the day's announcement back
    await post('teacher', body).expect(429);
  });
});
