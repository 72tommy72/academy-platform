/**
 * Instructor analytics: course funnel, lesson completion and drop-off,
 * quizzes, assignments, live attendance, trends, reviews and the overview
 * of all my courses.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Instructor analytics (e2e)', () => {
  let ctx: TestContext;
  let courseId: string;
  const lessons: Record<string, string> = {};
  let questionIds: string[];
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const idOf = (who: string) => ctx.sessions[who].id;
  const analytics = (who = 'teacher') =>
    http()
      .get(`${API}/analytics/courses/${courseId}?refresh=true`)
      .set(as(who));

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('teacher2', Role.INSTRUCTOR);
    for (const who of ['student1', 'student2', 'student3', 'student4'])
      await ctx.signUp(who);
    await ctx.createAdmin('admin');

    const category = await http()
      .post(`${API}/categories`)
      .set(as('admin'))
      .send({ name: 'Analytics' })
      .expect(201);
    const course = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({
        title: 'Measured course',
        description: DESCRIPTION,
        categoryId: category.body.id,
        price: 0,
      })
      .expect(201);
    courseId = course.body.id;
    const section = await http()
      .post(`${API}/courses/${courseId}/sections`)
      .set(as('teacher'))
      .send({ title: 'Part one' })
      .expect(201);
    const lesson = async (title: string, type: string, content?: string) => {
      const req = http()
        .post(`${API}/sections/${section.body.id}/lessons`)
        .set(as('teacher'))
        .field('title', title)
        .field('type', type);
      if (content) req.field('content', content);
      return (await req.expect(201)).body.id as string;
    };
    lessons.intro = await lesson('Intro', 'article', 'Welcome to the course');
    lessons.quiz = await lesson('Check yourself', 'quiz');
    lessons.project = await lesson('Project', 'assignment', 'Build it.');
    const quiz = await http()
      .put(`${API}/lessons/${lessons.quiz}/quiz`)
      .set(as('teacher'))
      .send({
        passingScore: 50,
        questions: [
          { prompt: 'Easy one', options: ['yes', 'no'], correct: [0] },
          { prompt: 'Hard one', options: ['a', 'b', 'c'], correct: [0, 2] },
        ],
      })
      .expect(200);
    questionIds = quiz.body.questions.map((q: { id: string }) => q.id);
    await http()
      .post(`${API}/courses/${courseId}/submit`)
      .set(as('teacher'))
      .expect(200);
    await http()
      .post(`${API}/courses/${courseId}/approve`)
      .set(as('admin'))
      .expect(200);
    for (const who of ['student1', 'student2', 'student3']) {
      await http()
        .post(`${API}/enrollments`)
        .set(as(who))
        .send({ courseId })
        .expect(201);
    }

    // s1: everything (quiz on the second try, project approved)
    const complete = (who: string, lessonId: string) =>
      http()
        .post(`${API}/lessons/${lessonId}/complete`)
        .set(as(who))
        .expect(200);
    const attempt = (who: string, answers: string[][]) =>
      http()
        .post(`${API}/lessons/${lessons.quiz}/quiz/attempts`)
        .set(as(who))
        .send({
          answers: answers.map((optionIds, i) => ({
            questionId: questionIds[i],
            optionIds,
          })),
        })
        .expect(201);
    await complete('student1', lessons.intro);
    await attempt('student1', [['b'], ['a']]); // 0%
    await attempt('student1', [['a'], ['a', 'c']]); // 100%
    const work = await http()
      .post(`${API}/lessons/${lessons.project}/submissions`)
      .set(as('student1'))
      .field('text', 'Done')
      .expect(201);
    await http()
      .post(`${API}/assignments/submissions/${work.body.id}/review`)
      .set(as('teacher'))
      .send({ status: 'passed', score: 80 })
      .expect(200);

    // s2: the intro and a failed quiz, then gone for three weeks
    await complete('student2', lessons.intro);
    await attempt('student2', [['a'], ['b']]); // 50%: passes (passingScore 50)
    await ctx.db.query(
      `UPDATE enrollments SET "lastAccessedAt" = now() - interval '21 days', "lastLessonId" = $2 WHERE "studentId" = $1`,
      [idOf('student2'), lessons.quiz],
    );
    // s3: enrolled, never started

    await http()
      .post(`${API}/reviews`)
      .set(as('student1'))
      .send({ courseId, rating: 5, comment: 'Great course, loved it' })
      .expect(201);
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  it('is for the course instructor and admins', async () => {
    const other = await analytics('teacher2').expect(403);
    expect(other.body.message).toBe(
      'Only the course instructor can see its analytics',
    );
    await analytics('student1').expect(403);
    await analytics('admin').expect(200);
  });

  it('shows the funnel and the students', async () => {
    const res = await analytics().expect(200);
    expect(res.body.students).toMatchObject({
      enrolled: 3,
      completed: 1,
      completionRate: 33.3,
      newLast30Days: 3,
    });
    expect(res.body.funnel).toEqual([
      { stage: 'enrolled', students: 3, rate: 100 },
      { stage: 'started', students: 2, rate: 66.7 },
      { stage: 'progress_25', students: 2, rate: 66.7 },
      { stage: 'progress_50', students: 2, rate: 66.7 },
      { stage: 'progress_75', students: 1, rate: 33.3 },
      { stage: 'completed', students: 1, rate: 33.3 },
    ]);
  });

  it('goes lesson by lesson, with where inactive students stopped', async () => {
    const res = await analytics().expect(200);
    expect(
      res.body.lessons.map(
        (l: { title: string; completed: number; stoppedHere: number }) => [
          l.title,
          l.completed,
          l.stoppedHere,
        ],
      ),
    ).toEqual([
      ['Intro', 2, 0],
      ['Check yourself', 2, 1],
      ['Project', 1, 0],
    ]);
    expect(res.body.lessons[0]).toMatchObject({
      position: 1,
      type: 'article',
      completionRate: 66.7,
    });
    expect(res.body.inactiveAfterDays).toBe(14);
  });

  it('shows quiz results and the hardest questions first', async () => {
    const res = await analytics().expect(200);
    expect(res.body.quizzes).toEqual([
      {
        lessonId: lessons.quiz,
        title: 'Check yourself',
        attempts: 3,
        students: 2,
        passed: 2,
        passRate: 100,
        averageScore: 50,
        averageAttempts: 1.5,
        questions: [
          {
            id: questionIds[1],
            prompt: 'Hard one',
            answered: 3,
            correctRate: 33.3,
          },
          {
            id: questionIds[0],
            prompt: 'Easy one',
            answered: 3,
            correctRate: 66.7,
          },
        ],
      },
    ]);
  });

  it('shows assignment and live session figures', async () => {
    const live = await http()
      .post(`${API}/courses/${courseId}/live-sessions`)
      .set(as('teacher'))
      .send({
        title: 'Q&A',
        startsAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        durationMinutes: 30,
        provider: 'jitsi',
      })
      .expect(201);
    await http()
      .post(`${API}/live-sessions/${live.body.id}/join`)
      .set(as('student1'))
      .expect(200);
    await ctx.db.query(
      `UPDATE live_sessions SET "startsAt" = now() - interval '2 hours' WHERE id = $1`,
      [live.body.id],
    );

    const res = await analytics().expect(200);
    expect(res.body.assignments).toEqual([
      expect.objectContaining({
        lessonId: lessons.project,
        students: 1,
        submissions: 1,
        pendingReviews: 0,
        passed: 1,
        averageScore: 80,
      }),
    ]);
    expect(res.body.assignments[0].averageReviewHours).toEqual(
      expect.any(Number),
    );
    expect(res.body.live).toMatchObject({
      held: 1,
      upcoming: 0,
      averageAttendance: 1,
      averageAttendanceRate: 33.3,
      sessions: [{ id: live.body.id, attended: 1, attendanceRate: 33.3 }],
    });
  });

  it('shows the 12-month trend and the reviews', async () => {
    const res = await analytics().expect(200);
    expect(res.body.monthly).toHaveLength(12);
    const current = res.body.monthly[11];
    expect(current).toMatchObject({ enrollments: 3, completions: 1 });
    expect(res.body.reviews).toEqual({
      count: 1,
      average: 5,
      distribution: [
        { rating: 5, count: 1 },
        { rating: 4, count: 0 },
        { rating: 3, count: 0 },
        { rating: 2, count: 0 },
        { rating: 1, count: 0 },
      ],
    });
  });

  it('caches for a few minutes unless asked to refresh', async () => {
    const cached = await http()
      .get(`${API}/analytics/courses/${courseId}`)
      .set(as('teacher'))
      .expect(200);
    await http()
      .post(`${API}/enrollments`)
      .set(as('student4'))
      .send({ courseId })
      .expect(201);
    const again = await http()
      .get(`${API}/analytics/courses/${courseId}`)
      .set(as('teacher'))
      .expect(200);
    expect(again.body.students.enrolled).toBe(cached.body.students.enrolled);
    const fresh = await analytics().expect(200);
    expect(fresh.body.students.enrolled).toBe(
      cached.body.students.enrolled + 1,
    );
    // ...and the refreshed figures are what the next reads get
    const next = await http()
      .get(`${API}/analytics/courses/${courseId}`)
      .set(as('teacher'))
      .expect(200);
    expect(next.body.students.enrolled).toBe(fresh.body.students.enrolled);
  });

  it('sums up all my courses', async () => {
    const res = await http()
      .get(`${API}/analytics/overview?refresh=true`)
      .set(as('teacher'))
      .expect(200);
    expect(res.body.instructorId).toBe(idOf('teacher'));
    expect(res.body.totals).toMatchObject({
      courses: 1,
      students: 4,
      completionRate: 25,
      pendingReviews: 0,
    });
    expect(res.body.courses[0]).toMatchObject({
      id: courseId,
      students: 4,
      completed: 1,
      rating: { average: 5, count: 1 },
    });
    // Admins can look at any instructor; instructors only at themselves.
    const admin = await http()
      .get(`${API}/analytics/overview?instructorId=${idOf('teacher')}`)
      .set(as('admin'))
      .expect(200);
    expect(admin.body.totals.courses).toBe(1);
    const other = await http()
      .get(`${API}/analytics/overview?instructorId=${idOf('teacher')}`)
      .set(as('teacher2'))
      .expect(200);
    expect(other.body).toMatchObject({
      instructorId: idOf('teacher2'),
      totals: { courses: 0 },
    });
    await http()
      .get(`${API}/analytics/overview`)
      .set(as('student1'))
      .expect(403);
  });

  it('disappears when the feature flag is off', async () => {
    await http()
      .put(`${API}/admin/feature-flags/instructor_analytics`)
      .set(as('admin'))
      .send({ enabled: false })
      .expect(200);
    await analytics().expect(404);
    await http()
      .delete(`${API}/admin/feature-flags/instructor_analytics`)
      .set(as('admin'))
      .expect(200);
  });
});
