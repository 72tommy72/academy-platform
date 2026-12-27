/**
 * Live sessions: scheduling on Zoom / Jitsi / a pasted link, the join window
 * and attendance, reminders, reschedules and cancellations.
 */
import './utils/zoom-configured';
import axios, { AxiosError, AxiosRequestConfig, AxiosResponse } from 'axios';
import { Role } from '../src/common/enums/role.enum';
import { CourseService } from '../src/modules/courses/course.service';
import { LiveSessionsService } from '../src/modules/live-sessions/live-sessions.service';
import {
  RealtimeEvents,
  RealtimeService,
} from '../src/modules/realtime/realtime.service';
import { API, createTestApp, TestContext } from './utils/test-app';

const DESCRIPTION =
  'A practical course with real projects, exercises and clear explanations for every step.';
const inMinutes = (n: number) => new Date(Date.now() + n * 60_000);
const HIDDEN =
  /joinUrl|hostUrl|providerMeetingId|zoom\.us\/[js]\/|meet\.jit\.si/;

describe('Live sessions (e2e)', () => {
  let ctx: TestContext;
  let courseId: string;
  let categoryId: string;
  let zoomCalls: AxiosRequestConfig[] = [];
  let zoomDown = false;
  let meetingIds = 1000;
  let toCourse: jest.SpyInstance;
  const http = () => ctx.http;
  const as = (who: string) => ctx.auth(who);
  const live = () => ctx.app.get(LiveSessionsService);
  const zoom = (method: string) =>
    zoomCalls.filter(
      (c) => c.method === method && !c.url?.endsWith('/oauth/token'),
    );
  const titles = async (who: string) => {
    await ctx.settle();
    return (
      await http().get(`${API}/notifications/me?limit=100`).set(as(who))
    ).body.data.map((n: { title: string }) => n.title) as string[];
  };
  const schedule = (body: object, who = 'teacher') =>
    http()
      .post(`${API}/courses/${courseId}/live-sessions`)
      .set(as(who))
      .send({ title: 'Office hours', durationMinutes: 60, ...body });

  beforeAll(async () => {
    // Fake Zoom API (only the Zoom provider uses axios.request).
    jest
      .spyOn(axios, 'request')
      .mockImplementation((config: AxiosRequestConfig) => {
        zoomCalls.push(config);
        if (zoomDown) {
          return Promise.reject(
            Object.assign(new AxiosError('down'), {
              response: { status: 500, data: {} } as AxiosResponse,
            }),
          );
        }
        const url = config.url ?? '';
        if (url.endsWith('/oauth/token')) {
          return Promise.resolve({
            data: { access_token: 'zoom-token', expires_in: 3600 },
          });
        }
        if (config.method === 'POST') {
          const id = ++meetingIds;
          return Promise.resolve({
            data: {
              id,
              join_url: `https://zoom.us/j/${id}?pwd=secret`,
              start_url: `https://zoom.us/s/${id}?zak=first`,
            },
          });
        }
        if (config.method === 'GET') {
          const id = url.split('/').pop();
          return Promise.resolve({
            data: { start_url: `https://zoom.us/s/${id}?zak=fresh` },
          });
        }
        return Promise.resolve({ data: {} });
      });

    ctx = await createTestApp();
    toCourse = jest.spyOn(ctx.app.get(RealtimeService), 'toCourse');
    await ctx.signUp('teacher', Role.INSTRUCTOR);
    await ctx.signUp('teacher2', Role.INSTRUCTOR);
    await ctx.signUp('student');
    await ctx.signUp('outsider');
    await ctx.signUp('subscriber');
    await ctx.createAdmin('admin');

    const category = await http()
      .post(`${API}/categories`)
      .set(as('admin'))
      .send({ name: 'Live' })
      .expect(201);
    const course = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({
        title: 'Live course',
        description: DESCRIPTION,
        categoryId: (categoryId = category.body.id as string),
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
    await http()
      .post(`${API}/enrollments`)
      .set(as('student'))
      .send({ courseId })
      .expect(201);
    // Enrolled through a subscription that has ended.
    await ctx.db.query(
      `INSERT INTO enrollments ("studentId", "courseId", "viaSubscription") VALUES ($1, $2, true)`,
      [ctx.sessions.subscriber.id, courseId],
    );
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await ctx?.app.close();
  });

  beforeEach(() => {
    zoomCalls = [];
    zoomDown = false;
    toCourse.mockClear();
  });

  describe('scheduling', () => {
    let zoomSession: { id: string };

    it('lists the providers this platform can use', async () => {
      const res = await http()
        .get(`${API}/live-sessions/providers`)
        .set(as('teacher'))
        .expect(200);
      expect(res.body).toEqual({
        available: ['link', 'jitsi', 'zoom'],
        default: 'zoom',
      });
    });

    it('creates a Zoom meeting by default and tells the students', async () => {
      const startsAt = inMinutes(180);
      const res = await schedule({
        startsAt: startsAt.toISOString(),
        description: 'Bring your questions',
      }).expect(201);
      zoomSession = res.body;
      expect(res.body).toMatchObject({
        courseId,
        title: 'Office hours',
        provider: 'zoom',
        status: 'scheduled',
        durationMinutes: 60,
        canJoin: true, // the instructor can open it early
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 3600_000).toISOString(),
      });
      expect(JSON.stringify(res.body)).not.toMatch(HIDDEN);
      expect(zoom('POST')).toHaveLength(1);
      expect(zoom('POST')[0]).toMatchObject({
        url: 'https://api.zoom.us/v2/users/me/meetings',
        data: { topic: 'Office hours', duration: 60, type: 2 },
      });
      expect(await titles('student')).toContain('New live session');
      expect(await titles('outsider')).not.toContain('New live session');
      // Subscription ended: no longer part of the course's audience.
      expect(await titles('subscriber')).not.toContain('New live session');
      expect(toCourse).toHaveBeenCalledWith(
        courseId,
        RealtimeEvents.LIVE_UPDATED,
        expect.objectContaining({
          action: 'scheduled',
          sessionId: res.body.id,
        }),
      );
      const [log] = await ctx.db.query<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM audit_logs WHERE action = 'live_session.created' AND "targetId" = $1`,
        [res.body.id],
      );
      expect(log.n).toBe(1);
    });

    it('validates the schedule, the provider and the link', async () => {
      const past = await schedule({
        startsAt: inMinutes(-5).toISOString(),
      }).expect(400);
      expect(past.body.message).toBe('A live session must start in the future');
      await schedule({
        startsAt: inMinutes(60 * 24 * 400).toISOString(),
      }).expect(400);
      const linkOnJitsi = await schedule({
        startsAt: inMinutes(120).toISOString(),
        provider: 'jitsi',
        joinUrl: 'https://meet.google.com/abc-defg-hij',
      }).expect(400);
      expect(linkOnJitsi.body.message).toBe(
        'A meeting link can only be set with provider "link"',
      );
      await schedule({
        startsAt: inMinutes(120).toISOString(),
        provider: 'link',
      }).expect(400);
      await schedule({
        startsAt: inMinutes(120).toISOString(),
        provider: 'link',
        joinUrl: 'http://insecure.example.com/room',
      }).expect(400);
      await schedule({
        startsAt: inMinutes(120).toISOString(),
        durationMinutes: 5,
      }).expect(400);
    });

    it('only lets the course instructor (or an admin) schedule', async () => {
      const other = await schedule(
        { startsAt: inMinutes(120).toISOString() },
        'teacher2',
      ).expect(403);
      expect(other.body.message).toBe(
        'Only the course instructor can manage its live sessions',
      );
      await schedule(
        { startsAt: inMinutes(120).toISOString() },
        'student',
      ).expect(403);
      await schedule(
        { startsAt: inMinutes(120).toISOString(), provider: 'jitsi' },
        'admin',
      ).expect(201);
    });

    it('answers 502 and saves nothing when Zoom is down', async () => {
      zoomDown = true;
      const before = await ctx.db.query<{ n: number }[]>(
        'SELECT COUNT(*)::int AS n FROM live_sessions',
      );
      const res = await schedule({
        startsAt: inMinutes(120).toISOString(),
      }).expect(502);
      expect(res.body.message).toBe(
        'The meeting provider is unavailable, please try again',
      );
      const after = await ctx.db.query<{ n: number }[]>(
        'SELECT COUNT(*)::int AS n FROM live_sessions',
      );
      expect(after[0].n).toBe(before[0].n);
    });

    it('schedules once for a retried request (Idempotency-Key)', async () => {
      const startsAt = inMinutes(300).toISOString();
      const send = () =>
        http()
          .post(`${API}/courses/${courseId}/live-sessions`)
          .set(as('teacher'))
          .set('Idempotency-Key', 'live-session-0001')
          .send({
            title: 'Retried',
            startsAt,
            durationMinutes: 30,
          })
          .expect(201);
      const first = await send();
      const again = await send();
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(again.body.id).toBe(first.body.id);
      expect(zoom('POST')).toHaveLength(1);
    });

    it('shows the schedule to anyone who can see the course, never the link', async () => {
      const anonymous = await http()
        .get(`${API}/courses/${courseId}/live-sessions`)
        .expect(200);
      expect(anonymous.body.meta.total).toBeGreaterThanOrEqual(3);
      expect(
        anonymous.body.data[0].startsAt <= anonymous.body.data[1].startsAt,
      ).toBe(true);
      expect(JSON.stringify(anonymous.body)).not.toMatch(HIDDEN);
      expect(anonymous.body.data[0]).not.toHaveProperty('createdById');
      expect(
        anonymous.body.data.every((s: { canJoin: boolean }) => !s.canJoin),
      ).toBe(true);

      const one = await http()
        .get(`${API}/live-sessions/${zoomSession.id}`)
        .set(as('student'))
        .expect(200);
      expect(one.body).toMatchObject({ id: zoomSession.id, canJoin: false });
      expect(JSON.stringify(one.body)).not.toMatch(HIDDEN);
    });

    it('lists my upcoming sessions across courses (students and instructors)', async () => {
      const mine = await http()
        .get(`${API}/live-sessions/mine`)
        .set(as('student'))
        .expect(200);
      expect(mine.body.data.map((s: { id: string }) => s.id)).toContain(
        zoomSession.id,
      );
      expect(mine.body.data[0].course).toMatchObject({
        id: courseId,
        title: 'Live course',
      });
      const teacher = await http()
        .get(`${API}/live-sessions/mine`)
        .set(as('teacher'))
        .expect(200);
      expect(teacher.body.meta.total).toBe(mine.body.meta.total);
      // The instructor sees their own sessions as the host
      expect(teacher.body.data[0]).toMatchObject({ canJoin: true });
      expect(teacher.body.data[0]).toHaveProperty('reminderSentAt');
      expect(mine.body.data[0]).not.toHaveProperty('reminderSentAt');
      const none = await http()
        .get(`${API}/live-sessions/mine`)
        .set(as('outsider'))
        .expect(200);
      expect(none.body.meta.total).toBe(0);
      const expired = await http()
        .get(`${API}/live-sessions/mine`)
        .set(as('subscriber'))
        .expect(200);
      expect(expired.body.meta.total).toBe(0);
    });

    describe('joining', () => {
      it('opens 15 minutes before the start for students', async () => {
        const early = await http()
          .post(`${API}/live-sessions/${zoomSession.id}/join`)
          .set(as('student'))
          .expect(400);
        expect(early.body.message).toBe(
          'You can join from 15 minutes before the start',
        );
        const ar = await http()
          .post(`${API}/live-sessions/${zoomSession.id}/join`)
          .set(as('student'))
          .set('Accept-Language', 'ar')
          .expect(400);
        expect(ar.body.message).toBe(
          'يمكنك الانضمام قبل موعد البدء بـ 15 دقيقة',
        );
      });

      it('lets the instructor in early, with a fresh host link', async () => {
        const res = await http()
          .post(`${API}/live-sessions/${zoomSession.id}/join`)
          .set(as('teacher'))
          .expect(200);
        expect(res.body.joinUrl).toMatch(
          /^https:\/\/zoom\.us\/j\/\d+\?pwd=secret$/,
        );
        expect(res.body.hostUrl).toMatch(/zak=fresh$/);
        expect(zoom('GET')).toHaveLength(1);
        // The instructor is not an attendee.
        const rows = await ctx.db.query<unknown[]>(
          'SELECT 1 FROM live_session_attendance WHERE "sessionId" = $1',
          [zoomSession.id],
        );
        expect(rows).toHaveLength(0);
      });

      it('refuses people outside the course, and expired subscriptions', async () => {
        const outsider = await http()
          .post(`${API}/live-sessions/${zoomSession.id}/join`)
          .set(as('outsider'))
          .expect(403);
        expect(outsider.body.message).toBe(
          'Enroll in the course to join its live sessions',
        );
        const expired = await http()
          .post(`${API}/live-sessions/${zoomSession.id}/join`)
          .set(as('subscriber'))
          .expect(403);
        expect(expired.body.message).toBe(
          'Your subscription has ended: renew it to join this live session',
        );
        await http()
          .post(`${API}/live-sessions/${zoomSession.id}/join`)
          .expect(401);
      });

      it('hands out the link during the window and records attendance', async () => {
        const soon = await schedule({
          title: 'Starting soon',
          startsAt: inMinutes(10).toISOString(),
          provider: 'jitsi',
        }).expect(201);
        expect(soon.body.reminderSentAt).not.toBeNull(); // announced = reminded
        const view = await http()
          .get(`${API}/live-sessions/${soon.body.id}`)
          .set(as('student'))
          .expect(200);
        expect(view.body.canJoin).toBe(true);

        const join = () =>
          http()
            .post(`${API}/live-sessions/${soon.body.id}/join`)
            .set(as('student'))
            .expect(200);
        const first = await join();
        expect(first.body).toMatchObject({
          sessionId: soon.body.id,
          provider: 'jitsi',
        });
        expect(first.body.joinUrl).toMatch(
          /^https:\/\/meet\.jit\.si\/starting-soon-[0-9a-f]{24}$/,
        );
        expect(first.body).not.toHaveProperty('hostUrl');
        await join();

        const attendance = await http()
          .get(`${API}/live-sessions/${soon.body.id}/attendance`)
          .set(as('teacher'))
          .expect(200);
        expect(attendance.body.summary).toEqual({
          joined: 1,
          enrolled: 2,
          attended: 1,
          rate: 50,
        });
        expect(attendance.body.data).toEqual([
          expect.objectContaining({
            user: expect.objectContaining({ userName: 'student' }),
            joins: 2,
          }),
        ]);
        await http()
          .get(`${API}/live-sessions/${soon.body.id}/attendance`)
          .set(as('teacher2'))
          .expect(403);
      });
    });

    it('keeps Zoom in sync on reschedule and tells the students', async () => {
      const startsAt = inMinutes(240);
      const res = await http()
        .patch(`${API}/live-sessions/${zoomSession.id}`)
        .set(as('teacher'))
        .send({ startsAt: startsAt.toISOString(), durationMinutes: 90 })
        .expect(200);
      expect(res.body).toMatchObject({
        startsAt: startsAt.toISOString(),
        durationMinutes: 90,
        reminderSentAt: null,
      });
      expect(zoom('PATCH')).toHaveLength(1);
      expect(zoom('PATCH')[0].data).toMatchObject({ duration: 90 });
      expect(await titles('student')).toContain('Live session rescheduled');
      await http()
        .patch(`${API}/live-sessions/${zoomSession.id}`)
        .set(as('teacher'))
        .send({ startsAt: inMinutes(-10).toISOString() })
        .expect(400);
      await http()
        .patch(`${API}/live-sessions/${zoomSession.id}`)
        .set(as('teacher2'))
        .send({ title: 'Mine now' })
        .expect(403);
    });

    it('sends one "starting soon" reminder (in-app, email, socket)', async () => {
      await ctx.db.query(
        `UPDATE live_sessions SET "startsAt" = now() + interval '30 minutes', "reminderSentAt" = NULL WHERE id = $1`,
        [zoomSession.id],
      );
      const mailsBefore = (await ctx.mailsTo('student@test.com')).length;
      expect(await live().sendReminders()).toBe(1);
      expect(await live().sendReminders()).toBe(0);

      expect(await titles('student')).toContain('Live session starting soon');
      expect(await titles('teacher')).toContain('Live session starting soon');
      expect(await titles('subscriber')).not.toContain(
        'Live session starting soon',
      );
      const mails = (await ctx.mailsTo('student@test.com')).slice(mailsBefore);
      expect(mails).toHaveLength(1);
      expect(mails[0].subject).toBe('Live session "Office hours" starts soon');
      expect(mails[0].html).toContain(
        `/courses/${courseId}/live/${zoomSession.id}`,
      );
      expect((await ctx.mailsTo('teacher@test.com')).at(-1)?.subject).toBe(
        'Live session "Office hours" starts soon',
      );
      expect(toCourse).toHaveBeenCalledWith(
        courseId,
        RealtimeEvents.LIVE_STARTING,
        expect.objectContaining({ sessionId: zoomSession.id }),
      );
    });

    it("emails the reminder in each recipient's language", async () => {
      await http()
        .patch(`${API}/users/me`)
        .set(as('student'))
        .send({ locale: 'ar' })
        .expect(200);
      const soon = await schedule({
        title: 'Arabic reminder',
        startsAt: inMinutes(200).toISOString(),
        provider: 'jitsi',
      }).expect(201);
      await ctx.db.query(
        `UPDATE live_sessions SET "startsAt" = now() + interval '45 minutes' WHERE id = $1`,
        [soon.body.id],
      );
      await live().sendReminders();
      const mail = (await ctx.mailsTo('student@test.com')).at(-1)!;
      expect(mail.subject).toBe(
        'الجلسة المباشرة «Arabic reminder» تبدأ قريبًا',
      );
      expect(mail.html).toContain('dir="rtl"');
      await http()
        .patch(`${API}/users/me`)
        .set(as('student'))
        .send({ locale: 'en' })
        .expect(200);
    });

    it('moves to another provider and removes the old meeting', async () => {
      const res = await http()
        .patch(`${API}/live-sessions/${zoomSession.id}`)
        .set(as('teacher'))
        .send({
          provider: 'link',
          joinUrl: 'https://meet.google.com/abc-defg-hij',
        })
        .expect(200);
      expect(res.body.provider).toBe('link');
      expect(zoom('DELETE')).toHaveLength(1);
      await ctx.db.query(
        `UPDATE live_sessions SET "startsAt" = now() - interval '5 minutes' WHERE id = $1`,
        [zoomSession.id],
      );
      const join = await http()
        .post(`${API}/live-sessions/${zoomSession.id}/join`)
        .set(as('student'))
        .expect(200);
      expect(join.body.joinUrl).toBe('https://meet.google.com/abc-defg-hij');
    });

    it('after the end: no joining or rescheduling, but the recording can be added', async () => {
      await ctx.db.query(
        `UPDATE live_sessions SET "startsAt" = now() - interval '3 hours' WHERE id = $1`,
        [zoomSession.id],
      );
      const over = await http()
        .post(`${API}/live-sessions/${zoomSession.id}/join`)
        .set(as('student'))
        .expect(400);
      expect(over.body.message).toBe('This live session is already over');
      await http()
        .patch(`${API}/live-sessions/${zoomSession.id}`)
        .set(as('teacher'))
        .send({ durationMinutes: 120 })
        .expect(400);
      const res = await http()
        .patch(`${API}/live-sessions/${zoomSession.id}`)
        .set(as('teacher'))
        .send({ recordingUrl: 'https://cdn.test/recordings/office-hours.mp4' })
        .expect(200);
      expect(res.body.status).toBe('ended');
      expect(await titles('student')).toContain(
        'Live session recording available',
      );

      const past = await http()
        .get(`${API}/courses/${courseId}/live-sessions?when=past`)
        .set(as('student'))
        .expect(200);
      expect(past.body.data[0]).toMatchObject({
        id: zoomSession.id,
        status: 'ended',
        recordingUrl: 'https://cdn.test/recordings/office-hours.mp4',
      });
      const anonymous = await http()
        .get(`${API}/courses/${courseId}/live-sessions?when=past`)
        .expect(200);
      expect(anonymous.body.data[0].recordingUrl).toBeNull();
    });
  });

  describe('cancelling', () => {
    it('deletes the Zoom meeting, tells the students and closes the session', async () => {
      const created = await schedule({
        title: 'To cancel',
        startsAt: inMinutes(500).toISOString(),
      }).expect(201);
      const res = await http()
        .post(`${API}/live-sessions/${created.body.id}/cancel`)
        .set(as('teacher'))
        .expect(200);
      expect(res.body).toMatchObject({ status: 'cancelled', canJoin: false });
      expect(zoom('DELETE')[0].url).toMatch(/\/meetings\/\d+$/);
      expect(await titles('student')).toContain('Live session cancelled');

      const again = await http()
        .post(`${API}/live-sessions/${created.body.id}/cancel`)
        .set(as('teacher'))
        .expect(400);
      expect(again.body.message).toBe('This live session was cancelled');
      await http()
        .patch(`${API}/live-sessions/${created.body.id}`)
        .set(as('teacher'))
        .send({ title: 'Back on' })
        .expect(400);
      await http()
        .post(`${API}/live-sessions/${created.body.id}/join`)
        .set(as('student'))
        .expect(400);
      // Gone from "my sessions", still listed on the course (as cancelled).
      const mine = await http()
        .get(`${API}/live-sessions/mine`)
        .set(as('student'))
        .expect(200);
      expect(mine.body.data.map((s: { id: string }) => s.id)).not.toContain(
        created.body.id,
      );
      const list = await http()
        .get(`${API}/courses/${courseId}/live-sessions`)
        .expect(200);
      expect(list.body.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: created.body.id, status: 'cancelled' }),
        ]),
      );
    });
  });

  it('deletes the Zoom meetings of a course that is purged', async () => {
    const draft = await http()
      .post(`${API}/courses`)
      .set(as('teacher'))
      .send({
        title: 'Short lived',
        description: DESCRIPTION,
        categoryId,
        price: 0,
      })
      .expect(201);
    await http()
      .post(`${API}/courses/${draft.body.id}/live-sessions`)
      .set(as('teacher'))
      .send({
        title: 'Never happens',
        startsAt: inMinutes(600).toISOString(),
        durationMinutes: 30,
      })
      .expect(201);
    const meetingId = String(meetingIds);
    await http()
      .delete(`${API}/courses/${draft.body.id}`)
      .set(as('teacher'))
      .expect(200);
    await ctx.db.query(
      `UPDATE courses SET "deletedAt" = now() - interval '60 days' WHERE id = $1`,
      [draft.body.id],
    );
    zoomCalls = [];
    expect(await ctx.app.get(CourseService).purgeDeleted()).toBe(1);
    expect(zoom('DELETE').map((c) => c.url)).toEqual([
      `https://api.zoom.us/v2/meetings/${meetingId}`,
    ]);
  });

  it('disappears when the feature flag is off', async () => {
    await http()
      .put(`${API}/admin/feature-flags/live_sessions`)
      .set(as('admin'))
      .send({ enabled: false })
      .expect(200);
    await http().get(`${API}/courses/${courseId}/live-sessions`).expect(404);
    await schedule({ startsAt: inMinutes(120).toISOString() }).expect(404);
    await ctx.db.query(
      `UPDATE live_sessions SET "reminderSentAt" = NULL, "startsAt" = now() + interval '20 minutes' WHERE "cancelledAt" IS NULL`,
    );
    expect(await live().sendReminders()).toBe(0);
    await http()
      .delete(`${API}/admin/feature-flags/live_sessions`)
      .set(as('admin'))
      .expect(200);
    await http().get(`${API}/courses/${courseId}/live-sessions`).expect(200);
  });
});
