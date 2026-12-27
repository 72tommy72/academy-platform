/**
 * Platform, authentication and user management.
 *   createdb lms_test && npm run test:e2e
 */
import {
  API,
  createTestApp,
  PASSWORD,
  SECRET_FIELDS,
  TestContext,
} from './utils/test-app';
import { Role } from '../src/common/enums/role.enum';

describe('Platform & auth (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  // ---------------------------------------------------------------------------
  describe('Platform', () => {
    it('GET /health reports the database status', async () => {
      const res = await ctx.http.get(`${API}/health`).expect(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.info.database.status).toBe('up');
    });

    it('serves the OpenAPI document', async () => {
      const res = await ctx.http.get('/docs/json').expect(200);
      expect(res.body.openapi).toMatch(/^3\./);
      expect(Object.keys(res.body.paths as Record<string, unknown>)).toEqual(
        expect.arrayContaining([`${API}/auth/login`, `${API}/courses`]),
      );
    });

    it('echoes / generates a request id', async () => {
      const own = await ctx.http
        .get(`${API}/health`)
        .set('X-Request-Id', 'abc-123');
      expect(own.headers['x-request-id']).toBe('abc-123');
      const generated = await ctx.http.get(`${API}/health`);
      expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('returns every error in the same shape', async () => {
      const res = await ctx.http
        .get(`${API}/users/me`)
        .set('X-Request-Id', 'trace-me')
        .expect(401);
      expect(res.body).toEqual({
        statusCode: 401,
        error: 'Unauthorized',
        message: expect.any(String),
        path: `${API}/users/me`,
        timestamp: expect.any(String),
        requestId: 'trace-me',
      });
      const notFound = await ctx.http.get(`${API}/nope`).expect(404);
      expect(notFound.body.error).toBe('Not Found');
    });

    it('validation errors list every problem', async () => {
      const res = await ctx.http
        .post(`${API}/auth/register`)
        .send({ email: 'bad', password: 'x', extra: 1 })
        .expect(400);
      expect(Array.isArray(res.body.message)).toBe(true);
      expect(res.body.message.join(' ')).toMatch(/userName/);
      expect(res.body.message.join(' ')).toMatch(/extra should not exist/);
    });

    it('rejects malformed JSON with 400', async () => {
      await ctx.http
        .post(`${API}/auth/login`)
        .set('Content-Type', 'application/json')
        .send('{"email":')
        .expect(400);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Auth', () => {
    const email = 'alice@test.com';

    it('registers without leaking the activation token', async () => {
      const res = await ctx.http
        .post(`${API}/auth/register`)
        .send({
          userName: 'alice',
          email: 'ALICE@test.com',
          password: PASSWORD,
        })
        .expect(201);
      expect(JSON.stringify(res.body)).not.toMatch(/token/i);
      expect(ctx.mail.activation.get(email)).toHaveLength(64); // email normalised to lowercase
    });

    it('rejects weak passwords, unknown fields and self-assigned admin role', async () => {
      await ctx.http
        .post(`${API}/auth/register`)
        .send({ userName: 'bob', email: 'b@t.com', password: 'short' })
        .expect(400);
      await ctx.http
        .post(`${API}/auth/register`)
        .send({
          userName: 'bob',
          email: 'b@t.com',
          password: PASSWORD,
          isAdmin: true,
        })
        .expect(400);
      await ctx.http
        .post(`${API}/auth/register`)
        .send({
          userName: 'bob',
          email: 'b@t.com',
          password: PASSWORD,
          role: 'admin',
        })
        .expect(400);
    });

    it('rejects duplicate emails with 409', async () => {
      await ctx.http
        .post(`${API}/auth/register`)
        .send({ userName: 'alice2', email, password: PASSWORD })
        .expect(409);
    });

    it('blocks login until the email is verified', async () => {
      await ctx.http
        .post(`${API}/auth/login`)
        .send({ email, password: PASSWORD })
        .expect(403);
    });

    it('does not reveal whether an email exists on login', async () => {
      const a = await ctx.http
        .post(`${API}/auth/login`)
        .send({ email: 'nobody@test.com', password: PASSWORD })
        .expect(401);
      const b = await ctx.http
        .post(`${API}/auth/login`)
        .send({ email, password: 'Wrong1234' })
        .expect(401);
      expect(a.body.message).toEqual(b.body.message);
    });

    it('activates the account, then logs in', async () => {
      await ctx.http
        .patch(`${API}/auth/activate/${'0'.repeat(64)}`)
        .expect(400);
      await ctx.http
        .patch(`${API}/auth/activate/${ctx.mail.activation.get(email)}`)
        .expect(200);
      // one-time link
      await ctx.http
        .patch(`${API}/auth/activate/${ctx.mail.activation.get(email)}`)
        .expect(400);

      const res = await ctx.http
        .post(`${API}/auth/login`)
        .send({ email, password: PASSWORD })
        .expect(200);
      expect(res.body.accessToken).toBeDefined();
      expect(res.body.refreshToken).toBeDefined();
      expect(res.body.user).toMatchObject({ email, role: 'student' });
      expect(JSON.stringify(res.body)).not.toMatch(SECRET_FIELDS);
      ctx.sessions.alice = { ...res.body, id: res.body.user.id };
    });

    it('protects routes by default', async () => {
      await ctx.http.get(`${API}/users/me`).expect(401);
      await ctx.http
        .get(`${API}/users/me`)
        .set('Authorization', 'Bearer garbage')
        .expect(401);
      const me = await ctx.http
        .get(`${API}/users/me`)
        .set(ctx.auth('alice'))
        .expect(200);
      expect(me.body.email).toBe(email);
      expect(JSON.stringify(me.body)).not.toMatch(SECRET_FIELDS);
    });

    it('rotates refresh tokens and signs the device out on reuse', async () => {
      const first = ctx.sessions.alice.refreshToken;
      const rotated = await ctx.http
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: first })
        .expect(200);
      expect(rotated.body.refreshToken).not.toEqual(first);

      // Replaying the old token (after the 30 s grace for a second tab)
      // = theft signal -> that session is revoked
      await ctx.db.query(
        `UPDATE auth_sessions SET "rotatedAt" = now() - interval '1 minute' WHERE id = $1`,
        [rotated.body.sessionId],
      );
      await ctx.http
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: first })
        .expect(401);
      await ctx.http
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: rotated.body.refreshToken })
        .expect(401);
      await ctx.http
        .get(`${API}/users/me`)
        .set('Authorization', `Bearer ${rotated.body.accessToken}`)
        .expect(401);

      const again = await ctx.http
        .post(`${API}/auth/login`)
        .send({ email, password: PASSWORD })
        .expect(200);
      ctx.sessions.alice = { ...again.body, id: again.body.user.id };
    });

    it('logout invalidates the access token immediately', async () => {
      const session = await ctx.http
        .post(`${API}/auth/login`)
        .send({ email, password: PASSWORD })
        .expect(200);
      const header = { Authorization: `Bearer ${session.body.accessToken}` };
      await ctx.http.post(`${API}/auth/logout`).set(header).expect(200);
      await ctx.http.get(`${API}/users/me`).set(header).expect(401);

      const again = await ctx.http
        .post(`${API}/auth/login`)
        .send({ email, password: PASSWORD })
        .expect(200);
      ctx.sessions.alice = { ...again.body, id: again.body.user.id };
    });

    it('forgot-password answers the same for unknown emails and never returns the code', async () => {
      const unknown = await ctx.http
        .post(`${API}/auth/forgot-password`)
        .send({ email: 'ghost@test.com' })
        .expect(200);
      const known = await ctx.http
        .post(`${API}/auth/forgot-password`)
        .send({ email })
        .expect(200);
      expect(unknown.body).toEqual(known.body);
      expect(JSON.stringify(known.body)).not.toMatch(/\d{6}/);
      expect(ctx.mail.resetCodes.get(email)).toMatch(/^\d{6}$/);
    });

    it('burns the reset code after 5 wrong attempts', async () => {
      const real = ctx.mail.resetCodes.get(email)!;
      const wrong = real === '000000' ? '111111' : '000000';
      const body = {
        email,
        newPassword: 'NewPassw0rd',
        confirmPassword: 'NewPassw0rd',
      };
      for (let i = 0; i < 5; i++) {
        await ctx.http
          .patch(`${API}/auth/reset-password`)
          .send({ ...body, code: wrong })
          .expect(400);
      }
      await ctx.http
        .patch(`${API}/auth/reset-password`)
        .send({ ...body, code: real })
        .expect(400);
    });

    it('resets the password with a fresh code and revokes old sessions', async () => {
      await ctx.http
        .post(`${API}/auth/forgot-password`)
        .send({ email })
        .expect(200);
      const code = ctx.mail.resetCodes.get(email)!;
      await ctx.http
        .patch(`${API}/auth/reset-password`)
        .send({
          email,
          code,
          newPassword: 'NewPassw0rd',
          confirmPassword: 'NewPassw0rd',
        })
        .expect(200);

      await ctx.http.get(`${API}/users/me`).set(ctx.auth('alice')).expect(401);
      await ctx.http
        .post(`${API}/auth/login`)
        .send({ email, password: PASSWORD })
        .expect(401);
      const res = await ctx.http
        .post(`${API}/auth/login`)
        .send({ email, password: 'NewPassw0rd' })
        .expect(200);
      ctx.sessions.alice = { ...res.body, id: res.body.user.id };
    });

    it('change-password needs the current password and returns fresh tokens', async () => {
      await ctx.http
        .patch(`${API}/auth/change-password`)
        .set(ctx.auth('alice'))
        .send({
          currentPassword: 'nope',
          newPassword: PASSWORD,
          confirmPassword: PASSWORD,
        })
        .expect(400);
      const res = await ctx.http
        .patch(`${API}/auth/change-password`)
        .set(ctx.auth('alice'))
        .send({
          currentPassword: 'NewPassw0rd',
          newPassword: PASSWORD,
          confirmPassword: PASSWORD,
        })
        .expect(200);
      await ctx.http.get(`${API}/users/me`).set(ctx.auth('alice')).expect(401); // old token dead
      ctx.sessions.alice = { ...res.body, id: res.body.user.id };
      await ctx.http.get(`${API}/users/me`).set(ctx.auth('alice')).expect(200);
    });
  });

  // ---------------------------------------------------------------------------
  describe('Users & roles', () => {
    beforeAll(async () => {
      await ctx.signUp('teacher', Role.INSTRUCTOR);
      await ctx.signUp('teacher2', Role.INSTRUCTOR);
      await ctx.signUp('student');
      await ctx.createAdmin('admin');
    });

    it('only admins can list users (paginated, no secrets)', async () => {
      await ctx.http.get(`${API}/users`).set(ctx.auth('student')).expect(403);
      const res = await ctx.http
        .get(`${API}/users?limit=2`)
        .set(ctx.auth('admin'))
        .expect(200);
      expect(res.body.meta).toMatchObject({ page: 1, limit: 2 });
      expect(res.body.data).toHaveLength(2);
      expect(JSON.stringify(res.body)).not.toMatch(SECRET_FIELDS);
    });

    it('updates own profile and validates input', async () => {
      await ctx.http
        .patch(`${API}/users/me`)
        .set(ctx.auth('student'))
        .send({ phone: 'abc' })
        .expect(400);
      const res = await ctx.http
        .patch(`${API}/users/me`)
        .set(ctx.auth('student'))
        .send({ phone: '+201001234567', bio: 'Learning NestJS' })
        .expect(200);
      expect(res.body).toMatchObject({
        phone: '+201001234567',
        bio: 'Learning NestJS',
      });
    });

    it('validates role changes and invalidates the old token', async () => {
      await ctx.http
        .patch(`${API}/users/${ctx.sessions.alice.id}/role`)
        .set(ctx.auth('admin'))
        .send({ role: 'superuser' })
        .expect(400);
      await ctx.http
        .patch(`${API}/users/${ctx.sessions.admin.id}/role`)
        .set(ctx.auth('admin'))
        .send({ role: 'student' })
        .expect(400);
      await ctx.http
        .patch(`${API}/users/not-a-uuid/role`)
        .set(ctx.auth('admin'))
        .send({ role: 'student' })
        .expect(400);
      await ctx.http
        .patch(`${API}/users/${ctx.sessions.alice.id}/role`)
        .set(ctx.auth('admin'))
        .send({ role: 'instructor' })
        .expect(200);
      await ctx.http.get(`${API}/users/me`).set(ctx.auth('alice')).expect(401);
    });
  });
});
