/**
 * Push notifications (FCM HTTP v1): device registration, localized pushes
 * with deep-link data, invalid tokens, devices dropped on sign-out.
 */
import { fcmKeys } from './utils/fcm-configured';
import axios, { AxiosError, AxiosRequestConfig, AxiosResponse } from 'axios';
import { createVerify } from 'crypto';
import { Role } from '../src/common/enums/role.enum';
import { PushService } from '../src/modules/notifications/push.service';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';
const token = (n: number) => `fcm-token-${n}-${'x'.repeat(40)}`;

interface FcmMessage {
  message: {
    token: string;
    notification: { title: string; body: string };
    data: Record<string, string>;
    apns: { payload: { aps: { badge: number } } };
  };
}

describe('Push notifications (e2e)', () => {
  let ctx: TestContext;
  let courseId: string;
  let calls: AxiosRequestConfig[] = [];
  let unregistered = new Set<string>();
  let foreign = new Set<string>();
  let apnsBroken = new Set<string>();
  let authDown = false;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const sent = () =>
    calls
      .filter((c) => c.url?.includes('/messages:send'))
      .map((c) => c.data as FcmMessage);
  const devices = async (who: string) =>
    (
      await ctx.db.query<{ token: string }[]>(
        `SELECT token FROM push_devices WHERE "userId" = $1 ORDER BY "lastSeenAt"`,
        [ctx.sessions[who].id],
      )
    ).map((d) => d.token);
  const register = (who: string, n: number, platform = 'android') =>
    http()
      .post(`${API}/notifications/devices`)
      .set(as(who))
      .send({ token: token(n), platform });

  beforeAll(async () => {
    jest
      .spyOn(axios, 'request')
      .mockImplementation((config: AxiosRequestConfig) => {
        calls.push(config);
        if (config.url === 'https://oauth2.googleapis.com/token') {
          if (authDown) {
            return Promise.reject(
              Object.assign(new AxiosError('down'), {
                response: { status: 500, data: {} } as AxiosResponse,
              }),
            );
          }
          return Promise.resolve({
            data: { access_token: 'fcm-access', expires_in: 3600 },
          });
        }
        const body = config.data as FcmMessage;
        const fcmError = (status: number, errorCode: string) =>
          Promise.reject(
            Object.assign(new AxiosError('fcm'), {
              response: {
                status,
                data: {
                  error: {
                    status: 'ERROR',
                    message: errorCode,
                    details: [
                      {
                        '@type':
                          'type.googleapis.com/google.firebase.fcm.v1.FcmError',
                        errorCode,
                      },
                    ],
                  },
                },
              } as AxiosResponse,
            }),
          );
        if (foreign.has(body.message.token)) {
          return fcmError(403, 'SENDER_ID_MISMATCH');
        }
        if (apnsBroken.has(body.message.token)) {
          return fcmError(401, 'THIRD_PARTY_AUTH_ERROR');
        }
        if (unregistered.has(body.message.token)) {
          return Promise.reject(
            Object.assign(new AxiosError('gone'), {
              response: {
                status: 404,
                data: {
                  error: {
                    status: 'NOT_FOUND',
                    message: 'Requested entity was not found.',
                  },
                },
              } as AxiosResponse,
            }),
          );
        }
        return Promise.resolve({
          data: { name: 'projects/lms-test/messages/1' },
        });
      });
    ctx = await createTestApp();
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('friend');
    await ctx.createAdmin('admin');
    const category = await http()
      .post(`${API}/categories`)
      .set(as('admin'))
      .send({ name: 'Push' })
      .expect(201);
    const course = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({
        title: 'Pushed course',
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
    await http()
      .post(`${API}/sections/${section.body.id}/lessons`)
      .set(as('teacher'))
      .field('title', 'Reading')
      .field('type', 'article')
      .field('content', 'Some useful content')
      .expect(201);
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
    jest.restoreAllMocks();
    await ctx?.app.close();
  });

  beforeEach(() => {
    calls = [];
    unregistered = new Set();
    foreign = new Set();
    apnsBroken = new Set();
    authDown = false;
  });

  it('registers devices (a token follows whoever signs in on the device)', async () => {
    const res = await register('student', 1).expect(200);
    expect(res.body).toEqual({ registered: true, pushEnabled: true });
    await register('student', 2, 'ios').expect(200);
    await http()
      .post(`${API}/notifications/devices`)
      .set(as('student'))
      .send({ token: 'short', platform: 'android' })
      .expect(400);
    await http()
      .post(`${API}/notifications/devices`)
      .set(as('student'))
      .send({ token: token(9), platform: 'blackberry' })
      .expect(400);

    // The friend signs in on the student's second phone
    await register('friend', 2).expect(200);
    expect(await devices('student')).toEqual([token(1)]);
    expect(await devices('friend')).toEqual([token(2)]);
    await register('friend', 2).expect(200); // again: no duplicate
    expect(await devices('friend')).toEqual([token(2)]);
  });

  it('keeps the 10 most recent devices', async () => {
    for (let n = 100; n < 112; n++) await register('teacher', n).expect(200);
    const kept = await devices('teacher');
    expect(kept).toHaveLength(10);
    expect(kept).not.toContain(token(100));
    expect(kept).toContain(token(111));
  });

  it("pushes each notification in the reader's language, with its deep link", async () => {
    await http()
      .patch(`${API}/users/me`)
      .set(as('student'))
      .send({ locale: 'ar' })
      .expect(200);
    await http()
      .post(`${API}/enrollments`)
      .set(as('student'))
      .send({ courseId })
      .expect(201);
    await ctx.settle();

    // OAuth: a service-account assertion signed with the private key
    const auth = calls.find(
      (c) => c.url === 'https://oauth2.googleapis.com/token',
    );
    const form = new URLSearchParams(auth!.data as string);
    expect(form.get('grant_type')).toBe(
      'urn:ietf:params:oauth:grant-type:jwt-bearer',
    );
    const [header, claims, signature] = form.get('assertion')!.split('.');
    expect(
      createVerify('RSA-SHA256')
        .update(`${header}.${claims}`)
        .verify(fcmKeys.publicKey, signature, 'base64url'),
    ).toBe(true);
    expect(
      JSON.parse(Buffer.from(claims, 'base64url').toString()),
    ).toMatchObject({
      iss: 'push@lms-test.iam.gserviceaccount.com',
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
    });

    const toStudent = sent().filter((m) => m.message.token === token(1));
    expect(toStudent).toHaveLength(1);
    const { message } = toStudent[0];
    expect(message.notification).toEqual({
      title: 'تم تأكيد التسجيل',
      body: expect.stringContaining('Pushed course'),
    });
    expect(message.data).toMatchObject({ type: 'course', courseId });
    expect(message.data.notificationId).toEqual(expect.any(String));
    expect(message.apns.payload.aps.badge).toBeGreaterThanOrEqual(1);
    const call = calls.find((c) => c.url?.includes('/messages:send'))!;
    expect(call.url).toBe(
      'https://fcm.googleapis.com/v1/projects/lms-test/messages:send',
    );
    expect(call.headers).toMatchObject({ Authorization: 'Bearer fcm-access' });

    // The instructor's 10 devices got "New student" too
    expect(sent().filter((m) => m.message.data.type === 'course').length).toBe(
      11,
    );

    // The same deep link is in the app's notification list
    const list = await http()
      .get(`${API}/notifications/me`)
      .set(as('student'))
      .expect(200);
    expect(list.body.data[0].data).toEqual({ type: 'course', courseId });
  });

  it('forgets devices FCM says are gone, and keeps them when FCM is down', async () => {
    unregistered.add(token(1));
    await http()
      .post(`${API}/notifications`)
      .set(as('admin'))
      .send({ userId: ctx.sessions.student.id, title: 'Hello', message: 'Hi' })
      .expect(201);
    await ctx.settle();
    expect(await devices('student')).toEqual([]);

    // FCM can't be reached: nothing is sent and no device is forgotten
    authDown = true;
    calls = [];
    ctx.app.get(PushService)['token'] = null; // drop the cached access token
    await register('friend', 3).expect(200);
    await http()
      .post(`${API}/notifications`)
      .set(as('admin'))
      .send({ userId: ctx.sessions.friend.id, title: 'Hello', message: 'Hi' })
      .expect(201);
    await ctx.settle();
    expect(sent()).toHaveLength(0);
    expect(await devices('friend')).toEqual([token(2), token(3)]);
  });

  it('drops tokens of another Firebase project, keeps devices on our own push setup errors', async () => {
    await register('student', 20).expect(200);
    await register('student', 21, 'ios').expect(200);
    foreign.add(token(20));
    apnsBroken.add(token(21));
    ctx.app.get(PushService)['token'] = null;
    await http()
      .post(`${API}/notifications`)
      .set(as('admin'))
      .send({ userId: ctx.sessions.student.id, title: 'Hello', message: 'Hi' })
      .expect(201);
    await ctx.settle();
    expect(await devices('student')).toEqual([token(21)]);
    // One OAuth token for the whole batch: the APNs error doesn't re-mint it
    expect(
      calls.filter((c) => c.url === 'https://oauth2.googleapis.com/token'),
    ).toHaveLength(1);
  });

  it('stops pushing to a device that signs out, and to every device on sign-out everywhere', async () => {
    await http()
      .delete(`${API}/notifications/devices`)
      .set(as('friend'))
      .send({ token: token(3) })
      .expect(200);
    expect(await devices('friend')).toEqual([token(2)]);

    await http().post(`${API}/auth/logout`).set(as('friend')).expect(200);
    expect(await devices('friend')).toEqual([]);
  });
});
