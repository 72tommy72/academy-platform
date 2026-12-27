/**
 * The learning scenario end to end: authoring, review workflow, catalog,
 * access rules, enrollment, lesson progress, stats, reviews, notifications.
 */
import { Role } from '../src/common/enums/role.enum';
import { CourseService } from '../src/modules/courses/course.service';
import { API, createTestApp, TestContext } from './utils/test-app';

const LONG_DESCRIPTION =
  'A complete, practical course that takes you from the basics to production-ready APIs.';

describe('Learning flow (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  let courseId: string;
  let courseSlug: string;
  let introSectionId: string;
  let deepSectionId: string;
  let freeLessonId: string; // video, free preview
  let articleLessonId: string;
  let draftVideoLessonId: string; // video lesson created without a video

  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);

  const notificationTitles = async (who: string) => {
    const res = await http()
      .get(`${API}/notifications/me?limit=100`)
      .set(as(who))
      .expect(200);
    return (res.body.data as { title: string; message: string }[]).map(
      (n) => n.title,
    );
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('teacher2', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('student2');
    await ctx.createAdmin('admin');
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  // ---------------------------------------------------------------------------
  describe('Authoring', () => {
    it('only admins manage categories', async () => {
      await http()
        .post(`${API}/categories`)
        .set(as('teacher'))
        .send({ name: 'Backend' })
        .expect(403);
      const res = await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Backend' })
        .expect(201);
      categoryId = res.body.id;
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'backend' })
        .expect(409);
    });

    it('instructors create draft courses with a unique slug', async () => {
      await http()
        .post(`${API}/courses`)
        .set(as('student'))
        .send({ title: 'Nope', categoryId })
        .expect(403);

      const res = await http()
        .post(`${API}/courses`)
        .set(as('teacher'))
        .send({
          title: 'NestJS in Depth',
          subtitle: 'Build real APIs',
          categoryId,
          level: 'intermediate',
          language: 'en',
          requirements: ['  JavaScript basics ', ''],
          outcomes: ['Build secure REST APIs'],
        })
        .expect(201);

      courseId = res.body.id;
      courseSlug = res.body.slug;
      expect(res.body).toMatchObject({
        status: 'draft',
        price: 0,
        currency: 'EGP',
        level: 'intermediate',
        requirements: ['JavaScript basics'],
        teacher: { id: ctx.sessions.teacher.id, userName: 'teacher' },
        curriculum: [],
        viewer: { canManage: true, enrolled: false },
      });
      expect(courseSlug).toMatch(/^nestjs-in-depth-[0-9a-f]{6}$/);
      expect(JSON.stringify(res.body)).not.toMatch(/email|password/);

      const arabic = await http()
        .post(`${API}/courses`)
        .set(as('teacher'))
        .send({ title: 'مقدمة في البرمجة', categoryId })
        .expect(201);
      expect(arabic.body.slug).toMatch(/^مقدمة-في-البرمجة-[0-9a-f]{6}$/);
      await http()
        .get(`${API}/courses/${encodeURIComponent(String(arabic.body.slug))}`)
        .set(as('teacher'))
        .expect(200);
    });

    it('drafts are invisible to everyone but the owner and admins', async () => {
      const catalog = await http().get(`${API}/courses`).expect(200);
      expect(catalog.body.meta.total).toBe(0);
      await http().get(`${API}/courses/${courseId}`).expect(404);
      await http()
        .get(`${API}/courses/${courseSlug}`)
        .set(as('student'))
        .expect(404);
      await http()
        .get(`${API}/courses/${courseSlug}`)
        .set(as('teacher'))
        .expect(200);
      await http()
        .get(`${API}/courses/${courseId}`)
        .set(as('admin'))
        .expect(200);
      const mine = await http()
        .get(`${API}/courses/mine`)
        .set(as('teacher'))
        .expect(200);
      expect(mine.body.meta.total).toBe(2);
    });

    it('builds the curriculum: sections, video and article lessons', async () => {
      introSectionId = (
        await http()
          .post(`${API}/courses/${courseId}/sections`)
          .set(as('teacher'))
          .send({ title: 'Introduction' })
          .expect(201)
      ).body.id;
      deepSectionId = (
        await http()
          .post(`${API}/courses/${courseId}/sections`)
          .set(as('teacher'))
          .send({ title: 'Deep dive' })
          .expect(201)
      ).body.id;

      await http()
        .post(`${API}/courses/${courseId}/sections`)
        .set(as('teacher2'))
        .send({ title: 'Intruder' })
        .expect(403);

      const video = await http()
        .post(`${API}/sections/${introSectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Welcome')
        .field('isFreePreview', 'true')
        .attach('video', Buffer.from('fake-mp4'), {
          filename: 'welcome.mp4',
          contentType: 'video/mp4',
        })
        .expect(201);
      freeLessonId = video.body.id;
      expect(video.body).toMatchObject({
        type: 'video',
        isFreePreview: true,
        order: 0,
        durationSeconds: 120,
      });
      expect(video.body.videoUrl).toMatch(/^https:\/\/cdn\.test\//);

      const words = Array.from({ length: 450 }, () => 'word').join(' ');
      const article = await http()
        .post(`${API}/sections/${deepSectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Guards explained')
        .field('type', 'article')
        .field('content', words)
        .expect(201);
      articleLessonId = article.body.id;
      expect(article.body).toMatchObject({
        type: 'article',
        durationSeconds: 180,
      });

      draftVideoLessonId = (
        await http()
          .post(`${API}/sections/${deepSectionId}/lessons`)
          .set(as('teacher'))
          .field('title', 'Interceptors')
          .expect(201)
      ).body.id;
    });

    it('validates lesson files and types', async () => {
      await http()
        .post(`${API}/sections/${deepSectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Bad file')
        .attach('video', Buffer.from('text'), {
          filename: 'x.txt',
          contentType: 'text/plain',
        })
        .expect(400);
      await http()
        .post(`${API}/sections/${deepSectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Article with video')
        .field('type', 'article')
        .attach('video', Buffer.from('fake'), {
          filename: 'v.mp4',
          contentType: 'video/mp4',
        })
        .expect(400);
    });

    it('re-orders the whole curriculum in one call', async () => {
      await http()
        .put(`${API}/courses/${courseId}/curriculum/order`)
        .set(as('teacher'))
        .send({ sections: [{ id: introSectionId, lessonIds: [freeLessonId] }] })
        .expect(400); // missing a section and lessons

      const res = await http()
        .put(`${API}/courses/${courseId}/curriculum/order`)
        .set(as('teacher'))
        .send({
          sections: [
            { id: introSectionId, lessonIds: [freeLessonId, articleLessonId] },
            { id: deepSectionId, lessonIds: [draftVideoLessonId] },
          ],
        })
        .expect(200);
      expect(
        res.body.map((s: { lessons: { id: string }[] }) =>
          s.lessons.map((l) => l.id),
        ),
      ).toEqual([[freeLessonId, articleLessonId], [draftVideoLessonId]]);
    });

    it('keeps course stats in sync with the curriculum', async () => {
      const res = await http()
        .get(`${API}/courses/${courseId}`)
        .set(as('teacher'));
      expect(res.body).toMatchObject({
        lessonsCount: 3,
        totalDurationSeconds: 300,
      });
    });

    it('refuses to delete a section that still has lessons', async () => {
      await http()
        .delete(`${API}/sections/${deepSectionId}`)
        .set(as('teacher'))
        .expect(409);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Review workflow', () => {
    it('explains what is missing before a course can be submitted', async () => {
      const res = await http()
        .post(`${API}/courses/${courseId}/submit`)
        .set(as('teacher'))
        .expect(422);
      expect(res.body.message).toEqual(
        expect.arrayContaining([
          'Add a description of at least 50 characters',
          'Lesson "Interceptors" has no video',
        ]),
      );
    });

    it('submits once the course is complete and notifies admins', async () => {
      await http()
        .patch(`${API}/courses/${courseId}`)
        .set(as('teacher'))
        .send({ description: LONG_DESCRIPTION })
        .expect(200);
      await http()
        .patch(`${API}/lessons/${draftVideoLessonId}`)
        .set(as('teacher'))
        .attach('video', Buffer.from('fake-mp4'), {
          filename: 'i.mp4',
          contentType: 'video/mp4',
        })
        .expect(200);

      const res = await http()
        .post(`${API}/courses/${courseId}/submit`)
        .set(as('teacher'))
        .expect(200);
      expect(res.body.status).toBe('pending_review');
      expect(await notificationTitles('admin')).toContain(
        'Course waiting for review',
      );
    });

    it('locks editing while the course is under review', async () => {
      await http()
        .patch(`${API}/courses/${courseId}`)
        .set(as('teacher'))
        .send({ title: 'Sneaky change' })
        .expect(409);
      await http()
        .post(`${API}/sections/${introSectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Sneaky lesson')
        .field('type', 'article')
        .expect(409);
      await http()
        .post(`${API}/courses/${courseId}/submit`)
        .set(as('teacher'))
        .expect(409);
    });

    it('only admins approve or reject; rejection carries a reason', async () => {
      await http()
        .post(`${API}/courses/${courseId}/approve`)
        .set(as('teacher'))
        .expect(403);
      await http()
        .post(`${API}/courses/${courseId}/reject`)
        .set(as('admin'))
        .send({ reason: 'x' })
        .expect(400);

      const rejected = await http()
        .post(`${API}/courses/${courseId}/reject`)
        .set(as('admin'))
        .send({ reason: 'Please add captions to the videos' })
        .expect(200);
      expect(rejected.body).toMatchObject({
        status: 'rejected',
        reviewNote: 'Please add captions to the videos',
      });
      expect(await notificationTitles('teacher')).toContain(
        'Course needs changes',
      );
    });

    it('resubmitted course gets approved and published', async () => {
      await http()
        .post(`${API}/courses/${courseId}/submit`)
        .set(as('teacher'))
        .expect(200);
      const res = await http()
        .post(`${API}/courses/${courseId}/approve`)
        .set(as('admin'))
        .expect(200);
      expect(res.body).toMatchObject({ status: 'published', reviewNote: null });
      expect(res.body.publishedAt).toBeTruthy();
      expect(await notificationTitles('teacher')).toContain('Course published');
    });
  });

  // ---------------------------------------------------------------------------
  describe('Catalog & access', () => {
    it('lists published courses with filters and sorting', async () => {
      const all = await http().get(`${API}/courses`).expect(200);
      expect(all.body.data.map((c: { id: string }) => c.id)).toEqual([
        courseId,
      ]);

      const filtered = await http()
        .get(
          `${API}/courses?level=intermediate&price=free&language=en&sort=popular&search=nest`,
        )
        .expect(200);
      expect(filtered.body.meta.total).toBe(1);

      const none = await http()
        .get(`${API}/courses?level=advanced`)
        .expect(200);
      expect(none.body.meta.total).toBe(0);
      await http().get(`${API}/courses?sort=cheapest`).expect(400);
    });

    it('admins can browse the review queue by status', async () => {
      const res = await http()
        .get(`${API}/courses?status=draft`)
        .set(as('admin'))
        .expect(200);
      expect(res.body.meta.total).toBe(1); // the Arabic draft
      // Ignored for non-admins: they still only get published courses.
      const anon = await http().get(`${API}/courses?status=draft`).expect(200);
      expect(anon.body.data.map((c: { id: string }) => c.id)).toEqual([
        courseId,
      ]);
    });

    it('the public course page shows the outline with locked lessons', async () => {
      const res = await http().get(`${API}/courses/${courseSlug}`).expect(200);
      const lessons = res.body.curriculum.flatMap(
        (s: { lessons: { locked: boolean; content?: string }[] }) => s.lessons,
      );
      expect(lessons.map((l: { locked: boolean }) => l.locked)).toEqual([
        false,
        true,
        true,
      ]);
      expect(JSON.stringify(res.body.curriculum)).not.toMatch(
        /videoUrl|content/,
      );
      expect(res.body.viewer).toEqual({
        canManage: false,
        enrolled: false,
        progressPercent: null,
        viaSubscription: false,
        subscriptionExpired: false,
        inWishlist: false,
      });
    });

    it('free previews are open, other lessons need enrollment', async () => {
      const preview = await http()
        .get(`${API}/lessons/${freeLessonId}`)
        .expect(200);
      expect(preview.body.videoUrl).toBeDefined();
      expect(preview.body.navigation).toEqual({
        previousLessonId: null,
        nextLessonId: articleLessonId,
      });
      expect(preview.body.progress).toBeNull();

      await http().get(`${API}/lessons/${articleLessonId}`).expect(403);
      await http()
        .get(`${API}/lessons/${articleLessonId}`)
        .set(as('student'))
        .expect(403);
      await http()
        .get(`${API}/lessons/${articleLessonId}`)
        .set(as('teacher'))
        .expect(200);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Enrollment & progress', () => {
    it('enrolls in a free course and updates the student count', async () => {
      await http()
        .post(`${API}/enrollments`)
        .set(as('teacher'))
        .send({ courseId })
        .expect(400); // own course
      await http()
        .post(`${API}/enrollments`)
        .set(as('student'))
        .send({ courseId })
        .expect(201);
      await http()
        .post(`${API}/enrollments`)
        .set(as('student'))
        .send({ courseId })
        .expect(409);

      const course = await http()
        .get(`${API}/courses/${courseId}`)
        .set(as('student'));
      expect(course.body.studentsCount).toBe(1);
      expect(course.body.viewer).toMatchObject({
        enrolled: true,
        progressPercent: 0,
      });
      expect(await notificationTitles('teacher')).toContain('New student');
    });

    it('opening a lesson records "continue learning"', async () => {
      const res = await http()
        .get(`${API}/lessons/${articleLessonId}`)
        .set(as('student'))
        .expect(200);
      expect(res.body.progress).toEqual({
        completed: false,
        completedAt: null,
        lastPositionSeconds: 0,
      });
      const mine = await http()
        .get(`${API}/enrollments/me`)
        .set(as('student'))
        .expect(200);
      expect(mine.body.data[0]).toMatchObject({
        lastLessonId: articleLessonId,
        course: { id: courseId, slug: courseSlug },
      });
    });

    it('saves the video position', async () => {
      await http()
        .put(`${API}/lessons/${freeLessonId}/progress`)
        .set(as('student'))
        .send({ positionSeconds: 42 })
        .expect(200);
      const lesson = await http()
        .get(`${API}/lessons/${freeLessonId}`)
        .set(as('student'));
      expect(lesson.body.progress.lastPositionSeconds).toBe(42);

      await http()
        .put(`${API}/lessons/${freeLessonId}/progress`)
        .set(as('student2'))
        .send({ positionSeconds: 5 })
        .expect(403); // not enrolled
    });

    it('computes course progress from completed lessons', async () => {
      const one = await http()
        .post(`${API}/lessons/${freeLessonId}/complete`)
        .set(as('student'))
        .expect(200);
      expect(one.body).toMatchObject({
        progressPercent: 33,
        completedLessonsCount: 1,
        lessonsCount: 3,
        completed: false,
      });

      await http()
        .post(`${API}/lessons/${articleLessonId}/complete`)
        .set(as('student'));
      const done = await http()
        .post(`${API}/lessons/${draftVideoLessonId}/complete`)
        .set(as('student'))
        .expect(200);
      expect(done.body).toMatchObject({
        progressPercent: 100,
        completed: true,
      });
      expect(done.body.completedAt).toBeTruthy();
      expect(await notificationTitles('student')).toContain(
        'Course completed 🎉',
      );
    });

    it('completion is sticky when a lesson is un-completed', async () => {
      const res = await http()
        .delete(`${API}/lessons/${draftVideoLessonId}/complete`)
        .set(as('student'))
        .expect(200);
      expect(res.body).toMatchObject({ progressPercent: 66, completed: true });
    });

    it('a new lesson notifies students and re-computes their progress', async () => {
      await http()
        .post(`${API}/sections/${deepSectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Bonus')
        .field('type', 'article')
        .field('content', 'Extra material')
        .expect(201);

      expect(await notificationTitles('student')).toContain(
        'New lesson available',
      );
      const progress = await http()
        .get(`${API}/courses/${courseId}/progress`)
        .set(as('student'))
        .expect(200);
      expect(progress.body).toMatchObject({
        lessonsCount: 4,
        completedLessonsCount: 2,
        progressPercent: 50,
      });
      await http()
        .get(`${API}/courses/${courseId}/progress`)
        .set(as('student2'))
        .expect(403);
    });

    it('the instructor sees each student’s progress', async () => {
      const res = await http()
        .get(`${API}/enrollments/course/${courseId}`)
        .set(as('teacher'))
        .expect(200);
      expect(res.body.data[0]).toMatchObject({ progressPercent: 50 });
      await http()
        .get(`${API}/enrollments/course/${courseId}`)
        .set(as('teacher2'))
        .expect(403);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Resources', () => {
    it('owners attach files; enrolled students see them on the lesson', async () => {
      await http()
        .post(`${API}/lessons/${articleLessonId}/resources`)
        .set(as('teacher'))
        .attach('file', Buffer.from('<svg/>'), {
          filename: 'x.svg',
          contentType: 'image/svg+xml',
        })
        .expect(400);
      const added = await http()
        .post(`${API}/lessons/${articleLessonId}/resources`)
        .set(as('teacher'))
        .attach('file', Buffer.from('%PDF-1.4'), {
          filename: 'cheatsheet.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
      expect(added.body).toEqual([
        expect.objectContaining({ originalName: 'cheatsheet.pdf' }),
      ]);

      const lesson = await http()
        .get(`${API}/lessons/${articleLessonId}`)
        .set(as('student'));
      expect(lesson.body.resources).toHaveLength(1);

      await http()
        .delete(
          `${API}/lessons/${articleLessonId}/resources/${added.body[0].id}`,
        )
        .set(as('teacher2'))
        .expect(403);
      await http()
        .delete(
          `${API}/lessons/${articleLessonId}/resources/${added.body[0].id}`,
        )
        .set(as('teacher'))
        .expect(200);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Reviews & rating stats', () => {
    let reviewId: string;

    it('keeps the course rating in sync', async () => {
      await http()
        .post(`${API}/reviews`)
        .set(as('student2'))
        .send({ courseId, rating: 1 })
        .expect(403); // not enrolled
      reviewId = (
        await http()
          .post(`${API}/reviews`)
          .set(as('student'))
          .send({ courseId, rating: 5, comment: 'Great' })
          .expect(201)
      ).body.id;
      let course = await http().get(`${API}/courses/${courseId}`);
      expect(course.body).toMatchObject({ ratingAverage: 5, ratingCount: 1 });

      await http()
        .patch(`${API}/reviews/${reviewId}`)
        .set(as('student'))
        .send({ rating: 3 })
        .expect(200);
      course = await http().get(`${API}/courses/${courseId}`);
      expect(course.body.ratingAverage).toBe(3);

      const filtered = await http()
        .get(`${API}/courses?minRating=4`)
        .expect(200);
      expect(filtered.body.meta.total).toBe(0);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Archive, restore, delete', () => {
    it('archived courses leave the catalog but stay available to students', async () => {
      await http()
        .post(`${API}/courses/${courseId}/archive`)
        .set(as('teacher2'))
        .expect(403);
      await http()
        .post(`${API}/courses/${courseId}/archive`)
        .set(as('teacher'))
        .expect(200);

      const catalog = await http().get(`${API}/courses`).expect(200);
      expect(catalog.body.meta.total).toBe(0);

      await http()
        .get(`${API}/courses/${courseId}`)
        .set(as('student'))
        .expect(200);
      await http()
        .get(`${API}/lessons/${articleLessonId}`)
        .set(as('student'))
        .expect(200);
      await http()
        .get(`${API}/courses/${courseId}`)
        .set(as('student2'))
        .expect(404);
      await http()
        .post(`${API}/enrollments`)
        .set(as('student2'))
        .send({ courseId })
        .expect(404);

      await http()
        .post(`${API}/courses/${courseId}/restore`)
        .set(as('teacher'))
        .expect(200);
      expect((await http().get(`${API}/courses`)).body.meta.total).toBe(1);
    });

    it('paid courses cannot be self-enrolled yet (checkout required)', async () => {
      await http()
        .patch(`${API}/courses/${courseId}`)
        .set(as('teacher'))
        .send({ price: 499.99 })
        .expect(200);
      const res = await http()
        .post(`${API}/enrollments`)
        .set(as('student2'))
        .send({ courseId })
        .expect(402);
      expect(res.body.error).toBe('Payment Required');
    });

    it('owners cannot delete a course with students; admins can', async () => {
      await http()
        .delete(`${API}/courses/${courseId}`)
        .set(as('teacher'))
        .expect(409);
      ctx.uploads.destroyed = [];
      await http()
        .delete(`${API}/courses/${courseId}`)
        .set(as('admin'))
        .expect(200);
      // Soft delete: gone everywhere, files kept while it can be recovered
      await http().get(`${API}/lessons/${freeLessonId}`).expect(404);
      await http().get(`${API}/courses/${courseId}`).expect(404);
      expect(
        (await http().get(`${API}/enrollments/me`).set(as('student'))).body
          .data,
      ).toEqual([]);
      expect(ctx.uploads.destroyed).toEqual([]);
    });

    it('admins can recover a deleted course, with its students', async () => {
      await http()
        .get(`${API}/admin/deleted-courses`)
        .set(as('teacher'))
        .expect(403);
      const trash = await http()
        .get(`${API}/admin/deleted-courses`)
        .set(as('admin'))
        .expect(200);
      expect(trash.body.data).toEqual([
        expect.objectContaining({
          id: courseId,
          deletedAt: expect.any(String),
        }),
      ]);
      await http()
        .post(`${API}/admin/deleted-courses/${courseId}/recover`)
        .set(as('admin'))
        .expect(200);
      await http()
        .get(`${API}/lessons/${freeLessonId}`)
        .set(as('student'))
        .expect(200);
      await http()
        .post(`${API}/admin/deleted-courses/${courseId}/recover`)
        .set(as('admin'))
        .expect(404);
    });

    it('deleted courses are purged for good after the retention period, files included', async () => {
      await http()
        .delete(`${API}/courses/${courseId}`)
        .set(as('admin'))
        .expect(200);
      const courses = ctx.app.get(CourseService);
      expect(await courses.purgeDeleted()).toBe(0); // still within 30 days
      expect(await courses.purgeDeleted(0)).toBe(1);
      expect(ctx.uploads.destroyed).toHaveLength(2); // both lesson videos
      await http()
        .post(`${API}/admin/deleted-courses/${courseId}/recover`)
        .set(as('admin'))
        .expect(404);
    });
  });
});
