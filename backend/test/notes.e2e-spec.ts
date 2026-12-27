/**
 * Personal lesson notes: private to their author, pinned to a moment of the
 * video, listed per lesson and per course.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Lesson notes (e2e)', () => {
  let ctx: TestContext;
  let courseId: string;
  let videoId: string;
  let articleId: string;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const note = (lessonId: string, who: string, body: object) =>
    http().post(`${API}/lessons/${lessonId}/notes`).set(as(who)).send(body);

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('outsider');
    await ctx.createAdmin('admin');
    const categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Notes' })
        .expect(201)
    ).body.id;
    courseId = (
      await http()
        .post(`${API}/courses`)
        .set(as('teacher'))
        .send({ title: 'Noted course', description: DESCRIPTION, categoryId })
        .expect(201)
    ).body.id;
    const first = (
      await http()
        .post(`${API}/courses/${courseId}/sections`)
        .set(as('teacher'))
        .send({ title: 'First' })
        .expect(201)
    ).body.id;
    const second = (
      await http()
        .post(`${API}/courses/${courseId}/sections`)
        .set(as('teacher'))
        .send({ title: 'Second' })
        .expect(201)
    ).body.id;
    videoId = (
      await http()
        .post(`${API}/sections/${first}/lessons`)
        .set(as('teacher'))
        .field('title', 'Watch me')
        .attach('video', Buffer.from('mp4'), {
          filename: 'v.mp4',
          contentType: 'video/mp4',
        })
        .expect(201)
    ).body.id;
    articleId = (
      await http()
        .post(`${API}/sections/${second}/lessons`)
        .set(as('teacher'))
        .field('title', 'Read me')
        .field('type', 'article')
        .field('content', 'Theory')
        .expect(201)
    ).body.id;
    await http()
      .post(`${API}/courses/${courseId}/submit`)
      .set(as('teacher'))
      .expect(200);
    await http()
      .post(`${API}/courses/${courseId}/approve`)
      .set(as('admin'))
      .expect(200);
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  it('is for students enrolled in the course', async () => {
    const refused = await note(videoId, 'student', {
      body: 'Too early',
    }).expect(403);
    expect(refused.body.message).toBe('Enroll in this course to take notes');
    await http()
      .post(`${API}/enrollments`)
      .set(as('student'))
      .send({ courseId })
      .expect(201);
    await note(videoId, 'student', { body: '' }).expect(400);
    await note(videoId, 'student', { body: 'x'.repeat(2001) }).expect(400);
    await note(videoId, 'student', { body: 'Hi', positionSeconds: -3 }).expect(
      400,
    );
  });

  it('keeps notes in the order of the video, private to their author', async () => {
    const late = await note(videoId, 'student', {
      body: 'Remember this formula',
      positionSeconds: 95,
    }).expect(201);
    expect(late.body).toMatchObject({
      lessonId: videoId,
      courseId,
      positionSeconds: 95,
      body: 'Remember this formula',
    });
    expect(late.body.userId).toBeUndefined();
    await note(videoId, 'student', {
      body: 'Intro tip',
      positionSeconds: 12,
    }).expect(201);
    await note(videoId, 'student', { body: 'General thought' }).expect(201);
    // Articles have no timeline: the position is dropped
    const onArticle = await note(articleId, 'student', {
      body: 'Read twice',
      positionSeconds: 40,
    }).expect(201);
    expect(onArticle.body.positionSeconds).toBeNull();

    const list = await http()
      .get(`${API}/lessons/${videoId}/notes`)
      .set(as('student'))
      .expect(200);
    expect(list.body.map((n: { body: string }) => n.body)).toEqual([
      'Intro tip',
      'Remember this formula',
      'General thought',
    ]);

    // Nobody else sees them, the instructor included
    const theirs = await http()
      .get(`${API}/lessons/${videoId}/notes`)
      .set(as('teacher'))
      .expect(200);
    expect(theirs.body).toEqual([]);
    await http()
      .patch(`${API}/notes/${late.body.id}`)
      .set(as('outsider'))
      .send({ body: 'Mine now' })
      .expect(404);
    await http()
      .delete(`${API}/notes/${late.body.id}`)
      .set(as('teacher'))
      .expect(404);
  });

  it('lists a course’s notes in curriculum order, searchable', async () => {
    const all = await http()
      .get(`${API}/courses/${courseId}/notes`)
      .set(as('student'))
      .expect(200);
    expect(all.body.meta.total).toBe(4);
    expect(
      all.body.data.map((n: { lesson: { title: string }; body: string }) => [
        n.lesson.title,
        n.body,
      ]),
    ).toEqual([
      ['Watch me', 'Intro tip'],
      ['Watch me', 'Remember this formula'],
      ['Watch me', 'General thought'],
      ['Read me', 'Read twice'],
    ]);
    const found = await http()
      .get(`${API}/courses/${courseId}/notes?search=formula`)
      .set(as('student'))
      .expect(200);
    expect(found.body.data).toHaveLength(1);
  });

  it('edits and deletes my notes', async () => {
    const [first] = (
      await http()
        .get(`${API}/lessons/${videoId}/notes`)
        .set(as('student'))
        .expect(200)
    ).body as { id: string }[];
    const edited = await http()
      .patch(`${API}/notes/${first.id}`)
      .set(as('student'))
      .send({ body: 'Intro tip, rewritten', positionSeconds: 15 })
      .expect(200);
    expect(edited.body).toMatchObject({
      body: 'Intro tip, rewritten',
      positionSeconds: 15,
    });
    const removed = await http()
      .delete(`${API}/notes/${first.id}`)
      .set(as('student'))
      .set('Accept-Language', 'ar')
      .expect(200);
    expect(removed.body).toEqual({ message: 'تم حذف الملاحظة', id: first.id });
    await http()
      .delete(`${API}/notes/${first.id}`)
      .set(as('student'))
      .expect(404);
  });
});
