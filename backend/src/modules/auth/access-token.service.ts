import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { User } from '../users/entities/user.entity';

export interface JwtPayload {
  sub: string; // user id
  role: string;
  tv: number; // token version
  /** Session (signed-in device); absent on tokens issued before sessions existed */
  sid?: string;
  /** Only on other kinds of tokens (e.g. "2fa" challenges): never an access token */
  typ?: string;
}

/**
 * The single place that decides whether an access token is still good:
 * valid signature and expiry, and a user that still exists, is confirmed,
 * isn't suspended and hasn't logged out since (tokenVersion). Used by the
 * HTTP guard (JwtStrategy) and the WebSocket gateway.
 */
@Injectable()
export class AccessTokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  /** The user behind a raw access token, or null. */
  async verify(token: string | undefined | null): Promise<AuthUser | null> {
    return (await this.session(token))?.user ?? null;
  }

  /** Same, plus when the token expires (WebSocket connections end then). */
  async session(
    token: string | undefined | null,
  ): Promise<{ user: AuthUser; expiresAt: number } | null> {
    if (!token) return null;
    try {
      const payload = await this.jwt.verifyAsync<JwtPayload & { exp?: number }>(
        token,
        { secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET') },
      );
      const user = await this.userFor(payload);
      return user ? { user, expiresAt: (payload.exp ?? 0) * 1000 } : null;
    } catch {
      return null;
    }
  }

  /** Checks the session state behind an already verified payload. */
  async userFor(payload: JwtPayload): Promise<AuthUser | null> {
    if (payload.typ) return null;
    // One query: the user, and whether the token's session (device) is still
    // signed in.
    const qb = this.users
      .createQueryBuilder('u')
      .select([
        'u.id',
        'u.email',
        'u.role',
        'u.isConfirmed',
        'u.tokenVersion',
        'u.suspendedAt',
        'u.locale',
        'u.twoFactorEnabledAt',
      ])
      .where('u.id = :id', { id: payload.sub });
    if (payload.sid) {
      qb.addSelect(
        `EXISTS (SELECT 1 FROM auth_sessions s
                  WHERE s.id = :sid AND s."userId" = u.id AND s."expiresAt" > now())`,
        'signedIn',
      ).setParameter('sid', payload.sid);
    }
    const { entities, raw } = await qb.getRawAndEntities<{
      signedIn?: boolean;
    }>();
    const user = entities[0];
    if (
      !user ||
      !user.isConfirmed ||
      user.suspendedAt ||
      user.tokenVersion !== payload.tv ||
      (payload.sid && !raw[0]?.signedIn)
    ) {
      return null;
    }
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      locale: user.locale,
      twoFactorEnabled: !!user.twoFactorEnabledAt,
      ...(payload.sid && { sessionId: payload.sid }),
    };
  }
}
