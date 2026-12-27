import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { Request } from 'express';
import { MoreThan, Repository } from 'typeorm';
import {
  Events,
  SessionEndedEvent,
  SessionsRevokedEvent,
} from 'src/common/events';
import { JobsService } from 'src/infra/jobs/jobs.service';
import { User } from '../users/entities/user.entity';
import { JwtPayload } from './access-token.service';
import { AuthSession } from './entities/auth-session.entity';

export interface RefreshPayload {
  sub: string;
  tv: number;
  jti: string;
  /** The session (device); absent on tokens issued before sessions existed */
  sid?: string;
  /** "refresh" (absent on older tokens): never accepted as an access token */
  typ?: 'refresh';
}

/** A refresh token presented again this soon after its rotation is a race, not a theft. */
export const ROTATION_GRACE_MS = 30_000;

export type SessionUser = Pick<
  User,
  'id' | 'email' | 'userName' | 'role' | 'tokenVersion'
> &
  Partial<Pick<User, 'twoFactorEnabledAt'>>;

/** Who is signing in: shown in the list of signed-in devices. */
export interface ClientInfo {
  deviceName?: string | null;
  userAgent?: string | null;
  ip?: string | null;
}

export const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

/** Signed-in devices kept per account (the least recently used go first). */
const MAX_SESSIONS_PER_USER = 20;

const clip = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

/** The device of a request: `X-Device-Name` (sent by the apps), User-Agent, IP. */
export const clientInfo = (req: Request): ClientInfo => ({
  deviceName: clip(req.headers['x-device-name'], 100),
  userAgent: clip(req.headers['user-agent'], 300),
  ip: clip(req.ip, 64),
});

/**
 * Issues token pairs and ends sessions. Shared by login, OAuth and 2FA.
 *
 * Every sign-in opens a session (one per device) with its own refresh
 * token, rotated on each refresh. Access and refresh tokens carry the
 * session id (`sid`): ending a session invalidates both at once, without
 * touching the user's other devices. `tokenVersion` still ends every
 * session at once (password change, suspension, logout everywhere...).
 */
@Injectable()
export class SessionService implements OnModuleInit {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(AuthSession)
    private readonly sessions: Repository<AuthSession>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly events: EventEmitter2,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit() {
    this.jobs.every('auth.purge-sessions', 6 * 3600_000, async () => {
      await this.purgeExpired();
    });
  }

  /** Roles that must use two-factor authentication (TWO_FACTOR_REQUIRED_ROLES). */
  get twoFactorRoles(): string[] {
    return this.config
      .get<string>('TWO_FACTOR_REQUIRED_ROLES', '')
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
  }

  /**
   * A token pair. Without `session`: a new sign-in (a new session). With it:
   * a refresh of that session (its refresh token is replaced).
   */
  async issueTokens(
    user: SessionUser,
    client: ClientInfo = {},
    session?: AuthSession,
  ) {
    const sessionId = session?.id ?? (await this.open(user.id));
    const accessPayload: JwtPayload = {
      sub: user.id,
      role: user.role,
      tv: user.tokenVersion,
      sid: sessionId,
    };
    const refreshPayload: RefreshPayload = {
      sub: user.id,
      tv: user.tokenVersion,
      jti: randomBytes(16).toString('hex'),
      sid: sessionId,
      typ: 'refresh',
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(accessPayload, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.config.get('JWT_ACCESS_EXPIRES_IN', '15m'),
      }),
      this.jwt.signAsync(refreshPayload, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.config.get('JWT_REFRESH_EXPIRES_IN', '7d'),
      }),
    ]);
    const { exp } = this.jwt.decode<{ exp: number }>(refreshToken);

    const update = this.sessions
      .createQueryBuilder()
      .update()
      .set({
        refreshTokenHash: sha256(refreshToken),
        expiresAt: new Date(exp * 1000),
        lastUsedAt: () => 'now()',
        ...(session && {
          previousRefreshTokenHash: session.refreshTokenHash,
          rotatedAt: () => 'now()',
        }),
        ...(client.deviceName && { deviceName: client.deviceName }),
        ...(client.userAgent && { userAgent: client.userAgent }),
        ...(client.ip && { ip: client.ip }),
      })
      .where('id = :id', { id: sessionId });
    // A refresh only wins if nobody rotated this session meanwhile.
    if (session) {
      update.andWhere('"refreshTokenHash" = :previous', {
        previous: session.refreshTokenHash,
      });
    }
    const { affected } = await update.execute();
    if (!affected) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    await this.users.update(user.id, { lastLogin: new Date() });

    return {
      accessToken,
      refreshToken,
      sessionId,
      user: {
        id: user.id,
        email: user.email,
        userName: user.userName,
        role: user.role,
      },
      // The account must turn on 2FA before using the API (see TwoFactorGuard)
      ...(this.twoFactorRoles.includes(user.role) &&
        !user.twoFactorEnabledAt && { twoFactorSetupRequired: true }),
    };
  }

  /** A new session row (its refresh token is set right after). */
  private async open(userId: string) {
    const { identifiers } = await this.sessions.insert({
      userId,
      // Placeholder until the first refresh token is stored (unique, never valid).
      refreshTokenHash: `pending:${randomBytes(20).toString('hex')}`,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const id = (identifiers[0] as { id: string }).id;
    // Keep the most recently used devices only (the others are signed out).
    const evicted = await this.sessions
      .createQueryBuilder()
      .delete()
      .where(
        `"userId" = :userId AND id NOT IN (
           SELECT id FROM auth_sessions WHERE "userId" = :userId
            ORDER BY "lastUsedAt" DESC LIMIT :max)`,
        { userId, max: MAX_SESSIONS_PER_USER },
      )
      .returning(['id', 'userId'])
      .execute();
    await this.ended(evicted.raw as { id: string; userId: string }[]);
    return id;
  }

  /**
   * The session a refresh token belongs to. Tokens from before sessions (no
   * session id) are found by their hash, current or just replaced.
   */
  findForRefresh(userId: string, sessionId: string | undefined, hash: string) {
    return this.sessions.findOne({
      where: sessionId
        ? { id: sessionId, userId }
        : [
            { userId, refreshTokenHash: hash },
            { userId, previousRefreshTokenHash: hash },
          ],
    });
  }

  /** Whether a device is still signed in (checked again after a socket joins its rooms). */
  isSignedIn(userId: string, sessionId: string) {
    return this.sessions.exists({
      where: { id: sessionId, userId, expiresAt: MoreThan(new Date()) },
    });
  }

  /** Live connections and pushes of sessions that went away end too. */
  private async ended(rows: { id: string; userId: string }[]) {
    for (const row of rows) {
      await this.events.emitAsync(Events.SESSION_ENDED, {
        userId: row.userId,
        sessionId: row.id,
      } satisfies SessionEndedEvent);
    }
  }

  /** Signed-in devices, most recent first. */
  async list(userId: string, currentSessionId?: string) {
    const rows = await this.sessions.find({
      where: { userId },
      order: { lastUsedAt: 'DESC' },
    });
    const now = Date.now();
    return rows
      .filter((s) => s.expiresAt.getTime() > now)
      .map((s) => ({
        id: s.id,
        deviceName: s.deviceName,
        userAgent: s.userAgent,
        ip: s.ip,
        createdAt: s.createdAt,
        lastUsedAt: s.lastUsedAt,
        expiresAt: s.expiresAt,
        current: s.id === currentSessionId,
      }));
  }

  /** Signs one device out: its tokens stop working, its sockets and pushes end. */
  async end(userId: string, sessionId: string) {
    const { affected } = await this.sessions.delete({ id: sessionId, userId });
    if (!affected) throw new NotFoundException('Session not found');
    await this.events.emitAsync(Events.SESSION_ENDED, {
      userId,
      sessionId,
    } satisfies SessionEndedEvent);
    return { message: 'Signed out of this device', id: sessionId };
  }

  /** Every session ends: refresh tokens dropped, access tokens and sockets invalid. */
  async revokeAllSessions(userId: string) {
    await this.users.increment({ id: userId }, 'tokenVersion', 1);
    await this.sessionsRevoked(userId);
  }

  /** Open WebSocket connections end too (the REST API checks tokenVersion itself). */
  async sessionsRevoked(userId: string) {
    await this.events.emitAsync(Events.SESSIONS_REVOKED, {
      userId,
    } satisfies SessionsRevokedEvent);
  }

  /** Whatever ended every session (here or in UsersService): drop the rows. */
  @OnEvent(Events.SESSIONS_REVOKED)
  async dropSessions({ userId }: SessionsRevokedEvent) {
    try {
      await this.sessions.delete({ userId });
    } catch (error) {
      this.logger.warn(
        `Could not drop the sessions of ${userId}: ${(error as Error).message}`,
      );
    }
  }

  /** A fresh pair (a new session) for this client after its other sessions were revoked. */
  async reissue(userId: string, client: ClientInfo = {}) {
    const fresh = await this.users.findOneOrFail({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        userName: true,
        role: true,
        tokenVersion: true,
        twoFactorEnabledAt: true,
      },
    });
    return this.issueTokens(fresh, client);
  }

  /** Expired sessions (refresh token past its expiry) are forgotten. */
  async purgeExpired() {
    const purged = await this.sessions
      .createQueryBuilder()
      .delete()
      .where('"expiresAt" < now()')
      .returning(['id', 'userId'])
      .execute();
    const rows = purged.raw as { id: string; userId: string }[];
    await this.ended(rows);
    return rows.length;
  }
}
