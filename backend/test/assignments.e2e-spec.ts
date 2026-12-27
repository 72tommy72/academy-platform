/**
 * Assignment lessons: hand in (text / link / private file), one version in
 * review at a time, instructor review queue, approval completing the lesson,
 * revisions.
 */
import { Role } from '../src/common/enums/role.enum';
import {
  RealtimeEvents,
  RealtimeService,
} from '../src/modules/realtime/realtime.service';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

describe('Assignments (e2e)', () => {
  let ctx: TestContext;
  let courseId: string;
  let sectionId: string;
  let articleId: string;
  let assignmentId: string;
  let toUser: jest.SpyInstance;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const titles = async (who: string) => {
    await ctx.settle();
    return (
      await http().get(`${API}/notifications/me?limit=100`).set(as(who))
    ).body.data.map((n: { title: string }) => n.title) as string[];
  };
  const submit = (who: string, fields: Record<string, string> = {}) => {
    const req = http()
      .post(`${API}/lessons/${assignmentId}/submissions`)
      .set(as(who));
    for (const [key, value] of Object.entries(fields)) req.field(key, value);
    return req;
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    toUser = jest.spyOn(ctx.app.get(RealtimeService), 'toUser');
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('teacher2', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('student2');
    await ctx.signUp('outsider');
    await ctx.createAdmin('admin');

    const category = await http()
      .post(`${API}/categories`)
      .set(as('admin'))
      .send({ name: 'Projects' })
      .expect(201);
    const course = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({
        title: 'Project course',
        description: DESCRIPTION,
        categoryId: category.body.id,
        price: 0,
      })
      .expect(201);
    courseId = course.body.id;
    const section = await http()
      .post(`${API}/courses/${courseId}/sections`)
      .set(as('teacher'))
      .send({ title: 'Content' })
      .expect(201);
    sectionId = section.body.id;
    const article = await http()
      .post(`${API}/sections/${sectionId}/lessons`)
      .set(as('teacher'))
      .field('title', 'Reading')
      .field('type', 'article')
      .field('content', 'Some useful content')
      .expect(201);
    articleId = article.body.id;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  beforeEach(() => toUser.mockClear());

  describe('authoring', () => {
    it('needs instructions before the course can be published', async () => {
      const lesson = await http()
        .post(`${API}/sections/${sectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Build a landing page')
        .field('type', 'assignment')
        .expect(201);
      assignmentId = lesson.body.id;
      const refused = await http()
        .post(`${API}/courses/${courseId}/submit`)
        .set(as('teacher'))
        .expect(422);
      expect(JSON.stringify(refused.body)).toContain(
        'Assignment \\"Build a landing page\\" has no instructions',
      );

      await http()
        .patch(`${API}/lessons/${assignmentId}`)
        .set(as('teacher'))
        .field(
          'content',
          'Build a responsive landing page and share the repository.',
        )
        .expect(200);
      await http()
        .post(`${API}/courses/${courseId}/submit`)
        .set(as('teacher'))
        .expect(200);
      await http()
        .post(`${API}/courses/${courseId}/approve`)
        .set(as('admin'))
        .expect(200);
      for (const who of ['student', 'student2']) {
        await http()
          .post(`${API}/enrollments`)
          .set(as(who))
          .send({ courseId })
          .expect(201);
      }
    });

    it('shows each viewer where the assignment stands', async () => {
      const student = await http()
        .get(`${API}/lessons/${assignmentId}`)
        .set(as('student'))
        .expect(200);
      expect(student.body).toMatchObject({
        type: 'assignment',
        assignment: { status: 'not_submitted', attempts: 0 },
      });
      const teacher = await http()
        .get(`${API}/lessons/${assignmentId}`)
        .set(as('teacher'))
        .expect(200);
      expect(teacher.body.assignment).toEqual({ pendingReviews: 0 });
    });

    it('cannot be completed by hand', async () => {
      const res = await http()
        .post(`${API}/lessons/${assignmentId}/complete`)
        .set(as('student'))
        .expect(400);
      expect(res.body.message).toBe(
        'This assignment is completed once the instructor approves your work',
      );
    });
  });

  describe('handing in', () => {
    let first: { id: string; file: { url: string } };

    it('refuses empty work, other lessons and people outside the course', async () => {
      const empty = await submit('student').expect(400);
      expect(empty.body.message).toBe(
        'Add your work: a text, a link or a file (field name: "file")',
      );
      await http()
        .post(`${API}/lessons/${articleId}/submissions`)
        .set(as('student'))
        .field('text', 'Hello')
        .expect(400);
      const outsider = await submit('outsider', { text: 'Let me in' }).expect(
        403,
      );
      expect(outsider.body.message).toBe(
        'Enroll in the course to hand in this assignment',
      );
      await submit('student', { link: 'http://insecure.example.com' }).expect(
        400,
      );
      await submit('student')
        .attach('file', Buffer.from('<script>'), {
          filename: 'page.html',
          contentType: 'text/html',
        })
        .expect(400);
    });

    it('stores the file privately and tells the instructor', async () => {
      const res = await submit('student', {
        text: 'Here is my landing page.',
        link: 'https://github.com/student/landing',
      })
        .attach('file', Buffer.from('%PDF-1.4 fake'), {
          filename: 'report.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
      first = res.body;
      expect(res.body).toMatchObject({
        lessonId: assignmentId,
        courseId,
        attempt: 1,
        status: 'submitted',
        text: 'Here is my landing page.',
        link: 'https://github.com/student/landing',
        file: { name: 'report.pdf', mimeType: 'application/pdf' },
      });
      expect(res.body.file.url).toMatch(
        /^https:\/\/cdn\.test\/raw\/authenticated\/s--signed--\//,
      );
      expect(res.body).not.toHaveProperty('student');

      const [upload] = await ctx.db.query<
        { deliveryType: string; purpose: string; lessonId: string }[]
      >(
        `SELECT "deliveryType", purpose, "lessonId" FROM uploads WHERE id = $1`,
        [res.body.file.id],
      );
      expect(upload).toEqual({
        deliveryType: 'authenticated',
        purpose: 'assignment_submission',
        lessonId: assignmentId,
      });
      expect(await titles('teacher')).toContain('New assignment submission');
      expect(toUser).toHaveBeenCalledWith(
        ctx.sessions.teacher.id,
        RealtimeEvents.ASSIGNMENT_SUBMITTED,
        expect.objectContaining({ submissionId: res.body.id, attempt: 1 }),
      );
    });

    it('keeps one version in review at a time', async () => {
      const res = await submit('student', { text: 'A better one' }).expect(409);
      expect(res.body.message).toBe(
        'Your previous version is waiting for review: withdraw it to hand in a new one',
      );
      const ar = await submit('student', { text: 'A better one' })
        .set('Accept-Language', 'ar')
        .expect(409);
      expect(ar.body.message).toBe(
        'نسختك السابقة بانتظار المراجعة: اسحبها لتسلّم نسخة جديدة',
      );
    });

    it('is only visible to its student and the course instructor', async () => {
      await http()
        .get(`${API}/assignments/submissions/${first.id}`)
        .set(as('student2'))
        .expect(404);
      await http()
        .get(`${API}/assignments/submissions/${first.id}`)
        .set(as('teacher2'))
        .expect(404);
      const teacher = await http()
        .get(`${API}/assignments/submissions/${first.id}`)
        .set(as('teacher'))
        .expect(200);
      expect(teacher.body).toMatchObject({
        student: { id: ctx.sessions.student.id, userName: 'student' },
        lesson: { id: assignmentId, title: 'Build a landing page' },
      });
    });

    it('can be withdrawn while waiting, removing the file', async () => {
      await http()
        .delete(`${API}/assignments/submissions/${first.id}`)
        .set(as('student2'))
        .expect(404);
      const [file] = await ctx.db.query<{ publicId: string }[]>(
        `SELECT "publicId" FROM uploads WHERE id = (SELECT "fileId" FROM assignment_submissions WHERE id = $1)`,
        [first.id],
      );
      await http()
        .delete(`${API}/assignments/submissions/${first.id}`)
        .set(as('student'))
        .expect(200);
      expect(ctx.uploads.destroyed).toContain(file.publicId);
      const again = await submit('student', {
        text: 'Final version',
        link: 'https://github.com/student/landing',
      }).expect(201);
      expect(again.body.attempt).toBe(1);
      first = again.body;
    });
  });

  describe('reviewing', () => {
    let submissionId: string;

    beforeAll(async () => {
      const mine = await http()
        .get(`${API}/lessons/${assignmentId}/submissions/mine`)
        .set(as('student'))
        .expect(200);
      submissionId = mine.body.submissions[0].id;
      expect(mine.body).toMatchObject({
        status: 'submitted',
        canSubmit: false,
      });
    });

    it('lists the review queue of my courses only', async () => {
      const queue = await http()
        .get(`${API}/assignments/submissions?status=submitted`)
        .set(as('teacher'))
        .expect(200);
      expect(queue.body.meta.total).toBe(1);
      expect(queue.body.data[0]).toMatchObject({
        id: submissionId,
        student: { userName: 'student' },
        lesson: { title: 'Build a landing page' },
        course: { id: courseId, title: 'Project course' },
      });
      const other = await http()
        .get(`${API}/assignments/submissions?status=submitted`)
        .set(as('teacher2'))
        .expect(200);
      expect(other.body.meta.total).toBe(0);
      const admin = await http()
        .get(`${API}/assignments/submissions?courseId=${courseId}`)
        .set(as('admin'))
        .expect(200);
      expect(admin.body.meta.total).toBe(1);
      await http()
        .get(`${API}/assignments/submissions`)
        .set(as('student'))
        .expect(403);
      const lesson = await http()
        .get(`${API}/lessons/${assignmentId}`)
        .set(as('teacher'))
        .expect(200);
      expect(lesson.body.assignment).toEqual({ pendingReviews: 1 });
    });

    it('asks for changes with feedback', async () => {
      const review = (who: string, body: object) =>
        http()
          .post(`${API}/assignments/submissions/${submissionId}/review`)
          .set(as(who))
          .send(body);
      const noFeedback = await review('teacher', {
        status: 'needs_revision',
      }).expect(400);
      expect(noFeedback.body.message).toBe(
        'Tell the student what to change (feedback)',
      );
      await review('teacher2', {
        status: 'passed',
      }).expect(403);
      await review('student', { status: 'passed' }).expect(403);
      await review('teacher', { status: 'submitted' }).expect(400);

      const res = await review('teacher', {
        status: 'needs_revision',
        score: 55,
        feedback: 'The page breaks on phones: fix the header.',
      }).expect(200);
      expect(res.body).toMatchObject({
        status: 'needs_revision',
        score: 55,
        feedback: 'The page breaks on phones: fix the header.',
        reviewedById: ctx.sessions.teacher.id,
      });
      await review('teacher', { status: 'passed' }).expect(400);
      expect(await titles('student')).toContain('Assignment needs changes');
      expect(toUser).toHaveBeenCalledWith(
        ctx.sessions.student.id,
        RealtimeEvents.ASSIGNMENT_REVIEWED,
        expect.objectContaining({ status: 'needs_revision' }),
      );
      const progress = await http()
        .get(`${API}/courses/${courseId}/progress`)
        .set(as('student'))
        .expect(200);
      expect(
        progress.body.lessons.find(
          (l: { lessonId: string }) => l.lessonId === assignmentId,
        ),
      ).toBeUndefined();
    });

    it('approval completes the lesson (and the course)', async () => {
      await http()
        .post(`${API}/lessons/${articleId}/complete`)
        .set(as('student'))
        .expect(200);
      const second = await submit('student', {
        text: 'Fixed the header on phones.',
      }).expect(201);
      expect(second.body.attempt).toBe(2);
      // The student then goes quiet for a while
      await ctx.db.query(
        `UPDATE enrollments SET "lastAccessedAt" = now() - interval '20 days' WHERE "studentId" = $1 AND "courseId" = $2`,
        [ctx.sessions.student.id, courseId],
      );

      await http()
        .post(`${API}/assignments/submissions/${second.body.id}/review`)
        .set(as('teacher'))
        .send({ status: 'passed', score: 92, feedback: 'Great job' })
        .expect(200);
      expect(await titles('student')).toContain('Assignment approved');
      // The instructor's approval isn't the student's activity
      const [enrollment] = await ctx.db.query<{ idle: boolean }[]>(
        `SELECT "lastAccessedAt" < now() - interval '19 days' AS idle FROM enrollments WHERE "studentId" = $1 AND "courseId" = $2`,
        [ctx.sessions.student.id, courseId],
      );
      expect(enrollment.idle).toBe(true);

      const progress = await http()
        .get(`${API}/courses/${courseId}/progress`)
        .set(as('student'))
        .expect(200);
      expect(progress.body).toMatchObject({
        progressPercent: 100,
        completed: true,
      });
      const mine = await http()
        .get(`${API}/lessons/${assignmentId}/submissions/mine`)
        .set(as('student'))
        .expect(200);
      expect(mine.body).toMatchObject({ status: 'passed', canSubmit: false });
      expect(
        mine.body.submissions.map((s: { attempt: number }) => s.attempt),
      ).toEqual([2, 1]);
      const done = await submit('student', { text: 'One more' }).expect(400);
      expect(done.body.message).toBe('This assignment is already approved');

      const [log] = await ctx.db.query<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM audit_logs WHERE action = 'assignment.reviewed' AND "targetId" = $1`,
        [second.body.id],
      );
      expect(log.n).toBe(1);
    });
  });

  it('disappears when the feature flag is off', async () => {
    await http()
      .put(`${API}/admin/feature-flags/assignments`)
      .set(as('admin'))
      .send({ enabled: false })
      .expect(200);
    await submit('student2', { text: 'Hi' }).expect(404);
    await http()
      .get(`${API}/assignments/submissions`)
      .set(as('teacher'))
      .expect(404);
    const create = await http()
      .post(`${API}/sections/${sectionId}/lessons`)
      .set(as('teacher'))
      .field('title', 'Another assignment')
      .field('type', 'assignment')
      .expect(404);
    expect(create.body.message).toBe('This feature is not available');
    // Nobody can hand work in: the lesson doesn't block the course
    await http()
      .post(`${API}/lessons/${assignmentId}/complete`)
      .set(as('student2'))
      .expect(200);
    await http()
      .delete(`${API}/admin/feature-flags/assignments`)
      .set(as('admin'))
      .expect(200);
  });

  it("lets students complete it by hand when their instructor can't review", async () => {
    // Rolled out to one student only: the instructor has no review queue
    await http()
      .put(`${API}/admin/feature-flags/assignments`)
      .set(as('admin'))
      .send({
        enabled: true,
        rolloutPercent: 0,
        userIds: [ctx.sessions.student.id],
      })
      .expect(200);
    await http()
      .get(`${API}/assignments/submissions`)
      .set(as('teacher'))
      .expect(404);
    await http()
      .delete(`${API}/lessons/${assignmentId}/complete`)
      .set(as('student'))
      .expect(200);
    await http()
      .post(`${API}/lessons/${assignmentId}/complete`)
      .set(as('student'))
      .expect(200);
    await http()
      .delete(`${API}/admin/feature-flags/assignments`)
      .set(as('admin'))
      .expect(200);
  });

  it('deleting the lesson removes the submitted files', async () => {
    const res = await submit('student2')
      .attach('file', Buffer.from('zip'), {
        filename: 'work.zip',
        contentType: 'application/zip',
      })
      .expect(201);
    const [file] = await ctx.db.query<{ publicId: string }[]>(
      `SELECT "publicId" FROM uploads WHERE id = $1`,
      [res.body.file.id],
    );
    await http()
      .delete(`${API}/lessons/${assignmentId}`)
      .set(as('teacher'))
      .expect(200);
    expect(ctx.uploads.destroyed).toContain(file.publicId);
    const rows = await ctx.db.query<unknown[]>(
      'SELECT 1 FROM assignment_submissions WHERE "lessonId" = $1',
      [assignmentId],
    );
    expect(rows).toHaveLength(0);
  });
});
