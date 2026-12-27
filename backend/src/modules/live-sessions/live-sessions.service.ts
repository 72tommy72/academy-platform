import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { CoursePurgingEvent, Events } from 'src/common/events';
import { isLocale } from 'src/common/i18n/locale';
import { paginate, toSkipTake } from 'src/common/pagination';
import { Role } from 'src/common/enums/role.enum';
import { JobsService } from '../../infra/jobs/jobs.service';
import { MailService } from '../../infra/mail/mail.service';
import {
  CourseAccess,
  CourseAccessService,
} from '../enrollments/course-access.service';
import {
  evaluate,
  FeatureFlagsService,
  FlagState,
} from '../feature-flags/feature-flags.service';
import { NotificationService } from '../notifications/notification.service';
import { withDefaults } from '../notifications/notification-settings';
import { RealtimeEvents, RealtimeService } from '../realtime/realtime.service';
import {
  CreateLiveSessionDto,
  ListLiveSessionsQuery,
  UpdateLiveSessionDto,
} from './dto/live-session.dto';
import { LiveAttendance } from './entities/live-attendance.entity';
import { LiveProvider, LiveSession } from './entities/live-session.entity';
import { MeetingDetails } from './providers/meeting-provider';
import { userSummary } from '../uploads/image-urls';
import { MeetingProviders } from './providers/meeting-providers';

/** Participants can open the join link this long before the start. */
export const JOIN_EARLY_MINUTES = 15;
/** "Starting soon" goes out this long before the start. */
export const REMIND_BEFORE_MINUTES = 60;
const MAX_AHEAD_DAYS = 366;

export type LiveStatus = 'scheduled' | 'live' | 'ended' | 'cancelled';
type Announcement = 'scheduled' | 'rescheduled' | 'cancelled' | 'recording';

interface Recipient {
  id: string;
  email: string;
  userName: string;
  locale: string;
  role: Role;
  /** Notification settings (see notification-settings.ts) */
  settings: unknown;
}

const minutes = (n: number) => n * 60_000;
const endOf = (s: Pick<LiveSession, 'startsAt' | 'durationMinutes'>) =>
  new Date(s.startsAt.getTime() + minutes(s.durationMinutes));
/** "2026-10-01 18:00 UTC" in notifications (clients show local time from the payload). */
const when = (date: Date) =>
  `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const SECRET_COLUMNS = ['joinUrl', 'hostUrl', 'providerMeetingId'] as const;

/**
 * Live classes of a course. The instructor schedules them; the meeting comes
 * from a provider (pasted link, automatic Jitsi room or Zoom API meeting).
 * The join link is only handed out to participants around the session
 * (from JOIN_EARLY_MINUTES before the start until the end), and every join
 * is recorded as attendance. Students hear about new, moved and cancelled
 * sessions, and get a reminder (in-app, email, socket) shortly before.
 */
@Injectable()
export class LiveSessionsService implements OnModuleInit {
  private readonly logger = new Logger(LiveSessionsService.name);

  constructor(
    @InjectRepository(LiveSession)
    private readonly sessions: Repository<LiveSession>,
    @InjectRepository(LiveAttendance)
    private readonly attendance: Repository<LiveAttendance>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: CourseAccessService,
    private readonly providers: MeetingProviders,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeService,
    private readonly mail: MailService,
    private readonly jobs: JobsService,
    private readonly flags: FeatureFlagsService,
  ) {}

  onModuleInit() {
    this.jobs.every('live-sessions.remind', minutes(5), async () => {
      await this.sendReminders();
    });
  }

  // ---------------------------------------------------------------------------
  // Instructor
  // ---------------------------------------------------------------------------

  async create(courseId: string, dto: CreateLiveSessionDto, user: AuthUser) {
    const { course } = await this.manage(courseId, user);
    assertSchedule(dto.startsAt);
    const kind = dto.provider ?? this.providers.defaultKind();
    if (kind !== LiveProvider.LINK && dto.joinUrl) {
      throw new BadRequestException(
        'A meeting link can only be set with provider "link"',
      );
    }
    const provider = this.providers.forNewMeeting(kind);
    const meeting = await provider.create(details(dto), dto.joinUrl);

    let saved: LiveSession;
    try {
      saved = await this.sessions.save(
        this.sessions.create({
          courseId,
          title: dto.title,
          description: dto.description || null,
          startsAt: dto.startsAt,
          durationMinutes: dto.durationMinutes,
          provider: kind,
          ...meeting,
          // Within the reminder window already: the announcement is the reminder.
          reminderSentAt: withinReminderWindow(dto.startsAt)
            ? new Date()
            : null,
          createdById: user.id,
        }),
      );
    } catch (error) {
      await provider.remove(meeting.providerMeetingId);
      throw error;
    }
    await this.announce(saved, course.title, 'scheduled');
    return this.present(saved, { canManage: true, participant: true });
  }

  async update(id: string, dto: UpdateLiveSessionDto, user: AuthUser) {
    const session = await this.load(id, true);
    const { course } = await this.manage(session.courseId, user);
    if (session.cancelledAt) {
      throw new BadRequestException('This live session was cancelled');
    }
    const ended = endOf(session) <= new Date();
    if (
      ended &&
      (dto.startsAt !== undefined ||
        dto.durationMinutes !== undefined ||
        dto.provider !== undefined ||
        dto.joinUrl !== undefined)
    ) {
      throw new BadRequestException(
        'This live session is over: only its title, description and recording can change',
      );
    }

    const next: MeetingDetails = {
      title: dto.title ?? session.title,
      startsAt: dto.startsAt ?? session.startsAt,
      durationMinutes: dto.durationMinutes ?? session.durationMinutes,
    };
    const moved = next.startsAt.getTime() !== session.startsAt.getTime();
    const rescheduled =
      moved || next.durationMinutes !== session.durationMinutes;
    if (moved) assertSchedule(next.startsAt);

    const patch: Partial<LiveSession> = {
      title: next.title,
      startsAt: next.startsAt,
      durationMinutes: next.durationMinutes,
    };
    if (dto.description !== undefined) {
      patch.description = dto.description || null;
    }
    if (dto.recordingUrl !== undefined) {
      patch.recordingUrl = dto.recordingUrl || null;
    }
    if (moved) {
      patch.reminderSentAt = withinReminderWindow(next.startsAt)
        ? new Date()
        : null;
    }

    // The meeting: a new one on another provider, or kept in sync.
    const kind = dto.provider ?? session.provider;
    let replaced: { kind: LiveProvider; meetingId: string | null } | null =
      null;
    if (kind !== LiveProvider.LINK && dto.joinUrl) {
      throw new BadRequestException(
        'A meeting link can only be set with provider "link"',
      );
    }
    if (kind !== session.provider) {
      const meeting = await this.providers
        .forNewMeeting(kind)
        .create(next, dto.joinUrl);
      Object.assign(patch, meeting, { provider: kind });
      replaced = {
        kind: session.provider,
        meetingId: session.providerMeetingId,
      };
    } else if (kind === LiveProvider.LINK) {
      if (dto.joinUrl) patch.joinUrl = dto.joinUrl;
    } else if (rescheduled || next.title !== session.title) {
      await this.providers.of(kind).update(session.providerMeetingId, next);
    }

    let saved = false;
    try {
      // Only while not cancelled meanwhile (a cancel may run at the same time).
      const result = await this.sessions.update(
        { id, cancelledAt: IsNull() },
        patch,
      );
      saved = !!result.affected;
    } finally {
      // Don't leave the new provider's meeting behind.
      if (!saved && replaced) {
        await this.providers.of(kind).remove(patch.providerMeetingId ?? null);
      }
    }
    if (!saved) {
      throw new BadRequestException('This live session was cancelled');
    }
    if (replaced) {
      await this.providers.of(replaced.kind).remove(replaced.meetingId);
    }
    const updated = await this.load(id);
    if (rescheduled) {
      await this.announce(updated, course.title, 'rescheduled');
    }
    if (patch.recordingUrl && patch.recordingUrl !== session.recordingUrl) {
      await this.announce(updated, course.title, 'recording');
    }
    return this.present(updated, { canManage: true, participant: true });
  }

  async cancel(id: string, user: AuthUser) {
    const session = await this.load(id, true);
    const { course } = await this.manage(session.courseId, user);
    if (endOf(session) <= new Date()) {
      throw new BadRequestException('This live session is already over');
    }
    // The meeting to delete is the one stored when the cancel lands (an edit
    // may have switched provider in the meantime).
    const claimed = await this.sessions
      .createQueryBuilder()
      .update(LiveSession)
      .set({ cancelledAt: () => 'now()' })
      .where('id = :id AND "cancelledAt" IS NULL', { id })
      .returning(['provider', 'providerMeetingId'])
      .execute();
    if (!claimed.affected) {
      throw new BadRequestException('This live session was cancelled');
    }
    const [meeting] = claimed.raw as Pick<
      LiveSession,
      'provider' | 'providerMeetingId'
    >[];
    await this.providers
      .of(meeting?.provider ?? session.provider)
      .remove(meeting ? meeting.providerMeetingId : session.providerMeetingId);
    const cancelled = await this.load(id);
    await this.announce(cancelled, course.title, 'cancelled');
    return this.present(cancelled, { canManage: true, participant: true });
  }

  /** Who joined, and how many of the course's students that is. */
  async attendanceOf(id: string, user: AuthUser, query: ListLiveSessionsQuery) {
    const session = await this.load(id);
    await this.manage(session.courseId, user);
    const { skip, take } = toSkipTake(query);
    const [rows, joined] = await this.attendance
      .createQueryBuilder('a')
      .innerJoin('a.user', 'u')
      .addSelect(['u.id', 'u.userName', 'u.email', 'u.avatar'])
      .where('a.sessionId = :id', { id })
      .orderBy('a.firstJoinedAt', 'ASC')
      .skip(skip)
      .take(take)
      .getManyAndCount();
    // The rate compares like with like: students enrolled today, and how
    // many of them joined (people who left the course since don't count).
    const [{ enrolled, attended }] = await this.db.query<
      { enrolled: number; attended: number }[]
    >(
      `SELECT COUNT(*)::int AS enrolled,
              COUNT(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM live_session_attendance a
                 WHERE a."sessionId" = $2 AND a."userId" = e."studentId"))::int AS attended
         FROM enrollments e
        WHERE e."courseId" = $1`,
      [session.courseId, id],
    );
    return {
      ...paginate(
        rows.map((a) => ({
          user: { ...userSummary(a.user), email: a.user.email },
          firstJoinedAt: a.firstJoinedAt,
          lastJoinedAt: a.lastJoinedAt,
          joins: a.joins,
        })),
        joined,
        query,
      ),
      summary: {
        /** Everyone who opened the link (the list above) */
        joined,
        enrolled,
        /** Of the students enrolled today */
        attended,
        rate: enrolled ? Math.round((attended / enrolled) * 100) : 0,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Everyone
  // ---------------------------------------------------------------------------

  /** A course's sessions: visible to whoever can see the course. */
  async listForCourse(
    courseId: string,
    query: ListLiveSessionsQuery,
    viewer?: AuthUser,
  ) {
    const access = await this.access.resolve(courseId, viewer);
    const qb = this.sessions
      .createQueryBuilder('s')
      .where('s.courseId = :courseId', { courseId });
    this.filterWhen(qb, query);
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await qb.skip(skip).take(take).getManyAndCount();
    return paginate(
      rows.map((s) => this.present(s, viewOf(access))),
      total,
      query,
    );
  }

  async findOne(id: string, viewer?: AuthUser) {
    const session = await this.load(id);
    const access = await this.access.resolve(session.courseId, viewer);
    return this.present(session, viewOf(access));
  }

  /** Upcoming sessions of the courses I'm enrolled in or teach. */
  async mine(user: AuthUser, query: ListLiveSessionsQuery) {
    const subscribed = await this.access.hasActiveSubscription(user.id);
    const qb = this.sessions
      .createQueryBuilder('s')
      .innerJoin('s.course', 'c')
      .addSelect(['c.id', 'c.title', 'c.slug', 'c.thumbnail', 'c.teacherId'])
      .where(
        `(c."teacherId" = :me OR EXISTS (
            SELECT 1 FROM enrollments e
             WHERE e."courseId" = s."courseId" AND e."studentId" = :me
               AND (NOT e."viaSubscription" OR :subscribed)))`,
        { me: user.id, subscribed },
      );
    if (!query.includeCancelled) qb.andWhere('s.cancelledAt IS NULL');
    this.filterWhen(qb, query);
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await qb.skip(skip).take(take).getManyAndCount();
    return paginate(
      rows.map((s) => ({
        ...this.present(s, {
          canManage: s.course.teacherId === user.id,
          participant: true,
        }),
        course: {
          id: s.course.id,
          title: s.course.title,
          slug: s.course.slug,
          thumbnail: s.course.thumbnail,
        },
      })),
      total,
      query,
    );
  }

  /**
   * The meeting link, for participants from JOIN_EARLY_MINUTES before the
   * start until the end (the instructor: any time before the end, plus the
   * host link). Every student join is recorded.
   */
  async join(id: string, user: AuthUser) {
    const session = await this.load(id, true);
    const access = await this.access.resolve(session.courseId, user);
    if (!access.hasFullAccess) {
      throw new ForbiddenException(
        access.subscriptionExpired
          ? 'Your subscription has ended: renew it to join this live session'
          : 'Enroll in the course to join its live sessions',
      );
    }
    if (session.cancelledAt) {
      throw new BadRequestException('This live session was cancelled');
    }
    const now = Date.now();
    if (endOf(session).getTime() <= now) {
      throw new BadRequestException('This live session is already over');
    }
    if (
      !access.canManage &&
      now < session.startsAt.getTime() - minutes(JOIN_EARLY_MINUTES)
    ) {
      throw new BadRequestException(
        `You can join from ${JOIN_EARLY_MINUTES} minutes before the start`,
      );
    }
    if (access.enrollment) await this.recordJoin(id, user.id);

    const provider = this.providers.of(session.provider);
    return {
      sessionId: session.id,
      provider: session.provider,
      joinUrl: session.joinUrl,
      ...(access.canManage && {
        hostUrl: await provider.hostUrl(
          session.providerMeetingId,
          session.hostUrl,
        ),
      }),
      startsAt: session.startsAt,
      endsAt: endOf(session),
    };
  }

  // ---------------------------------------------------------------------------
  // Jobs
  // ---------------------------------------------------------------------------

  /** "Starting soon" for sessions starting within REMIND_BEFORE_MINUTES. */
  async sendReminders() {
    const flag = await this.flags.state('live_sessions');
    if (!flag.enabled && !flag.userIds.length) return 0;
    const now = new Date();
    const due = await this.sessions
      .createQueryBuilder('s')
      .innerJoin('s.course', 'c')
      .addSelect(['c.id', 'c.title', 'c.teacherId'])
      .where('s.cancelledAt IS NULL')
      .andWhere('s.reminderSentAt IS NULL')
      .andWhere('s.startsAt > :now', { now })
      .andWhere('s.startsAt <= :until', {
        until: new Date(now.getTime() + minutes(REMIND_BEFORE_MINUTES)),
      })
      .getMany();

    let sent = 0;
    for (const session of due) {
      // Claimed first: several instances may run the job.
      const claimed = await this.sessions.update(
        { id: session.id, reminderSentAt: IsNull() },
        { reminderSentAt: new Date() },
      );
      if (!claimed.affected) continue;
      try {
        const recipients = await this.audience(
          session.courseId,
          flag,
          session.course.teacherId,
        );
        await this.notifications.notifyMany(
          recipients.map((r) => r.id),
          'Live session starting soon',
          `"${session.title}" of "${session.course.title}" starts at ${when(session.startsAt)}.`,
          {
            type: 'live_session',
            liveSessionId: session.id,
            courseId: session.courseId,
          },
        );
        for (const r of recipients) {
          if (!withDefaults(r.settings).email.courses) continue;
          await this.mail.sendLiveSessionStarting(
            r.email,
            r.userName,
            {
              id: session.id,
              courseId: session.courseId,
              title: session.title,
              courseTitle: session.course.title,
              startsAt: session.startsAt,
              durationMinutes: session.durationMinutes,
            },
            isLocale(r.locale) ? r.locale : undefined,
          );
        }
        this.realtime.toCourse(
          session.courseId,
          RealtimeEvents.LIVE_STARTING,
          this.event(session),
        );
        sent++;
      } catch (error) {
        this.logger.error(
          { sessionId: session.id },
          `Could not send the live session reminder: ${(error as Error).message}`,
        );
      }
    }
    return sent;
  }

  /**
   * A deleted course is purged: its sessions go with it (cascade), so the
   * meetings created on the provider's side are deleted first.
   */
  @OnEvent(Events.COURSE_PURGING)
  async coursePurging({ courseId }: CoursePurgingEvent) {
    try {
      const withMeetings = await this.sessions
        .createQueryBuilder('s')
        .addSelect('s.providerMeetingId')
        .where('s.courseId = :courseId', { courseId })
        .andWhere('s.providerMeetingId IS NOT NULL')
        .andWhere('s.cancelledAt IS NULL')
        .getMany();
      for (const session of withMeetings) {
        await this.providers
          .of(session.provider)
          .remove(session.providerMeetingId);
      }
    } catch (error) {
      this.logger.warn(
        `Could not clean up the meetings of course ${courseId}: ${(error as Error).message}`,
      );
    }
  }

  // ---------------------------------------------------------------------------

  private async manage(courseId: string, user: AuthUser) {
    const access = await this.access.resolve(courseId, user);
    if (!access.canManage) {
      throw new ForbiddenException(
        'Only the course instructor can manage its live sessions',
      );
    }
    return access;
  }

  private async load(id: string, withSecrets = false) {
    const qb = this.sessions
      .createQueryBuilder('s')
      .where('s.id = :id', { id });
    if (withSecrets) qb.addSelect(SECRET_COLUMNS.map((c) => `s.${c}`));
    const session = await qb.getOne();
    if (!session) throw new NotFoundException('Live session not found');
    return session;
  }

  private filterWhen(
    qb: ReturnType<Repository<LiveSession>['createQueryBuilder']>,
    query: ListLiveSessionsQuery,
  ) {
    const end = `(s."startsAt" + make_interval(mins => s."durationMinutes"))`;
    if (query.from || query.to) {
      const from =
        query.from ?? new Date(query.to!.getTime() - 62 * 86_400_000);
      const to = query.to ?? new Date(from.getTime() + 62 * 86_400_000);
      if (to <= from || to.getTime() - from.getTime() > 62 * 86_400_000) {
        throw new BadRequestException(
          '"to" must be after "from", at most 62 days later',
        );
      }
      qb.andWhere('s.startsAt >= :from AND s.startsAt < :to', { from, to })
        .orderBy('s.startsAt', 'ASC')
        .addOrderBy('s.id', 'ASC');
      return;
    }
    if (query.when === 'past') {
      qb.andWhere(`${end} <= now()`)
        .orderBy('s.startsAt', 'DESC')
        .addOrderBy('s.id', 'DESC');
    } else {
      qb.andWhere(`${end} > now()`)
        .orderBy('s.startsAt', 'ASC')
        .addOrderBy('s.id', 'ASC');
    }
  }

  private async recordJoin(sessionId: string, userId: string) {
    await this.db.query(
      `INSERT INTO live_session_attendance ("sessionId", "userId", "firstJoinedAt", "lastJoinedAt", joins)
       VALUES ($1, $2, now(), now(), 1)
       ON CONFLICT ("sessionId", "userId") DO UPDATE
         SET "lastJoinedAt" = now(),
             joins = LEAST(live_session_attendance.joins + 1, 32767)`,
      [sessionId, userId],
    );
  }

  /**
   * Who hears about a course's sessions: its students (subscription students
   * while subscribed) and, for reminders, its instructor; active accounts
   * the feature is on for.
   */
  private async audience(
    courseId: string,
    flag: FlagState,
    teacherId?: string | null,
  ): Promise<Recipient[]> {
    const rows = await this.db.query<Recipient[]>(
      `SELECT u.id, u.email, u."userName", u.locale, u.role,
              u."notificationSettings" AS settings
         FROM users u
        WHERE u."deletedAt" IS NULL AND u."suspendedAt" IS NULL
          AND (u.id = $2 OR EXISTS (
            SELECT 1 FROM enrollments e
             WHERE e."courseId" = $1 AND e."studentId" = u.id
               AND (NOT e."viaSubscription" OR EXISTS (
                 SELECT 1 FROM subscription_periods p
                  WHERE p."userId" = u.id AND p."refundedAt" IS NULL
                    AND p."startsAt" <= now() AND p."endsAt" > now()))))`,
      [courseId, teacherId ?? null],
    );
    return rows.filter((r) => evaluate(flag, r));
  }

  /** Students hear about new, moved and cancelled sessions and recordings. */
  private async announce(
    session: LiveSession,
    courseTitle: string,
    what: Announcement,
  ) {
    try {
      const flag = await this.flags.state('live_sessions');
      const students = (await this.audience(session.courseId, flag)).map(
        (r) => r.id,
      );
      const at = when(session.startsAt);
      const name = session.title;
      const link = {
        type: 'live_session',
        liveSessionId: session.id,
        courseId: session.courseId,
      };
      // Literal messages, one per case: the i18n test finds them here.
      switch (what) {
        case 'scheduled':
          await this.notifications.notifyMany(
            students,
            'New live session',
            `"${name}" of "${courseTitle}" is scheduled for ${at}.`,
            link,
          );
          break;
        case 'rescheduled':
          await this.notifications.notifyMany(
            students,
            'Live session rescheduled',
            `"${name}" of "${courseTitle}" moved to ${at}.`,
            link,
          );
          break;
        case 'cancelled':
          await this.notifications.notifyMany(
            students,
            'Live session cancelled',
            `"${name}" of "${courseTitle}" on ${at} was cancelled.`,
            link,
          );
          break;
        case 'recording':
          await this.notifications.notifyMany(
            students,
            'Live session recording available',
            `The recording of "${name}" of "${courseTitle}" is available.`,
            link,
          );
          break;
      }
      this.realtime.toCourse(session.courseId, RealtimeEvents.LIVE_UPDATED, {
        action: what,
        ...this.event(session),
      });
    } catch (error) {
      this.logger.warn(
        `Could not announce live session ${session.id}: ${(error as Error).message}`,
      );
    }
  }

  private event(session: LiveSession) {
    return {
      sessionId: session.id,
      courseId: session.courseId,
      title: session.title,
      startsAt: session.startsAt,
      endsAt: endOf(session),
      status: statusOf(session),
    };
  }

  private present(
    session: LiveSession,
    view: { canManage: boolean; participant: boolean },
  ) {
    const status = statusOf(session);
    const joinOpensAt = new Date(
      session.startsAt.getTime() - minutes(JOIN_EARLY_MINUTES),
    );
    return {
      id: session.id,
      courseId: session.courseId,
      title: session.title,
      description: session.description,
      startsAt: session.startsAt,
      endsAt: endOf(session),
      durationMinutes: session.durationMinutes,
      provider: session.provider,
      status,
      cancelledAt: session.cancelledAt,
      joinOpensAt,
      /** POST /live-sessions/:id/join would give the link now */
      canJoin:
        view.participant &&
        (status === 'live' ||
          (status === 'scheduled' &&
            (view.canManage || Date.now() >= joinOpensAt.getTime()))),
      recordingUrl: view.participant ? session.recordingUrl : null,
      ...(view.canManage && {
        reminderSentAt: session.reminderSentAt,
        createdById: session.createdById,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      }),
    };
  }
}

function details(dto: CreateLiveSessionDto): MeetingDetails {
  return {
    title: dto.title,
    startsAt: dto.startsAt,
    durationMinutes: dto.durationMinutes,
  };
}

function assertSchedule(startsAt: Date) {
  const now = Date.now();
  if (startsAt.getTime() <= now) {
    throw new BadRequestException('A live session must start in the future');
  }
  if (startsAt.getTime() > now + MAX_AHEAD_DAYS * 24 * 3600_000) {
    throw new BadRequestException(
      'A live session can be scheduled up to a year ahead',
    );
  }
}

function withinReminderWindow(startsAt: Date) {
  return startsAt.getTime() - Date.now() <= minutes(REMIND_BEFORE_MINUTES);
}

function statusOf(session: LiveSession): LiveStatus {
  if (session.cancelledAt) return 'cancelled';
  const now = Date.now();
  if (endOf(session).getTime() <= now) return 'ended';
  if (session.startsAt.getTime() <= now) return 'live';
  return 'scheduled';
}

function viewOf(access: CourseAccess) {
  return { canManage: access.canManage, participant: access.hasFullAccess };
}
