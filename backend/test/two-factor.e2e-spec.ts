/**
 * Two-factor authentication (TOTP + recovery codes), enforcement for admins,
 * and the httpOnly refresh-token cookie.
 */
import './utils/admins-require-2fa';
import { AddressInfo } from 'net';
import { io } from 'socket.io-client';
import { totp } from '../src/modules/auth/two-factor/totp';
import {
  API,
  createTestApp,
  PASSWORD,
  SECRET_FIELDS,
  TestContext,
} from './utils/test-app';

describe('Two-factor authentication & refresh cookie (e2e)', () => {
  let ctx: TestContext;
  let secret: string;
  let recoveryCodes: string[];
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  /**
   * A code works once per 30-second step: move the clock (only Date is faked,
   * the app runs in this process) to the next step and take its code.
   */
  const tick = () => jest.setSystemTime(Date.now() + 30_000);
  const nextCode = (seed = secret) => {
    tick();
    return totp(seed);
  };

  const login = (who: string, password = PASSWORD) =>
    http()
      .post(`${API}/auth/login`)
      .send({ email: `${who}@test.com`, password })
      .expect(200);

  beforeAll(async () => {
    jest.useFakeTimers({
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
    ctx = await createTestApp();
    await ctx.app.listen(0); // real port for the Socket.IO check
    await ctx.signUp('sara');
    await ctx.signUp('cookie');
  });

  afterAll(async () => {
    delete process.env.TWO_FACTOR_REQUIRED_ROLES;
    jest.useRealTimers();
    await ctx?.app.close();
  });

  describe('Setup', () => {
    it('needs the password, so a stolen access token is not enough', async () => {
      for (const body of [{}, { password: 'wrong-password' }]) {
        const res = await http()
          .post(`${API}/auth/2fa/setup`)
          .set(as('sara'))
          .send(body)
          .expect(403);
        expect(res.body.message).toBe('Wrong password');
      }
    });

    it('asks accounts without a password (Google / GitHub) to set one first', async () => {
      await ctx.signUp('oauthonly');
      await ctx.db.query(
        `UPDATE users SET password = NULL WHERE email = 'oauthonly@test.com'`,
      );
      const res = await http()
        .post(`${API}/auth/2fa/setup`)
        .set(as('oauthonly'))
        .send({})
        .expect(403);
      expect(res.body.message).toBe(
        'Set a password first (POST /auth/forgot-password), then turn on two-factor authentication',
      );
    });

    it('gives a secret, an otpauth URL and a QR code', async () => {
      const res = await http()
        .post(`${API}/auth/2fa/setup`)
        .set(as('sara'))
        .send({ password: PASSWORD })
        .expect(201);
      expect(res.body.secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(res.body.otpauthUrl).toBe(
        `otpauth://totp/Online%20Learning%20Platform%3Asara%40test.com?secret=${res.body.secret}&issuer=Online+Learning+Platform&algorithm=SHA1&digits=6&period=30`,
      );
      expect(res.body.qrCode).toMatch(/^data:image\/png;base64,/);
      secret = res.body.secret;

      // Stored encrypted, never returned
      const [row] = await ctx.db.query<{ twoFactorSecret: string }[]>(
        `SELECT "twoFactorSecret" FROM users WHERE email = 'sara@test.com'`,
      );
      expect(row.twoFactorSecret).toMatch(/^v1\./);
      expect(row.twoFactorSecret).not.toContain(secret);
    });

    it('turns on with a first valid code, ending the other sessions', async () => {
      await http()
        .post(`${API}/auth/2fa/enable`)
        .set(as('sara'))
        .send({ code: nextCode() })
        .expect(403); // no password
      await http()
        .post(`${API}/auth/2fa/enable`)
        .set(as('sara'))
        .send({ code: '000000', password: PASSWORD })
        .expect(400);

      const oldSession = as('sara');
      const res = await http()
        .post(`${API}/auth/2fa/enable`)
        .set(oldSession)
        .send({ code: nextCode(), password: PASSWORD })
        .expect(200);
      recoveryCodes = res.body.recoveryCodes;
      expect(recoveryCodes).toHaveLength(10);
      expect(recoveryCodes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
      expect(res.body.accessToken).toEqual(expect.any(String));

      await http().get(`${API}/users/me`).set(oldSession).expect(401);
      const me = await http()
        .get(`${API}/users/me`)
        .set('Authorization', `Bearer ${res.body.accessToken}`)
        .expect(200);
      expect(me.body.twoFactorEnabledAt).toEqual(expect.any(String));
      expect(JSON.stringify(me.body)).not.toMatch(SECRET_FIELDS);
      expect((await ctx.mailsTo('sara@test.com')).at(-1)!.subject).toBe(
        'Two-factor authentication is on',
      );

      await http()
        .post(`${API}/auth/2fa/setup`)
        .set('Authorization', `Bearer ${res.body.accessToken}`)
        .send({ password: PASSWORD })
        .expect(409);
    });
  });

  describe('Login', () => {
    let challenge: string;

    it('answers a password login with a challenge instead of tokens', async () => {
      const res = await login('sara');
      expect(res.body).toEqual({
        twoFactorRequired: true,
        challengeToken: expect.any(String),
        expiresIn: 300,
      });
      expect(res.headers['set-cookie']).toBeUndefined();
      challenge = res.body.challengeToken;
    });

    it('never accepts the challenge as an access token', async () => {
      await http()
        .get(`${API}/users/me`)
        .set('Authorization', `Bearer ${challenge}`)
        .expect(401);
    });

    it('exchanges the challenge and a code for tokens; a code works once', async () => {
      const code = nextCode();
      const res = await http()
        .post(`${API}/auth/2fa/verify`)
        .send({ challengeToken: challenge, code })
        .expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      ctx.sessions.sara = { ...res.body, id: res.body.user.id };

      const replay = await http()
        .post(`${API}/auth/2fa/verify`)
        .send({
          challengeToken: (await login('sara')).body.challengeToken,
          code,
        })
        .expect(400);
      expect(replay.body.message).toBe('Invalid code');
    });

    it('accepts each recovery code once', async () => {
      const first = (await login('sara')).body.challengeToken;
      await http()
        .post(`${API}/auth/2fa/verify`)
        .send({
          challengeToken: first,
          recoveryCode: recoveryCodes[0].toUpperCase(),
        })
        .expect(200);
      const again = (await login('sara')).body.challengeToken;
      await http()
        .post(`${API}/auth/2fa/verify`)
        .send({ challengeToken: again, recoveryCode: recoveryCodes[0] })
        .expect(400);
    });

    it('refuses a forged or expired challenge', async () => {
      await http()
        .post(`${API}/auth/2fa/verify`)
        .send({
          challengeToken: ctx.sessions.sara.accessToken,
          code: nextCode(),
        })
        .expect(401);
      await http()
        .post(`${API}/auth/2fa/verify`)
        .send({ challengeToken: 'not-a-token', code: '123456' })
        .expect(401);
    });

    it('locks after five wrong codes, even for the right one', async () => {
      await ctx.signUp('brute');
      const setup = await http()
        .post(`${API}/auth/2fa/setup`)
        .set(as('brute'))
        .send({ password: PASSWORD })
        .expect(201);
      const bruteSecret: string = setup.body.secret;
      await http()
        .post(`${API}/auth/2fa/enable`)
        .set(as('brute'))
        .send({ code: nextCode(bruteSecret), password: PASSWORD })
        .expect(200);

      const challengeToken = (await login('brute')).body.challengeToken;
      for (let i = 0; i < 5; i++) {
        await http()
          .post(`${API}/auth/2fa/verify`)
          .send({ challengeToken, code: '000000' })
          .expect(400);
      }
      const locked = await http()
        .post(`${API}/auth/2fa/verify`)
        .send({ challengeToken, code: nextCode(bruteSecret) })
        .expect(429);
      expect(locked.body.message).toBe(
        'Too many wrong codes: try again in 15 minutes',
      );
    });

    it('checks at most five codes, even when they arrive at once', async () => {
      await ctx.signUp('racer');
      const setup = await http()
        .post(`${API}/auth/2fa/setup`)
        .set(as('racer'))
        .send({ password: PASSWORD })
        .expect(201);
      const racerSecret: string = setup.body.secret;
      await http()
        .post(`${API}/auth/2fa/enable`)
        .set(as('racer'))
        .send({ code: nextCode(racerSecret), password: PASSWORD })
        .expect(200);
      const challengeToken = (await login('racer')).body.challengeToken;
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          http()
            .post(`${API}/auth/2fa/verify`)
            .send({ challengeToken, code: '000000' }),
        ),
      );
      const checked = results.filter((r) => r.status === 400).length;
      expect(checked).toBeLessThanOrEqual(5);
      expect(results.filter((r) => r.status === 429).length).toBe(20 - checked);
      const [row] = await ctx.db.query<
        { twoFactorFailedAttempts: number; twoFactorLockedUntil: Date | null }[]
      >(
        `SELECT "twoFactorFailedAttempts", "twoFactorLockedUntil" FROM users WHERE email = 'racer@test.com'`,
      );
      expect(row.twoFactorFailedAttempts).toBe(5);
      expect(row.twoFactorLockedUntil).not.toBeNull();

      // Once the lock is over, one typo doesn't lock again, and a good code works
      await ctx.db.query(
        `UPDATE users SET "twoFactorLockedUntil" = now() - interval '1 second' WHERE email = 'racer@test.com'`,
      );
      await http()
        .post(`${API}/auth/2fa/verify`)
        .send({ challengeToken, code: '000000' })
        .expect(400);
      await http()
        .post(`${API}/auth/2fa/verify`)
        .send({ challengeToken, code: nextCode(racerSecret) })
        .expect(200);
      const [after] = await ctx.db.query<{ twoFactorFailedAttempts: number }[]>(
        `SELECT "twoFactorFailedAttempts" FROM users WHERE email = 'racer@test.com'`,
      );
      expect(after.twoFactorFailedAttempts).toBe(0);
    });

    it('turns off with the password and a code', async () => {
      await http()
        .post(`${API}/auth/2fa/disable`)
        .set(as('sara'))
        .send({ password: 'wrong-password', code: nextCode() })
        .expect(403);
      await http()
        .post(`${API}/auth/2fa/disable`)
        .set(as('sara'))
        .send({ password: PASSWORD, code: nextCode() })
        .expect(200);
      const res = await login('sara');
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect((await ctx.mailsTo('sara@test.com')).at(-1)!.subject).toBe(
        'Two-factor authentication is off',
      );
    });
  });

  describe('Required for admins', () => {
    let adminSecret: string;

    it('lets an admin without 2FA do nothing but set it up', async () => {
      const tokens = await ctx.createAdmin('admin');
      expect(tokens.twoFactorSetupRequired).toBe(true);

      // Not over WebSocket either
      const { port } = (
        ctx.app.getHttpServer() as { address(): AddressInfo }
      ).address();
      const socket = io(`http://127.0.0.1:${port}/realtime`, {
        auth: { token: tokens.accessToken },
        transports: ['websocket'],
        reconnection: false,
      });
      const refusal = await new Promise<{ code?: string }>((resolve) =>
        socket.once('error', resolve),
      );
      expect(refusal.code).toBe('TWO_FACTOR_SETUP_REQUIRED');
      socket.disconnect();

      const blocked = await http()
        .get(`${API}/admin/audit-logs`)
        .set(as('admin'))
        .expect(403);
      expect(blocked.body).toMatchObject({ code: 'TWO_FACTOR_SETUP_REQUIRED' });
      await http().get(`${API}/users/me`).set(as('admin')).expect(200);

      const setup = await http()
        .post(`${API}/auth/2fa/setup`)
        .set(as('admin'))
        .send({ password: PASSWORD })
        .expect(201);
      adminSecret = setup.body.secret;
      const enabled = await http()
        .post(`${API}/auth/2fa/enable`)
        .set(as('admin'))
        .send({ code: nextCode(adminSecret), password: PASSWORD })
        .expect(200);
      expect(enabled.body.twoFactorSetupRequired).toBeUndefined();
      await http()
        .get(`${API}/admin/audit-logs`)
        .set('Authorization', `Bearer ${enabled.body.accessToken}`)
        .expect(200);

      const disable = await http()
        .post(`${API}/auth/2fa/disable`)
        .set('Authorization', `Bearer ${enabled.body.accessToken}`)
        .send({
          password: PASSWORD,
          code: totp(adminSecret, Date.now() + 30_000),
        })
        .expect(403);
      expect(disable.body.message).toBe(
        'Two-factor authentication is required for your role',
      );
    });

    it('lets another admin reset a lost 2FA (never your own)', async () => {
      await ctx.createAdmin('admin2');
      await ctx.db.query(
        `UPDATE users SET "twoFactorEnabledAt" = now() WHERE email = 'admin2@test.com'`,
      );
      const challengeToken = (await login('admin')).body.challengeToken;
      const admin = await http()
        .post(`${API}/auth/2fa/verify`)
        .send({ challengeToken, code: nextCode(adminSecret) })
        .expect(200);
      const bearer = `Bearer ${admin.body.accessToken}`;
      const self = await http()
        .post(`${API}/auth/2fa/reset/${ctx.sessions.admin.id}`)
        .set('Authorization', bearer)
        .expect(403);
      expect(self.body.message).toBe(
        "You can't reset your own two-factor authentication: ask another admin",
      );
      await http()
        .post(`${API}/auth/2fa/reset/${ctx.sessions.racer.id}`)
        .set('Authorization', bearer)
        .expect(200);
      const racer = await login('racer');
      expect(racer.body.accessToken).toEqual(expect.any(String));
      expect((await ctx.mailsTo('racer@test.com')).at(-1)!.subject).toBe(
        'Two-factor authentication is off',
      );
    });

    it('records 2FA changes in the audit log', async () => {
      const challengeToken = (await login('admin')).body.challengeToken;
      const tokens = await http()
        .post(`${API}/auth/2fa/verify`)
        .send({ challengeToken, code: nextCode(adminSecret) })
        .expect(200);
      const logs = await http()
        .get(`${API}/admin/audit-logs?action=user.&limit=100`)
        .set('Authorization', `Bearer ${tokens.body.accessToken}`)
        .expect(200);
      expect(logs.body.data.map((l: { action: string }) => l.action)).toEqual(
        expect.arrayContaining([
          'user.2fa_enabled',
          'user.2fa_disabled',
          'user.2fa_reset',
        ]),
      );
    });
  });

  describe('Refresh cookie', () => {
    const cookieOf = (res: { headers: Record<string, unknown> }) =>
      ((res.headers['set-cookie'] as string[] | undefined) ?? []).find((c) =>
        c.startsWith('lms_refresh='),
      );

    it('sets an httpOnly cookie scoped to /auth, and hides the body token in cookie mode', async () => {
      const res = await http()
        .post(`${API}/auth/login`)
        .set('X-Auth-Mode', 'cookie')
        .send({ email: 'cookie@test.com', password: PASSWORD })
        .expect(200);
      expect(res.body.refreshToken).toBeUndefined();
      expect(res.body.accessToken).toEqual(expect.any(String));
      const cookie = cookieOf(res)!;
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
      expect(cookie).toMatch(/SameSite=Lax/);
      expect(cookie).toMatch(/Max-Age=60\d{4};/);

      // Mobile clients keep getting the token in the body
      const body = await login('cookie');
      expect(body.body.refreshToken).toEqual(expect.any(String));
    });

    it('never sets the cookie for another site (login CSRF)', async () => {
      const res = await http()
        .post(`${API}/auth/login`)
        .set('Origin', 'https://evil.example')
        .type('form')
        .send({ email: 'cookie@test.com', password: PASSWORD })
        .expect(200);
      expect(cookieOf(res)).toBeUndefined();
      const app = await http()
        .post(`${API}/auth/login`)
        .set('Origin', 'http://api.test')
        .send({ email: 'cookie@test.com', password: PASSWORD })
        .expect(200);
      expect(cookieOf(app)).toBeDefined();
    });

    it('never puts a cookie-authenticated refresh token in the body', async () => {
      const first = await login('cookie');
      const cookie = cookieOf(first)!.split(';')[0];
      const res = await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', cookie)
        .set('Origin', 'http://api.test')
        .send({})
        .expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.refreshToken).toBeUndefined();
      expect(cookieOf(res)).toBeDefined();
    });

    it('refreshes with the cookie only from a trusted origin', async () => {
      const first = await login('cookie');
      const cookie = cookieOf(first)!.split(';')[0];

      await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', cookie)
        .set('Origin', 'https://evil.example')
        .send({})
        .expect(403);
      await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', cookie)
        .send({})
        .expect(403);

      const ok = await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', cookie)
        .set('Origin', 'http://api.test')
        .set('X-Auth-Mode', 'cookie')
        .send({})
        .expect(200);
      expect(ok.body.refreshToken).toBeUndefined();
      const rotated = cookieOf(ok)!.split(';')[0];
      expect(rotated).not.toBe(cookie);

      // The previous cookie was rotated away: replaying it ends every session
      await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', cookie)
        .set('Origin', 'http://api.test')
        .send({})
        .expect(401);
      await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', rotated)
        .set('Origin', 'http://api.test')
        .send({})
        .expect(401);
    });

    it('clears the cookie on logout', async () => {
      const tokens = await login('cookie');
      const res = await http()
        .post(`${API}/auth/logout`)
        .set('Authorization', `Bearer ${tokens.body.accessToken}`)
        .expect(200);
      expect(cookieOf(res)).toMatch(/lms_refresh=;.*Expires=Thu, 01 Jan 1970/);
    });

    it('logs out with the cookie alone once the access token has expired', async () => {
      const tokens = await login('cookie');
      const cookie = cookieOf(tokens)!.split(';')[0];
      const res = await http()
        .post(`${API}/auth/logout`)
        .set('Cookie', cookie)
        .set('Origin', 'http://api.test')
        .expect(200);
      expect(cookieOf(res)).toMatch(/lms_refresh=;/);
      // Every session ended
      await http()
        .get(`${API}/users/me`)
        .set('Authorization', `Bearer ${tokens.body.accessToken}`)
        .expect(401);
      await http().post(`${API}/auth/logout`).expect(401);
    });

    it("doesn't touch the cookie on a logout forged by another site", async () => {
      const tokens = await login('cookie');
      const cookie = cookieOf(tokens)!.split(';')[0];
      const res = await http()
        .post(`${API}/auth/logout`)
        .set('Cookie', cookie)
        .set('Origin', 'https://evil.example')
        .expect(401);
      expect(cookieOf(res)).toBeUndefined();
      // Still a working session
      await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', cookie)
        .set('Origin', 'http://api.test')
        .send({})
        .expect(200);
    });

    it('still refuses a refresh with neither body nor cookie', async () => {
      await http().post(`${API}/auth/refresh`).send({}).expect(401);
    });
  });
});
