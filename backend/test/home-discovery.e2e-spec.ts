/**
 * The home screen (banners and featured courses chosen by admins, then
 * popular / new / top-rated), course promo videos and related courses.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';

interface Card {
  id: string;
  title: string;
  relatedBecause?: string;
}

describe('Home, promo videos and related courses (e2e)', () => {
  let ctx: TestContext;
  let categoryId: string;
  let otherCategoryId: string;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const home = async (lang = 'en') =>
    (await http().get(`${API}/home?lang=${lang}`).expect(200)).body as {
      banners: { title: string; linkType: string; linkTarget: string }[];
      featured: Card[];
      popular: Card[];
      newest: Card[];
      topRated: Card[];
      categories: { id: string; coursesCount: number }[];
    };

  async function course(
    title: string,
    { publish = true, category = categoryId } = {},
  ) {
    const id = (
      await http()
        .post(`${API}/courses`)
        .set(as('teacher'))
        .send({ title, description: DESCRIPTION, categoryId: category })
        .expect(201)
    ).body.id as string;
    const section = await http()
      .post(`${API}/courses/${id}/sections`)
      .set(as('teacher'))
      .send({ title: 'Content' })
      .expect(201);
    const article = await http()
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
    return {
      id,
      sectionId: section.body.id as string,
      articleId: article.body.id as string,
    };
  }

  const enroll = (who: string, courseId: string) =>
    http()
      .post(`${API}/enrollments`)
      .set(as(who))
      .send({ courseId })
      .expect(201);

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    for (const who of ['sam', 'sue', 'sid']) await ctx.signUp(who);
    await ctx.createAdmin('admin');
    categoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Web' })
        .expect(201)
    ).body.id;
    otherCategoryId = (
      await http()
        .post(`${API}/categories`)
        .set(as('admin'))
        .send({ name: 'Empty' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  describe('Home', () => {
    let a: string;
    let b: string;
    let draft: string;

    beforeAll(async () => {
      a = (await course('Alpha')).id;
      b = (await course('Beta')).id;
      draft = (await course('Draft', { publish: false })).id;
      await enroll('sam', b);
    });

    it('is one call with the catalog rows, before anything is curated', async () => {
      const body = await home();
      expect(body.banners).toEqual([]);
      expect(body.featured).toEqual([]);
      expect(body.popular.map((c) => c.title)).toEqual(['Beta', 'Alpha']);
      expect(body.newest.map((c) => c.title)).toEqual(['Beta', 'Alpha']);
      expect(body.topRated).toHaveLength(2);
      // Only categories with published courses
      expect(body.categories).toEqual([
        expect.objectContaining({ id: categoryId, coursesCount: 2 }),
      ]);
      expect(
        body.categories.find((c) => c.id === otherCategoryId),
      ).toBeUndefined();
    });

    it('shows the banners admins schedule, in order and language', async () => {
      const banner = (body: object) =>
        http()
          .post(`${API}/admin/banners`)
          .set(as('admin'))
          .send({
            title: 'Back to school',
            imageUrl: 'https://cdn.test/banner.png',
            ...body,
          });
      await banner({ linkType: 'course', linkTarget: draft }).expect(400);
      await banner({ linkType: 'url', linkTarget: 'http://x.test' }).expect(
        400,
      );
      await banner({ imageUrl: 'http://cdn.test/banner.png' }).expect(400);
      await http()
        .post(`${API}/admin/banners`)
        .set(as('teacher'))
        .send({ title: 'Mine', imageUrl: 'https://cdn.test/b.png' })
        .expect(403);

      await banner({
        title: 'Second',
        position: 2,
        linkType: 'subscription',
      }).expect(201);
      const first = await banner({
        title: 'First',
        position: 1,
        linkType: 'course',
        linkTarget: a,
      }).expect(201);
      await banner({ title: 'Arabic only', position: 3, locale: 'ar' }).expect(
        201,
      );
      await banner({
        title: 'Next week',
        startsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      }).expect(201);
      await banner({ title: 'Switched off', isActive: false }).expect(201);
      await banner({
        title: 'Bad window',
        startsAt: '2030-01-02T00:00:00Z',
        endsAt: '2030-01-01T00:00:00Z',
      }).expect(400);

      expect((await home()).banners).toEqual([
        {
          id: first.body.id,
          title: 'First',
          subtitle: null,
          imageUrl: 'https://cdn.test/banner.png',
          linkType: 'course',
          linkTarget: a,
        },
        expect.objectContaining({ title: 'Second', linkTarget: null }),
      ]);
      expect((await home('ar')).banners.map((b) => b.title)).toEqual([
        'First',
        'Second',
        'Arabic only',
      ]);

      // Changes show at once (the cached home is invalidated)
      await http()
        .patch(`${API}/admin/banners/${first.body.id}`)
        .set(as('admin'))
        .send({ isActive: false })
        .expect(200);
      expect((await home()).banners.map((b) => b.title)).toEqual(['Second']);
      await http()
        .delete(`${API}/admin/banners/${first.body.id}`)
        .set(as('admin'))
        .expect(200);
      await http()
        .delete(`${API}/admin/banners/${first.body.id}`)
        .set(as('admin'))
        .expect(404);
    });

    it('shows the featured courses in the admins’ order, published ones only', async () => {
      await http()
        .put(`${API}/admin/featured-courses`)
        .set(as('admin'))
        .send({ courseIds: [a, draft] })
        .expect(400);
      await http()
        .put(`${API}/admin/featured-courses`)
        .set(as('teacher'))
        .send({ courseIds: [a] })
        .expect(403);
      await http()
        .put(`${API}/admin/featured-courses`)
        .set(as('admin'))
        .send({ courseIds: [b, a] })
        .expect(200);
      expect((await home()).featured.map((c) => c.title)).toEqual([
        'Beta',
        'Alpha',
      ]);

      await http()
        .post(`${API}/courses/${a}/archive`)
        .set(as('teacher'))
        .expect(200);
      expect((await home()).featured.map((c) => c.title)).toEqual(['Beta']);
      const admin = await http()
        .get(`${API}/admin/home`)
        .set(as('admin'))
        .expect(200);
      expect(
        admin.body.featured.map((f: { courseId: string; shown: boolean }) => [
          f.courseId,
          f.shown,
        ]),
      ).toEqual([
        [b, true],
        [a, false],
      ]);
      expect(admin.body.banners.length).toBeGreaterThanOrEqual(4);
      await http()
        .post(`${API}/courses/${a}/restore`)
        .set(as('teacher'))
        .expect(200);
    });
  });

  describe('Promo video', () => {
    it('plays a free-preview video lesson of the course on its page', async () => {
      const c = await course('With a trailer', { publish: false });
      const locked = await http()
        .post(`${API}/sections/${c.sectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Locked video')
        .attach('video', Buffer.from('fake-mp4'), {
          filename: 'locked.mp4',
          contentType: 'video/mp4',
        })
        .expect(201);
      const trailer = await http()
        .post(`${API}/sections/${c.sectionId}/lessons`)
        .set(as('teacher'))
        .field('title', 'Trailer')
        .field('isFreePreview', 'true')
        .attach('video', Buffer.from('fake-mp4'), {
          filename: 'trailer.mp4',
          contentType: 'video/mp4',
        })
        .expect(201);
      for (const bad of [c.articleId, locked.body.id]) {
        const res = await http()
          .patch(`${API}/courses/${c.id}`)
          .set(as('teacher'))
          .send({ promoLessonId: bad })
          .expect(400);
        expect(res.body.message).toBe(
          'The promo video must be a free-preview video lesson of this course',
        );
      }
      await http()
        .patch(`${API}/courses/${c.id}`)
        .set(as('teacher'))
        .send({ promoLessonId: trailer.body.id })
        .expect(200);
      await http()
        .post(`${API}/courses/${c.id}/submit`)
        .set(as('teacher'))
        .expect(200);
      await http()
        .post(`${API}/courses/${c.id}/approve`)
        .set(as('admin'))
        .expect(200);

      const page = await http().get(`${API}/courses/${c.id}`).expect(200);
      expect(page.body.promo).toEqual({
        lessonId: trailer.body.id,
        title: 'Trailer',
        durationSeconds: 120,
      });
      // Anyone can play it (free preview)
      const lesson = await http()
        .get(`${API}/lessons/${trailer.body.id}`)
        .expect(200);
      expect(lesson.body.videoUrl).toEqual(expect.any(String));

      // No longer a free preview: no promo
      await http()
        .patch(`${API}/lessons/${trailer.body.id}`)
        .set(as('teacher'))
        .send({ isFreePreview: false })
        .expect(200);
      expect(
        (await http().get(`${API}/courses/${c.id}`).expect(200)).body.promo,
      ).toBeNull();
    });
  });

  describe('Related courses', () => {
    it('suggests courses bought together, then popular ones of the category', async () => {
      const x = (await course('X course')).id;
      const y = (await course('Y course')).id;
      const z = (await course('Z course')).id;
      for (const who of ['sam', 'sue', 'sid']) {
        await enroll(who, x);
        await enroll(who, y);
      }
      await enroll('sid', z);

      const related = await http()
        .get(`${API}/courses/${x}/related?limit=20`)
        .expect(200);
      const list = related.body as Card[];
      // Y: 3 of its students took it too. Z and Beta: 1 each, too few to
      // count as "bought together" (that would reveal one person's courses)
      expect(list.map((c) => [c.title, c.relatedBecause])[0]).toEqual([
        'Y course',
        'bought_together',
      ]);
      expect(
        list.filter((c) => c.relatedBecause === 'bought_together'),
      ).toHaveLength(1);
      expect(
        list
          .filter((c) => c.relatedBecause === 'same_category')
          .map((c) => c.title),
      ).toEqual(expect.arrayContaining(['Z course', 'Beta']));
      expect(list.map((c) => c.id)).not.toContain(x);

      // Signed in: without what the viewer already has
      const forSid = await http()
        .get(`${API}/courses/${x}/related?limit=20`)
        .set(as('sid'))
        .expect(200);
      const ids = (forSid.body as Card[]).map((c) => c.id);
      expect(ids).not.toContain(z);
      expect(ids).not.toContain(y);
      expect(ids.length).toBeGreaterThan(0);

      await http().get(`${API}/courses/${x}/related?limit=50`).expect(400);
      await http()
        .get(`${API}/courses/00000000-0000-4000-8000-000000000000/related`)
        .expect(404);
    });
  });
});
