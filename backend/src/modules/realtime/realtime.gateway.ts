import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { isUUID } from 'class-validator';
import { Namespace, Socket } from 'socket.io';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { fromAcceptLanguage, isLocale, Locale } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translator';
import { AccessTokenService } from '../auth/access-token.service';
import { SessionService } from '../auth/session.service';
import { CourseAccessService } from '../enrollments/course-access.service';
import { NotificationService } from '../notifications/notification.service';
import {
  courseRoom,
  RealtimeEvents,
  RealtimeService,
  sessionRoom,
  userRoom,
} from './realtime.service';

type AuthedSocket = Socket;
const userOf = (client: Socket) => (client.data as { user?: AuthUser }).user;
/** Accept-Language of the handshake, else the user's saved language. */
const socketLocale = (client: Socket): Locale => {
  const header = client.handshake.headers['accept-language'];
  const saved = userOf(client)?.locale;
  return fromAcceptLanguage(header) ?? (isLocale(saved) ? saved : 'en');
};
/** setTimeout's upper bound (~24.8 days). */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Socket.IO endpoint: `io(API_ORIGIN + '/realtime', { auth: { token } })`
 * with the same access token as the REST API. Every user is in a private
 * room (notifications, orders, payouts); course participants can join the
 * course room for live Q&A and new lessons.
 *
 * The token is checked when the client connects. The connection then ends
 * when that token expires (after a `session:expired` event) and at once when
 * the user's sessions are revoked (logout, password change, suspension,
 * deletion, role change): the client reconnects with a fresh token.
 */
@WebSocketGateway({ namespace: '/realtime' })
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RealtimeGateway.name);
  /** Per connection: closes it when its access token expires. */
  private readonly expiryTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly tokens: AccessTokenService,
    private readonly sessions: SessionService,
    private readonly access: CourseAccessService,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeService,
  ) {}

  afterInit(server: Namespace) {
    this.realtime.attach(server);
  }

  /**
   * Nest doesn't handle a rejected connection handler: an error here (e.g.
   * the database is briefly unreachable) would end the process.
   */
  async handleConnection(client: AuthedSocket) {
    try {
      await this.connect(client);
    } catch (error) {
      this.logger.warn(`Socket connection failed: ${(error as Error).message}`);
      client.emit('error', { message: 'Please reconnect' });
      client.disconnect(true);
    }
  }

  private async connect(client: AuthedSocket) {
    const auth = client.handshake.auth as { token?: unknown } | undefined;
    const header = client.handshake.headers.authorization;
    const token =
      typeof auth?.token === 'string'
        ? auth.token
        : header?.startsWith('Bearer ')
          ? header.slice(7)
          : null;

    const session = await this.tokens.session(token);
    if (!session || client.disconnected) {
      client.emit('error', { message: 'Invalid or expired token' });
      client.disconnect(true);
      return;
    }
    const { user, expiresAt } = session;
    // Same rule as the REST API: these roles set up 2FA before anything else.
    if (
      !user.twoFactorEnabled &&
      this.sessions.twoFactorRoles.includes(user.role)
    ) {
      client.emit('error', {
        message: translate(
          'Turn on two-factor authentication to continue (POST /auth/2fa/setup)',
          fromAcceptLanguage(client.handshake.headers['accept-language']) ??
            (isLocale(user.locale) ? user.locale : 'en'),
        ),
        code: 'TWO_FACTOR_SETUP_REQUIRED',
      });
      client.disconnect(true);
      return;
    }
    this.expiryTimers.set(
      client.id,
      setTimeout(
        () => {
          client.emit(RealtimeEvents.SESSION_EXPIRED, {});
          client.disconnect(true);
        },
        Math.min(Math.max(expiresAt - Date.now(), 0), MAX_TIMER_MS),
      ),
    );
    (client.data as { user?: AuthUser }).user = user;
    await client.join(
      user.sessionId
        ? [userRoom(user.id), sessionRoom(user.sessionId)]
        : userRoom(user.id),
    );
    // Signed out while joining? The disconnect may have missed this socket.
    if (
      user.sessionId &&
      !(await this.sessions.isSignedIn(user.id, user.sessionId))
    ) {
      client.emit(RealtimeEvents.SESSION_EXPIRED, {});
      client.disconnect(true);
      return;
    }
    client.emit(RealtimeEvents.READY, {
      userId: user.id,
      unreadNotifications: await this.notifications.unreadCount(user.id),
    });
  }

  handleDisconnect(client: AuthedSocket) {
    clearTimeout(this.expiryTimers.get(client.id));
    this.expiryTimers.delete(client.id);
  }

  /** Live Q&A / new lessons of a course (participants only). */
  @SubscribeMessage('course:join')
  async joinCourse(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { courseId?: unknown },
  ) {
    const user = userOf(client);
    const courseId = body?.courseId;
    const refuse = (error: string) => ({
      ok: false,
      error: translate(error, socketLocale(client)),
    });
    if (!user || typeof courseId !== 'string' || !isUUID(courseId)) {
      return refuse('courseId is required');
    }
    try {
      const access = await this.access.resolve(courseId, user);
      if (!access.hasFullAccess) return refuse('Enroll in this course first');
    } catch {
      return refuse('Course not found');
    }
    await client.join(courseRoom(courseId));
    return { ok: true, courseId };
  }

  @SubscribeMessage('course:leave')
  async leaveCourse(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { courseId?: unknown },
  ) {
    if (typeof body?.courseId === 'string') {
      await client.leave(courseRoom(body.courseId));
    }
    return { ok: true };
  }
}
