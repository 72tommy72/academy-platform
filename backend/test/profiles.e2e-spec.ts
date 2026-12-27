/**
 * Profile pictures: upload, replace, remove, and where they show up.
 */
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

describe('Profile pictures (e2e)', () => {
  let ctx: TestContext;
  let courseId: string;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const upload = (who: string, contentType = 'image/png', name = 'me.png') =>
    http()
      .post(`${API}/users/me/avatar`)
      .set(as(who))
      .attach('image', PNG, { filename: name, contentType });

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.createAdmin('admin');
    const category = await http()
      .post(`${API}/categories`)
      .set(as('admin'))
      .send({ name: 'Profiles' })
      .expect(201);
    const course = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({
        title: 'Faces course',
        description: DESCRIPTION,
        categoryId: category.body.id,
        price: 0,
      })
      .expect(201);
    courseId = course.body.id;
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  it('sets a picture, replaces it and removes the old file', async () => {
    const first = await upload('teacher').expect(200);
    expect(first.body.avatar).toMatch(
      /^https:\/\/cdn\.test\/.+\/images\/avatars\//,
    );
    expect(first.body).toHaveProperty('avatarVariants');
    expect(first.body).not.toHaveProperty('avatarPublicId');
    const [row] = await ctx.db.query<{ avatarPublicId: string }[]>(
      `SELECT "avatarPublicId" FROM users WHERE email = 'teacher@test.com'`,
    );

    const second = await upload('teacher').expect(200);
    expect(second.body.avatar).not.toBe(first.body.avatar);
    expect(ctx.uploads.destroyed).toContain(row.avatarPublicId);

    const me = await http()
      .get(`${API}/users/me`)
      .set(as('teacher'))
      .expect(200);
    expect(me.body.avatar).toBe(second.body.avatar);
  });

  it('only takes images', async () => {
    await upload('student', 'application/pdf', 'cv.pdf').expect(400);
    const missing = await http()
      .post(`${API}/users/me/avatar`)
      .set(as('student'))
      .expect(400);
    expect(missing.body.message).toBe(
      'An image is required (field name: "image")',
    );
  });

  it('shows the instructor picture on their course and public profile', async () => {
    const course = await http()
      .get(`${API}/courses/${courseId}`)
      .set(as('teacher'))
      .expect(200);
    const me = await http()
      .get(`${API}/users/me`)
      .set(as('teacher'))
      .expect(200);
    expect(course.body.teacher).toMatchObject({
      id: ctx.sessions.teacher.id,
      avatar: me.body.avatar,
    });
    expect(course.body.teacher).not.toHaveProperty('avatarPublicId');
    const profile = await http()
      .get(`${API}/instructors/${ctx.sessions.teacher.id}`)
      .expect(200);
    expect(profile.body.avatar).toBe(me.body.avatar);
  });

  it('removes the picture', async () => {
    const [row] = await ctx.db.query<{ avatarPublicId: string }[]>(
      `SELECT "avatarPublicId" FROM users WHERE email = 'teacher@test.com'`,
    );
    const res = await http()
      .delete(`${API}/users/me/avatar`)
      .set(as('teacher'))
      .expect(200);
    expect(res.body.avatar).toBeNull();
    expect(res.body.avatarVariants).toBeNull();
    expect(ctx.uploads.destroyed).toContain(row.avatarPublicId);
  });
});
