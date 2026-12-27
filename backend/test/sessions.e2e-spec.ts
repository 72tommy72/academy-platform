/**
 * One session per signed-in device: signing in on a phone keeps the web app
 * signed in; devices are listed and signed out one by one or all at once;
 * a replayed refresh token signs only its own device out. Also: choosing
 * the role when signing up with GitHub.
 */
import { JwtService } from '@nestjs/jwt';
import axios from 'axios';
import { createHash } from 'crypto';
import { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import { Role } from '../src/common/enums/role.enum';
import { API, createTestApp, PASSWORD, TestContext } from './utils/test-app';

interface Tokens {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

describe('Device sessions (e2e)', () => {
  let ctx: TestContext;
  let port: number;
  const http = () => ctx.http;
  const bearer = (t: Pick<Tokens, 'accessToken'>) => ({
    Authorization: `Bearer ${t.accessToken}`,
  });

  const signIn = async (device?: string, who = 'mona') =>
    (
      await http()
        .post(`${API}/auth/login`)
        .set(device ? { 'X-Device-Name': device } : {})
        .set('User-Agent', `${device ?? 'Browser'} test agent`)
        .send({ email: `${who}@test.com`, password: PASSWORD })
        .expect(200)
    ).body as Tokens;

  const works = (t: Tokens) =>
    http().get(`${API}/users/me`).set(bearer(t)).expect(200);
  const refused = (t: Tokens) =>
    http().get(`${API}/users/me`).set(bearer(t)).expect(401);
  const refresh = (refreshToken: string) =>
    http().post(`${API}/auth/refresh`).send({ refreshToken });

  const connect = (t: Tokens) =>
    new Promise<Socket>((resolve, reject) => {
      const socket = io(`http://127.0.0.1:${port}/realtime`, {
        auth: { token: t.accessToken },
        transports: ['websocket'],
        reconnection: false,
      });
      socket.once('ready', () => resolve(socket));
      socket.once('error', reject);
    });
  const closed = (socket: Socket) =>
    new Promise<void>((resolve) => {
      if (socket.disconnected) resolve();
      else socket.once('disconnect', () => resolve());
    });

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.listen(0);
    port = (ctx.app.getHttpServer() as { address(): AddressInfo }).address()
      .port;
    await ctx.signUp('mona');
    await ctx.signUp('other');
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await ctx?.app.close();
  });

  it('keeps every device signed in, and lists them', async () => {
    const web = await signIn();
    const phone = await signIn('Pixel 8');
    expect(phone.sessionId).not.toBe(web.sessionId);
    await works(web);
    await works(phone);

    const list = await http()
      .get(`${API}/auth/sessions`)
      .set(bearer(phone))
      .expect(200);
    const mine = list.body as {
      id: string;
      deviceName: string | null;
      userAgent: string;
      current: boolean;
    }[];
    expect(mine.find((s) => s.id === phone.sessionId)).toMatchObject({
      deviceName: 'Pixel 8',
      userAgent: 'Pixel 8 test agent',
      current: true,
    });
    expect(mine.find((s) => s.id === web.sessionId)).toMatchObject({
      deviceName: null,
      current: false,
    });
    // Other people's sessions stay private
    const others = await http()
      .get(`${API}/auth/sessions`)
      .set(ctx.auth('other'))
      .expect(200);
    expect((others.body as { id: string }[]).map((s) => s.id)).not.toContain(
      phone.sessionId,
    );
  });

  it('refreshes a device on its own; a replayed token signs only that device out', async () => {
    const web = await signIn();
    const phone = await signIn('Phone');
    const renewed = (await refresh(phone.refreshToken).expect(200))
      .body as Tokens;
    expect(renewed.sessionId).toBe(phone.sessionId);
    await works(renewed);
    await works(web);

    // The old token again right away: another tab or a retry, not a theft
    await refresh(phone.refreshToken).expect(401);
    await works(renewed);

    // Later: stolen, so that device is signed out
    await ctx.db.query(
      `UPDATE auth_sessions SET "rotatedAt" = now() - interval '1 minute' WHERE id = $1`,
      [phone.sessionId],
    );
    await refresh(phone.refreshToken).expect(401);
    await refused(renewed);
    await refresh(renewed.refreshToken).expect(401);
    await works(web);
  });

  it('never takes a refresh token for an access token', async () => {
    const web = await signIn();
    await http()
      .get(`${API}/users/me`)
      .set({ Authorization: `Bearer ${web.refreshToken}` })
      .expect(401);
  });

  it('logs out this device only; its socket and push registrations end', async () => {
    const web = await signIn();
    const phone = await signIn('Phone');
    await http()
      .post(`${API}/notifications/devices`)
      .set(bearer(phone))
      .send({ token: `phone-token-${'x'.repeat(30)}`, platform: 'android' })
      .expect(200);
    await http()
      .post(`${API}/notifications/devices`)
      .set(bearer(web))
      .send({ token: `web-token-${'x'.repeat(30)}`, platform: 'web' })
      .expect(200);
    const phoneSocket = await connect(phone);
    const webSocket = await connect(web);

    await http().post(`${API}/auth/logout`).set(bearer(phone)).expect(200);
    await refused(phone);
    await refresh(phone.refreshToken).expect(401);
    await closed(phoneSocket);
    expect(webSocket.connected).toBe(true);
    await works(web);

    const devices = await ctx.db.query<{ token: string }[]>(
      `SELECT token FROM push_devices WHERE "userId" = $1`,
      [ctx.sessions.mona.id],
    );
    expect(devices.map((d) => d.token)).toEqual([
      `web-token-${'x'.repeat(30)}`,
    ]);
    webSocket.disconnect();
  });

  it('signs another device out from the list', async () => {
    const web = await signIn();
    const lost = await signIn('Lost phone');
    await http()
      .delete(`${API}/auth/sessions/${lost.sessionId}`)
      .set(ctx.auth('other'))
      .expect(404); // not theirs
    const res = await http()
      .delete(`${API}/auth/sessions/${lost.sessionId}`)
      .set(bearer(web))
      .expect(200);
    expect(res.body).toEqual({
      message: 'Signed out of this device',
      id: lost.sessionId,
    });
    await refused(lost);
    await works(web);
    await http()
      .delete(`${API}/auth/sessions/${lost.sessionId}`)
      .set(bearer(web))
      .expect(404);
  });

  it('logs out of every device at once', async () => {
    const web = await signIn();
    const phone = await signIn('Phone');
    const res = await http()
      .post(`${API}/auth/logout-all`)
      .set(bearer(web))
      .expect(200);
    expect(res.body.message).toBe('Logged out of every device');
    await refused(web);
    await refused(phone);
    await refresh(phone.refreshToken).expect(401);
    const left = await ctx.db.query<unknown[]>(
      `SELECT 1 FROM auth_sessions WHERE "userId" = $1`,
      [ctx.sessions.mona.id],
    );
    expect(left).toHaveLength(0);
  });

  it('ends the other sessions when the password changes', async () => {
    const web = await signIn();
    const phone = await signIn('Phone');
    const changed = await http()
      .patch(`${API}/auth/change-password`)
      .set(bearer(web))
      .send({
        currentPassword: PASSWORD,
        newPassword: 'Another1234',
        confirmPassword: 'Another1234',
      })
      .expect(200);
    await refused(phone);
    await refused(web);
    await works(changed.body as Tokens);
    const list = await http()
      .get(`${API}/auth/sessions`)
      .set(bearer(changed.body as Tokens))
      .expect(200);
    expect(list.body).toHaveLength(1);
    await http()
      .patch(`${API}/auth/change-password`)
      .set(bearer(changed.body as Tokens))
      .send({
        currentPassword: 'Another1234',
        newPassword: PASSWORD,
        confirmPassword: PASSWORD,
      })
      .expect(200);
  });

  it('keeps users signed in across the upgrade (refresh tokens without a session id)', async () => {
    const jwt = new JwtService({});
    const legacy = await jwt.signAsync(
      { sub: ctx.sessions.other.id, tv: 0, jti: 'legacy' },
      { secret: process.env.JWT_REFRESH_SECRET!, expiresIn: '7d' },
    );
    // What the migration does with the old users."refreshTokenHash"
    await ctx.db.query(
      `INSERT INTO auth_sessions ("userId", "refreshTokenHash", "expiresAt")
       VALUES ($1, $2, now() + interval '30 days')`,
      [
        ctx.sessions.other.id,
        createHash('sha256').update(legacy).digest('hex'),
      ],
    );
    const res = await refresh(legacy).expect(200);
    const tokens = res.body as Tokens;
    expect(tokens.sessionId).toEqual(expect.any(String));
    await works(tokens);
    await refresh(legacy).expect(401); // rotated like any other
    await works(tokens); // (a moment later: not a theft)

    // An old token that matches nothing was replayed: every session ends,
    // as before sessions existed
    const stolen = await jwt.signAsync(
      { sub: ctx.sessions.other.id, tv: 0, jti: 'stolen' },
      { secret: process.env.JWT_REFRESH_SECRET!, expiresIn: '7d' },
    );
    await refresh(stolen).expect(401);
    await refused(tokens);
  });

  it('lets a new GitHub account choose to teach', async () => {
    const github = (email: string) =>
      jest.spyOn(axios, 'get').mockImplementation((url: string) =>
        Promise.resolve({
          data: url.endsWith('/emails')
            ? [{ email, primary: true, verified: true }]
            : { login: email.split('@')[0], name: 'Git Hubber' },
        }),
      );
    github('teacher.gh@test.com');
    await http()
      .post(`${API}/auth/github`)
      .send({ accessToken: 'gh-token', role: 'admin' })
      .expect(400);
    const created = await http()
      .post(`${API}/auth/github`)
      .send({ accessToken: 'gh-token', role: Role.INSTRUCTOR })
      .expect(200);
    expect(created.body.user.role).toBe(Role.INSTRUCTOR);

    // An existing account keeps its role
    github('mona@test.com');
    const existing = await http()
      .post(`${API}/auth/github`)
      .send({ accessToken: 'gh-token', role: Role.INSTRUCTOR })
      .expect(200);
    expect(existing.body.user.role).toBe(Role.STUDENT);
  });
});
