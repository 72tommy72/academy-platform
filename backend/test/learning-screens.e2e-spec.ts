/**
 * Learning screens in one call each: the publishing checklist, "My
 * learning" tabs, curriculum badges (quiz and assignment), the reviews
 * breakdown, a reviewer's view of every version, the live sessions
 * calendar, editing an answer and the admin review queue order.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Learning screens (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  let courseId: string;
  let sectionId: string;
  let quizId: string;
  let assignmentId: string;
  let questionIds: string[];
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const idOf = (who: string) => ctx.sessions[who].id;
  const inDays = (days: number, hour = 10) => {
    const date = new Date(Date.now() + days * 86_400_000);
    date.setUTCHours(hour, 0, 0, 0);
    return date;
  };

  const lesson = (fields: Record<string, string>, who = 'teacher') => {
    const req = http()
      .post(`${API}/sections/${sectionId}/lessons`)
      .set(as(who));
    for (const [key, value] of Object.entries(fields)) req.field(key, value);
    return req.expect(201).then((res) => res.body.id as string);
  };

  async function simpleCourse(title: string) {
    const course = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({ title, description: DESCRIPTION, categoryId, price: 0 })
      .expect(201);
    const section = await http()
      .post(`${API}/courses/${course.body.id}/sections`)
      .set(as('teacher'))
      .send({ title: 'Content' })
      .expect(201);
    const lessonId = (
      await http()
        .post(`${API}/sections/${section.body.id}/lessons`)
        .set(as('teacher'))
        .field('title', 'Only lesson')
        .field('type', 'article')
        .field('content', 'Everything in one page')
        .expect(201)
    ).body.id as string;
    return { id: course.body.id as string, lessonId };
  }
  const publish = async (id: string) => {
    await http()
      .post(`${API}/courses/${id}/submit`)
      .set(as('teacher'))
      .expect(200);
    await http()
      .post(`${API}/courses/${id}/approve`)
      .set(as('admin'))
      .expect(200);
  };
  const enroll = (who: string, id: string) =>
    http()
      .post(`${API}/enrollments`)
      .set(as(who))
      .send({ courseId: id })
      .expect(201);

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
        .send({ name: 'Learning screens' })
        .expect(201)
    ).body.id;
    courseId = (
      await http()
        .post(`${API}/courses`)
        .set(as('teacher'))
        .send({
          title: 'Checklist course',
          description: DESCRIPTION,
          categoryId,
          price: 0,
        })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  describe('Publishing checklist', () => {
    const checklist = (query = '', who = 'teacher') =>
      http()
        .get(`${API}/courses/${courseId}/publishing-checklist${query}`)
        .set(as(who));

    it('lists every rule, with the lesson to fix', async () => {
      const empty = await checklist().expect(200);
      expect(empty.body).toMatchObject({
        status: 'draft',
        ready: false,
        canSubmit: false,
        items: [
          { key: 'description', ok: true },
          { key: 'category', ok: true },
          { key: 'lessons', ok: false, message: 'Add at least one lesson' },
        ],
      });

      sectionId = (
        await http()
          .post(`${API}/courses/${courseId}/sections`)
          .set(as('teacher'))
          .send({ title: 'Content' })
          .expect(201)
      ).body.id;
      await lesson({
        title: 'Reading',
        type: 'article',
        content: 'Theory first',
      });
      quizId = await lesson({ title: 'Check yourself', type: 'quiz' });
      assignmentId = await lesson({ title: 'Build it', type: 'assignment' });

      const res = await checklist('?lang=ar').expect(200);
      expect(res.body.ready).toBe(false);
      expect(res.body.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'lessons', ok: true }),
          expect.objectContaining({
            key: 'quiz_questions',
            ok: false,
            lessonId: quizId,
          }),
          expect.objectContaining({
            key: 'assignment_instructions',
            ok: false,
            lessonId: assignmentId,
          }),
        ]),
      );
      // In the reader's language
      const quiz = (res.body.items as { key: string; message: string }[]).find(
        (i) => i.key === 'quiz_questions',
      )!;
      expect(quiz.message).not.toContain('has no questions');
      expect(quiz.message).toContain('Check yourself');

      await checklist('', 'teacher2').expect(403);
      await checklist('', 'student').expect(403);
    });

    it('turns ready once everything is fixed', async () => {
      questionIds = (
        await http()
          .put(`${API}/lessons/${quizId}/quiz`)
          .set(as('teacher'))
          .send({
            passingScore: 50,
            questions: [
              {
                prompt: 'Is this right?',
                options: ['Yes', 'No'],
                correct: [0],
              },
            ],
          })
          .expect(200)
      ).body.questions.map((q: { id: string }) => q.id);
      await http()
        .patch(`${API}/lessons/${assignmentId}`)
        .set(as('teacher'))
        .field('content', 'Build a landing page and share the link')
        .expect(200);
      const res = await checklist().expect(200);
      expect(res.body).toMatchObject({ ready: true, canSubmit: true });
      expect((res.body.items as { ok: boolean }[]).every((i) => i.ok)).toBe(
        true,
      );
      await publish(courseId);
      const published = await checklist().expect(200);
      expect(published.body).toMatchObject({
        status: 'published',
        ready: true,
        canSubmit: false,
      });
    });
  });

  describe('Curriculum badges and My learning', () => {
    let quick: { id: string; lessonId: string };

    it('shows the best quiz result and the assignment status per lesson', async () => {
      await enroll('student', courseId);
      await http()
        .post(`${API}/lessons/${quizId}/quiz/attempts`)
        .set(as('student'))
        .send({ answers: [{ questionId: questionIds[0], optionIds: ['b'] }] })
        .expect(201);
      await http()
        .post(`${API}/lessons/${quizId}/quiz/attempts`)
        .set(as('student'))
        .send({ answers: [{ questionId: questionIds[0], optionIds: ['a'] }] })
        .expect(201);
      await http()
        .post(`${API}/lessons/${assignmentId}/submissions`)
        .set(as('student'))
        .field('text', 'Here is my page')
        .expect(201);

      const progress = await http()
        .get(`${API}/courses/${courseId}/progress`)
        .set(as('student'))
        .expect(200);
      expect(progress.body.quizzes).toEqual([
        { lessonId: quizId, bestScore: 100, passed: true, attempts: 2 },
      ]);
      expect(progress.body.assignments).toEqual([
        expect.objectContaining({
          lessonId: assignmentId,
          status: 'submitted',
          attempt: 1,
        }),
      ]);
    });

    it('splits My learning into tabs, with the lesson to continue and the certificate', async () => {
      quick = await simpleCourse('Quick course');
      await publish(quick.id);
      await enroll('student', quick.id);
      await http()
        .post(`${API}/lessons/${quick.lessonId}/complete`)
        .set(as('student'))
        .expect((res) => expect([200, 201]).toContain(res.status));
      await ctx.settle();

      const completed = await http()
        .get(`${API}/enrollments/me?status=completed`)
        .set(as('student'))
        .expect(200);
      expect(completed.body.data).toEqual([
        expect.objectContaining({
          courseId: quick.id,
          completed: true,
          lastLesson: {
            id: quick.lessonId,
            title: 'Only lesson',
            type: 'article',
          },
          certificate: { id: expect.any(String), code: expect.any(String) },
          accessPaused: false,
        }),
      ]);
      const inProgress = await http()
        .get(`${API}/enrollments/me?status=in_progress`)
        .set(as('student'))
        .expect(200);
      expect(inProgress.body.data).toEqual([
        expect.objectContaining({
          courseId,
          completed: false,
          certificate: null,
        }),
      ]);
      await http()
        .get(`${API}/enrollments/me?status=done`)
        .set(as('student'))
        .expect(400);
    });
  });

  describe('Reviews', () => {
    it('gives the star breakdown and my own review', async () => {
      await enroll('student2', courseId);
      await http()
        .post(`${API}/reviews`)
        .set(as('student'))
        .send({ courseId, rating: 5, comment: 'Great course' })
        .expect(201);
      await http()
        .post(`${API}/reviews`)
        .set(as('student2'))
        .send({ courseId, rating: 3, comment: 'Good enough' })
        .expect(201);

      const anonymous = await http()
        .get(`${API}/reviews/course/${courseId}`)
        .expect(200);
      expect(anonymous.body.summary).toEqual({
        average: 4,
        count: 2,
        distribution: [
          { rating: 5, count: 1 },
          { rating: 4, count: 0 },
          { rating: 3, count: 1 },
          { rating: 2, count: 0 },
          { rating: 1, count: 0 },
        ],
      });
      expect(anonymous.body.mine).toBeNull();

      const mine = await http()
        .get(`${API}/reviews/course/${courseId}`)
        .set(as('student2'))
        .expect(200);
      expect(mine.body.mine).toMatchObject({
        rating: 3,
        comment: 'Good enough',
      });
    });
  });

  describe('Assignment review', () => {
    it("shows the reviewer the student's earlier versions", async () => {
      const first = (
        await http()
          .get(`${API}/lessons/${assignmentId}/submissions/mine`)
          .set(as('student'))
          .expect(200)
      ).body.submissions[0] as { id: string };
      await http()
        .post(`${API}/assignments/submissions/${first.id}/review`)
        .set(as('teacher'))
        .send({ status: 'needs_revision', feedback: 'Add a footer' })
        .expect(200);
      const second = await http()
        .post(`${API}/lessons/${assignmentId}/submissions`)
        .set(as('student'))
        .field('text', 'Now with a footer')
        .expect(201);

      const view = await http()
        .get(`${API}/assignments/submissions/${second.body.id}`)
        .set(as('teacher'))
        .expect(200);
      expect(view.body.otherVersions).toEqual([
        expect.objectContaining({
          id: first.id,
          attempt: 1,
          status: 'needs_revision',
          feedback: 'Add a footer',
          student: expect.objectContaining({ id: idOf('student') }),
        }),
      ]);
      // The student's own view stays as it was
      const own = await http()
        .get(`${API}/assignments/submissions/${second.body.id}`)
        .set(as('student'))
        .expect(200);
      expect(own.body.otherVersions).toBeUndefined();

      const byStudent = await http()
        .get(
          `${API}/assignments/submissions?studentId=${idOf('student')}&lessonId=${assignmentId}`,
        )
        .set(as('teacher'))
        .expect(200);
      expect(byStudent.body.meta.total).toBe(2);
      const nobody = await http()
        .get(`${API}/assignments/submissions?studentId=${idOf('student2')}`)
        .set(as('teacher'))
        .expect(200);
      expect(nobody.body.meta.total).toBe(0);
    });
  });

  describe('Live sessions calendar', () => {
    it('lists a date range, cancelled sessions on request', async () => {
      const schedule = async (title: string, startsAt: Date) =>
        (
          await http()
            .post(`${API}/courses/${courseId}/live-sessions`)
            .set(as('teacher'))
            .send({
              title,
              startsAt: startsAt.toISOString(),
              durationMinutes: 60,
              provider: 'jitsi',
            })
            .expect(201)
        ).body.id as string;
      await schedule('This week', inDays(2));
      const cancelled = await schedule('Called off', inDays(3));
      await schedule('Next month', inDays(40));
      await http()
        .post(`${API}/live-sessions/${cancelled}/cancel`)
        .set(as('teacher'))
        .expect((res) => expect([200, 201]).toContain(res.status));

      const range = `from=${inDays(0, 0).toISOString()}&to=${inDays(7, 0).toISOString()}`;
      const week = await http()
        .get(`${API}/live-sessions/mine?${range}`)
        .set(as('student'))
        .expect(200);
      expect(week.body.data.map((s: { title: string }) => s.title)).toEqual([
        'This week',
      ]);
      const withCancelled = await http()
        .get(`${API}/live-sessions/mine?${range}&includeCancelled=true`)
        .set(as('student'))
        .expect(200);
      expect(
        withCancelled.body.data.map(
          (s: { title: string; cancelledAt: string | null }) => [
            s.title,
            !!s.cancelledAt,
          ],
        ),
      ).toEqual([
        ['This week', false],
        ['Called off', true],
      ]);
      // The course page takes a range too
      const course = await http()
        .get(
          `${API}/courses/${courseId}/live-sessions?from=${inDays(30, 0).toISOString()}&to=${inDays(60, 0).toISOString()}`,
        )
        .set(as('student'))
        .expect(200);
      expect(course.body.data.map((s: { title: string }) => s.title)).toEqual([
        'Next month',
      ]);
      await http()
        .get(
          `${API}/live-sessions/mine?from=${inDays(0).toISOString()}&to=${inDays(90).toISOString()}`,
        )
        .set(as('student'))
        .expect(400);
      await http()
        .get(
          `${API}/live-sessions/mine?from=${inDays(5).toISOString()}&to=${inDays(1).toISOString()}`,
        )
        .set(as('student'))
        .expect(400);
      // `to` alone: the 62 days before it
      const before = await http()
        .get(`${API}/live-sessions/mine?to=${inDays(7, 0).toISOString()}`)
        .set(as('student'))
        .expect(200);
      expect(before.body.data.map((s: { title: string }) => s.title)).toEqual([
        'This week',
      ]);
    });
  });

  describe('Q&A', () => {
    it('lets authors edit their answers', async () => {
      const question = await http()
        .post(`${API}/courses/${courseId}/questions`)
        .set(as('student'))
        .send({ title: 'Footer?', body: 'Where does the footer go?' })
        .expect(201);
      const answer = await http()
        .post(`${API}/questions/${question.body.id}/answers`)
        .set(as('teacher'))
        .send({ body: 'At the bottm.' })
        .expect(201);
      await http()
        .patch(`${API}/answers/${answer.body.id}`)
        .set(as('student'))
        .send({ body: 'Hijacked' })
        .expect(403);
      const edited = await http()
        .patch(`${API}/answers/${answer.body.id}`)
        .set(as('teacher'))
        .send({ body: 'At the bottom.' })
        .expect(200);
      expect(edited.body).toMatchObject({
        body: 'At the bottom.',
        author: { id: idOf('teacher'), userName: 'teacher' },
      });
    });
  });

  it('orders the admin review queue by waiting time', async () => {
    const older = await simpleCourse('Submitted first');
    const newer = await simpleCourse('Submitted second');
    for (const id of [older.id, newer.id]) {
      await http()
        .post(`${API}/courses/${id}/submit`)
        .set(as('teacher'))
        .expect(200);
    }
    const queue = await http()
      .get(`${API}/courses?status=pending_review&sort=submitted`)
      .set(as('admin'))
      .expect(200);
    expect(queue.body.data.map((c: { id: string }) => c.id)).toEqual([
      older.id,
      newer.id,
    ]);
  });
});
