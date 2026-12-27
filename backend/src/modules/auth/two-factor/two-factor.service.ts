import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import * as QRCode from 'qrcode';
import { Repository } from 'typeorm';
import { SecretBox } from 'src/common/crypto/secret-box';
import { MailService } from '../../../infra/mail/mail.service';
import { User } from '../../users/entities/user.entity';
import {
  ClientInfo,
  SessionService,
  SessionUser,
  sha256,
} from '../session.service';
import { generateTotpSecret, matchTotp, otpauthUrl } from './totp';

const CHALLENGE_TTL_SECONDS = 5 * 60;
const MAX_FAILED_CODES = 5;
const LOCK_MINUTES = 15;
const RECOVERY_CODES = 10;
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

interface ChallengePayload {
  sub: string;
  tv: number;
  typ: '2fa';
}

export interface TwoFactorCode {
  /** 6 digits from the authenticator app */
  code?: string;
  /** One of the recovery codes (works once) */
  recoveryCode?: string;
}

const normalizeRecovery = (code: string) =>
  code.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Two-factor authentication with an authenticator app (TOTP):
 *  setup -> enable (with a first code; returns recovery codes) -> every login
 *  answers with a short-lived challenge that /auth/2fa/verify exchanges for
 *  tokens. Codes work once; 5 wrong codes lock the account's 2FA for 15 min.
 */
@Injectable()
export class TwoFactorService {
  private readonly box: SecretBox;
  private readonly challengeSecret: string;
  private readonly issuer: string;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
    config: ConfigService,
  ) {
    // Production requires a dedicated key (env validation); development falls
    // back to one derived from the refresh secret.
    this.box = new SecretBox(
      config.get<string>('TWO_FACTOR_ENCRYPTION_KEY') ||
        `dev-only:${config.getOrThrow<string>('JWT_REFRESH_SECRET')}`,
    );
    // Never the access-token secret itself: a challenge must not work as an access token.
    this.challengeSecret = createHash('sha256')
      .update(`2fa-challenge:${config.getOrThrow<string>('JWT_ACCESS_SECRET')}`)
      .digest('hex');
    this.issuer = config.get<string>(
      'TWO_FACTOR_ISSUER',
      config.get<string>('APP_NAME', 'Online Learning Platform'),
    );
  }

  // ---------------------------------------------------------------------------
  // Setup
  // ---------------------------------------------------------------------------

  /** A new secret for the authenticator app (replaces an unfinished setup). */
  async setup(userId: string, password?: string) {
    const user = await this.load(userId);
    if (user.twoFactorEnabledAt) {
      throw new ConflictException('Two-factor authentication is already on');
    }
    await this.checkPassword(user, password, true);
    const secret = generateTotpSecret();
    await this.users.update(userId, {
      twoFactorSecret: this.box.seal(secret),
    });
    const url = otpauthUrl(secret, user.email, this.issuer);
    return {
      secret,
      otpauthUrl: url,
      qrCode: await QRCode.toDataURL(url, { margin: 1, width: 240 }),
    };
  }

  /** Turns 2FA on with a first code: returns the recovery codes (shown once) and fresh tokens. */
  async enable(
    userId: string,
    code: string,
    password?: string,
    client: ClientInfo = {},
  ) {
    const user = await this.load(userId);
    if (user.twoFactorEnabledAt) {
      throw new ConflictException('Two-factor authentication is already on');
    }
    await this.checkPassword(user, password, true);
    if (!user.twoFactorSecret) {
      throw new BadRequestException(
        'Start with POST /auth/2fa/setup and scan the QR code',
      );
    }
    const step = matchTotp(this.box.open(user.twoFactorSecret), code);
    if (step === null) throw new BadRequestException('Invalid code');

    const recoveryCodes = this.newRecoveryCodes();
    await this.users.update(userId, {
      twoFactorEnabledAt: new Date(),
      twoFactorRecoveryCodes: recoveryCodes.map((c) =>
        sha256(normalizeRecovery(c)),
      ),
      twoFactorLastStep: step,
      twoFactorFailedAttempts: 0,
      twoFactorLockedUntil: null,
    });
    await this.mail.sendTwoFactorChanged(user.email, user.userName, true);
    // Sessions opened before (possibly by someone else) end here.
    await this.sessions.revokeAllSessions(userId);
    return { recoveryCodes, ...(await this.sessions.reissue(userId, client)) };
  }

  /**
   * For sensitive changes (e.g. the account's email): when the account has
   * 2FA on, a valid code (or recovery code) is required too.
   */
  async confirmIfEnabled(userId: string, dto: TwoFactorCode) {
    const user = await this.load(userId);
    if (user.twoFactorEnabledAt) await this.verify(user, dto);
  }

  async disable(userId: string, dto: TwoFactorCode & { password?: string }) {
    const user = await this.load(userId);
    if (!user.twoFactorEnabledAt) {
      throw new ConflictException('Two-factor authentication is not on');
    }
    if (this.sessions.twoFactorRoles.includes(user.role)) {
      throw new ForbiddenException(
        'Two-factor authentication is required for your role',
      );
    }
    await this.checkPassword(user, dto.password);
    await this.verify(user, dto);
    await this.users.update(userId, {
      twoFactorEnabledAt: null,
      twoFactorSecret: null,
      twoFactorRecoveryCodes: [],
      twoFactorLastStep: null,
      twoFactorFailedAttempts: 0,
      twoFactorLockedUntil: null,
    });
    await this.mail.sendTwoFactorChanged(user.email, user.userName, false);
    return { message: 'Two-factor authentication turned off' };
  }

  /**
   * [Admin] Turns 2FA off for someone who lost their authenticator app and
   * recovery codes (or whose account was taken over). Every session ends;
   * roles that require 2FA set it up again at their next request.
   */
  async adminReset(userId: string, admin: { id: string }) {
    if (userId === admin.id) {
      throw new ForbiddenException(
        "You can't reset your own two-factor authentication: ask another admin",
      );
    }
    const user = await this.users.findOne({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        userName: true,
        twoFactorEnabledAt: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');
    if (!user.twoFactorEnabledAt) {
      throw new ConflictException('Two-factor authentication is not on');
    }
    await this.users.update(userId, {
      twoFactorEnabledAt: null,
      twoFactorSecret: null,
      twoFactorRecoveryCodes: [],
      twoFactorLastStep: null,
      twoFactorFailedAttempts: 0,
      twoFactorLockedUntil: null,
    });
    await this.sessions.revokeAllSessions(userId);
    await this.mail.sendTwoFactorChanged(user.email, user.userName, false);
    return { message: 'Two-factor authentication turned off', id: userId };
  }

  /** New recovery codes (the old ones stop working). */
  async regenerateRecoveryCodes(userId: string, dto: TwoFactorCode) {
    const user = await this.load(userId);
    if (!user.twoFactorEnabledAt) {
      throw new ConflictException('Two-factor authentication is not on');
    }
    await this.verify(user, dto);
    const recoveryCodes = this.newRecoveryCodes();
    await this.users.update(userId, {
      twoFactorRecoveryCodes: recoveryCodes.map((c) =>
        sha256(normalizeRecovery(c)),
      ),
    });
    return { recoveryCodes };
  }

  // ---------------------------------------------------------------------------
  // Login
  // ---------------------------------------------------------------------------

  /** What a password / OAuth login returns for an account with 2FA on. */
  async challenge(user: SessionUser) {
    const payload: ChallengePayload = {
      sub: user.id,
      tv: user.tokenVersion,
      typ: '2fa',
    };
    return {
      twoFactorRequired: true as const,
      challengeToken: await this.jwt.signAsync(payload, {
        secret: this.challengeSecret,
        expiresIn: CHALLENGE_TTL_SECONDS,
      }),
      expiresIn: CHALLENGE_TTL_SECONDS,
    };
  }

  /** Second step of the login: challenge + code -> tokens. */
  async completeLogin(
    challengeToken: string,
    dto: TwoFactorCode,
    client: ClientInfo = {},
  ) {
    let payload: ChallengePayload;
    try {
      payload = await this.jwt.verifyAsync<ChallengePayload>(challengeToken, {
        secret: this.challengeSecret,
      });
    } catch {
      throw new UnauthorizedException('The login expired, sign in again');
    }
    const user = await this.load(payload.sub).catch(() => null);
    if (
      payload.typ !== '2fa' ||
      !user ||
      !user.twoFactorEnabledAt ||
      !user.isConfirmed ||
      user.suspendedAt ||
      user.tokenVersion !== payload.tv
    ) {
      throw new UnauthorizedException('The login expired, sign in again');
    }
    await this.verify(user, dto);
    return this.sessions.issueTokens(user, client);
  }

  // ---------------------------------------------------------------------------

  /**
   * Checks a TOTP code (once per time step) or consumes a recovery code.
   *
   * Every check first takes one of MAX_FAILED_CODES attempts atomically, so
   * parallel requests can't try more codes than that; the last attempt sets
   * the lock, and a correct code lifts it. An expired lock starts a new
   * series (the counter never grows past the limit).
   */
  private async verify(user: User, dto: TwoFactorCode) {
    if (!dto.code && !dto.recoveryCode) {
      throw new BadRequestException(
        'Send the code from your authenticator app',
      );
    }
    const expired =
      '"twoFactorLockedUntil" IS NOT NULL AND "twoFactorLockedUntil" <= now()';
    const attempt = await this.users
      .createQueryBuilder()
      .update(User)
      .set({
        twoFactorFailedAttempts: () =>
          `CASE WHEN ${expired} THEN 1 ELSE "twoFactorFailedAttempts" + 1 END`,
        twoFactorLockedUntil: () =>
          `CASE WHEN (CASE WHEN ${expired} THEN 1 ELSE "twoFactorFailedAttempts" + 1 END) >= :max
                THEN now() + make_interval(mins => :minutes) ELSE NULL END`,
      })
      .where('id = :id', { id: user.id })
      .andWhere(
        `("twoFactorLockedUntil" IS NULL OR "twoFactorLockedUntil" <= now())`,
      )
      .andWhere(`("twoFactorFailedAttempts" < :max OR ${expired})`)
      .setParameters({ max: MAX_FAILED_CODES, minutes: LOCK_MINUTES })
      .execute();
    if (!attempt.affected) {
      throw new HttpException(
        `Too many wrong codes: try again in ${LOCK_MINUTES} minutes`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    let ok = false;
    if (dto.code && user.twoFactorSecret) {
      const step = matchTotp(this.box.open(user.twoFactorSecret), dto.code);
      if (step !== null) {
        // Atomic: the same code (or an older one) can't be used again.
        const result = await this.users
          .createQueryBuilder()
          .update(User)
          .set({ twoFactorLastStep: step })
          .where('id = :id', { id: user.id })
          .andWhere(
            '("twoFactorLastStep" IS NULL OR "twoFactorLastStep" < :step)',
            { step },
          )
          .execute();
        ok = !!result.affected;
      }
    } else if (dto.recoveryCode) {
      const hash = sha256(normalizeRecovery(dto.recoveryCode));
      // Atomic: removed only if still there, so each code works once.
      // (Not a raw query: for UPDATE, TypeORM returns [rows, count].)
      const result = await this.users
        .createQueryBuilder()
        .update(User)
        .set({
          twoFactorRecoveryCodes: () =>
            'array_remove("twoFactorRecoveryCodes", :hash)',
        })
        .where('id = :id', { id: user.id })
        .andWhere(':hash = ANY("twoFactorRecoveryCodes")')
        .setParameter('hash', hash)
        .execute();
      ok = !!result.affected;
    }

    if (!ok) throw new BadRequestException('Invalid code');
    await this.users.update(user.id, {
      twoFactorFailedAttempts: 0,
      twoFactorLockedUntil: null,
    });
  }

  /**
   * `required`: accounts without a password (Google / GitHub sign-ups) must
   * set one first — through the emailed reset code, which proves they own
   * the email — so a stolen access token alone can never enroll 2FA.
   */
  private async checkPassword(user: User, password?: string, required = false) {
    if (required && !user.password) {
      throw new ForbiddenException(
        'Set a password first (POST /auth/forgot-password), then turn on two-factor authentication',
      );
    }
    if (
      user.password &&
      !(password && (await bcrypt.compare(password, user.password)))
    ) {
      throw new ForbiddenException('Wrong password');
    }
  }

  private newRecoveryCodes() {
    return Array.from({ length: RECOVERY_CODES }, () => {
      const chars = [...randomBytes(10)].map(
        (b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length],
      );
      return `${chars.slice(0, 5).join('')}-${chars.slice(5).join('')}`;
    });
  }

  private load(userId: string) {
    return this.users.findOneOrFail({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        userName: true,
        role: true,
        password: true,
        isConfirmed: true,
        suspendedAt: true,
        tokenVersion: true,
        twoFactorEnabledAt: true,
        twoFactorSecret: true,
        twoFactorFailedAttempts: true,
        twoFactorLockedUntil: true,
      },
    });
  }
}
