import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import axios from 'axios';
import * as bcrypt from 'bcrypt';
import { randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { OAuth2Client, TokenPayload } from 'google-auth-library';
import { MoreThan, Repository } from 'typeorm';
import { Role } from 'src/common/enums/role.enum';
import { DEFAULT_LOCALE, Locale } from 'src/common/i18n/locale';
import { MailService } from '../../infra/mail/mail.service';
import { User } from '../users/entities/user.entity';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import {
  ClientInfo,
  RefreshPayload,
  ROTATION_GRACE_MS,
  SessionService,
  SessionUser,
  sha256,
} from './session.service';
import { TwoFactorService } from './two-factor/two-factor.service';
import {
  ChangePasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';

const ACTIVATION_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const RESET_CODE_TTL_MS = 10 * 60 * 1000; // 10 min
const MAX_RESET_ATTEMPTS = 5;

interface SocialLogin {
  /** Role of an account created by this login (existing accounts keep theirs) */
  role?: Role.STUDENT | Role.INSTRUCTOR;
  client?: ClientInfo;
}

const safeEqual = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly googleClient: OAuth2Client;
  private readonly saltRounds: number;
  /** Used to keep login timing identical whether or not the email exists. */
  private readonly dummyHash: string;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly sessions: SessionService,
    private readonly twoFactor: TwoFactorService,
  ) {
    this.googleClient = new OAuth2Client(
      config.get<string>('GOOGLE_CLIENT_ID'),
    );
    this.saltRounds = Number(config.get('BCRYPT_SALT_ROUNDS', 10));
    this.dummyHash = bcrypt.hashSync(
      'dummy-password-for-timing',
      this.saltRounds,
    );
  }

  // ---------------------------------------------------------------------------
  // Registration & activation
  // ---------------------------------------------------------------------------

  async register(dto: RegisterDto, locale: Locale = DEFAULT_LOCALE) {
    const exists = await this.users.exists({ where: { email: dto.email } });
    if (exists) throw new ConflictException('Email already registered');

    const token = randomBytes(32).toString('hex');
    const user = this.users.create({
      email: dto.email,
      userName: dto.userName,
      role: dto.role ?? Role.STUDENT,
      locale: dto.locale ?? locale,
      password: await bcrypt.hash(dto.password, this.saltRounds),
      isConfirmed: false,
      activationTokenHash: sha256(token),
      activationTokenExpires: new Date(Date.now() + ACTIVATION_TTL_MS),
    });
    await this.users.save(user);

    await this.mail.sendVerificationEmail(user.email, user.userName, token);
    return {
      message: 'Account created. Please check your email to activate it.',
    };
  }

  async activateAccount(token: string) {
    const user = await this.users.findOne({
      where: {
        activationTokenHash: sha256(token),
        activationTokenExpires: MoreThan(new Date()),
      },
    });
    if (!user)
      throw new BadRequestException('Invalid or expired activation link');

    await this.users.update(user.id, {
      isConfirmed: true,
      activationTokenHash: null,
      activationTokenExpires: null,
    });
    return { message: 'Account activated successfully' };
  }

  async resendActivation(email: string) {
    const user = await this.users.findOne({ where: { email } });
    if (user && !user.isConfirmed) {
      const token = randomBytes(32).toString('hex');
      await this.users.update(user.id, {
        activationTokenHash: sha256(token),
        activationTokenExpires: new Date(Date.now() + ACTIVATION_TTL_MS),
      });
      await this.mail.sendVerificationEmail(user.email, user.userName, token);
    }
    // Same answer whether or not the email exists (no account enumeration).
    return {
      message:
        'If this email is registered and not yet activated, a new link has been sent.',
    };
  }

  // ---------------------------------------------------------------------------
  // Login / tokens
  // ---------------------------------------------------------------------------

  async login(dto: LoginDto, client: ClientInfo = {}) {
    const user = await this.users.findOne({
      where: { email: dto.email },
      select: {
        id: true,
        email: true,
        userName: true,
        role: true,
        isConfirmed: true,
        password: true,
        tokenVersion: true,
        suspendedAt: true,
        twoFactorEnabledAt: true,
      },
    });

    const passwordOk = await bcrypt.compare(
      dto.password,
      user?.password ?? this.dummyHash,
    );
    if (!user || !user.password || !passwordOk) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (!user.isConfirmed) {
      throw new ForbiddenException(
        'Please verify your email before logging in',
      );
    }
    this.assertNotSuspended(user);

    return this.finishLogin(user, client);
  }

  /** Tokens, or a 2FA challenge when the account has two-factor authentication on. */
  private finishLogin(user: SessionUser, client: ClientInfo) {
    return user.twoFactorEnabledAt
      ? this.twoFactor.challenge(user)
      : this.sessions.issueTokens(user, client);
  }

  private assertNotSuspended(user: Pick<User, 'suspendedAt'>) {
    if (user.suspendedAt) {
      throw new ForbiddenException('This account is suspended');
    }
  }

  /** A new pair for the same device (its session); the old refresh token stops working. */
  async refresh(refreshToken: string, client: ClientInfo = {}) {
    let payload: RefreshPayload;
    try {
      payload = await this.jwt.verifyAsync<RefreshPayload>(refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (payload.typ !== undefined && payload.typ !== 'refresh') {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const user = await this.users.findOne({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        userName: true,
        role: true,
        isConfirmed: true,
        tokenVersion: true,
        suspendedAt: true,
        twoFactorEnabledAt: true,
      },
    });
    if (
      !user ||
      !user.isConfirmed ||
      user.suspendedAt ||
      user.tokenVersion !== payload.tv
    ) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const hash = sha256(refreshToken);
    const session = await this.sessions.findForRefresh(
      user.id,
      payload.sid,
      hash,
    );
    if (!session && !payload.sid) {
      // A token from before sessions that was already rotated: replayed, so
      // assume it was stolen and end every session, as before sessions.
      this.logger.warn(`Refresh token reuse detected for user ${user.id}`);
      await this.sessions.revokeAllSessions(user.id);
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (!session || session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (!safeEqual(session.refreshTokenHash, hash)) {
      // Another tab (or a retry after a lost response) refreshed this device
      // a moment ago: not a theft.
      const justRotated =
        !!session.previousRefreshTokenHash &&
        safeEqual(session.previousRefreshTokenHash, hash) &&
        !!session.rotatedAt &&
        Date.now() - session.rotatedAt.getTime() < ROTATION_GRACE_MS;
      if (!justRotated) {
        // An already rotated token of this device was replayed: assume it
        // was stolen and sign that device out (the other devices go on).
        this.logger.warn(
          `Refresh token reuse detected for user ${user.id} (session ${session.id})`,
        );
        await this.sessions.end(user.id, session.id).catch(() => undefined);
      }
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    return this.sessions.issueTokens(user, client, session);
  }

  /** Signs this device out (tokens from before sessions: every device). */
  async logout(user: Pick<AuthUser, 'id' | 'sessionId'>) {
    if (!user.sessionId) return this.logoutEverywhere(user.id);
    await this.sessions.end(user.id, user.sessionId).catch(() => undefined);
    return { message: 'Logged out successfully' };
  }

  /** Signs every device out. */
  async logoutEverywhere(userId: string) {
    await this.sessions.revokeAllSessions(userId);
    return { message: 'Logged out of every device' };
  }

  /** Logout when only the (current) refresh token is left, e.g. the access token expired. */
  async logoutWithRefreshToken(refreshToken: string) {
    let payload: RefreshPayload;
    try {
      payload = await this.jwt.verifyAsync<RefreshPayload>(refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (payload.typ !== undefined && payload.typ !== 'refresh') {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    const user = await this.users.findOne({
      where: { id: payload.sub },
      select: { id: true, tokenVersion: true },
    });
    const hash = sha256(refreshToken);
    const session = user
      ? await this.sessions.findForRefresh(user.id, payload.sid, hash)
      : null;
    if (
      !user ||
      user.tokenVersion !== payload.tv ||
      !session ||
      !safeEqual(session.refreshTokenHash, hash)
    ) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    return this.logout({ id: user.id, sessionId: session.id });
  }

  // ---------------------------------------------------------------------------
  // Password reset / change
  // ---------------------------------------------------------------------------

  async forgotPassword(email: string) {
    const user = await this.users.findOne({ where: { email } });
    if (user) {
      const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      await this.users.update(user.id, {
        resetCodeHash: sha256(`${user.id}:${code}`),
        resetCodeExpires: new Date(Date.now() + RESET_CODE_TTL_MS),
        resetAttempts: 0,
      });
      await this.mail.sendPasswordResetCode(user.email, user.userName, code);
    }
    return {
      message: 'If this email is registered, a reset code has been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const invalid = new BadRequestException('Invalid or expired code');

    const user = await this.users.findOne({
      where: { email: dto.email },
      select: {
        id: true,
        resetCodeHash: true,
        resetCodeExpires: true,
        resetAttempts: true,
      },
    });
    if (
      !user?.resetCodeHash ||
      !user.resetCodeExpires ||
      user.resetCodeExpires < new Date()
    ) {
      throw invalid;
    }

    if (!safeEqual(user.resetCodeHash, sha256(`${user.id}:${dto.code}`))) {
      const attempts = user.resetAttempts + 1;
      // Too many wrong guesses: burn the code so it can't be brute-forced.
      await this.users.update(
        user.id,
        attempts >= MAX_RESET_ATTEMPTS
          ? { resetCodeHash: null, resetCodeExpires: null, resetAttempts: 0 }
          : { resetAttempts: attempts },
      );
      throw invalid;
    }

    await this.users.update(user.id, {
      password: await bcrypt.hash(dto.newPassword, this.saltRounds),
      resetCodeHash: null,
      resetCodeExpires: null,
      resetAttempts: 0,
      isConfirmed: true, // receiving the code proves ownership of the email
    });
    await this.sessions.revokeAllSessions(user.id);

    return { message: 'Password reset successfully. Please log in again.' };
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    client: ClientInfo = {},
  ) {
    const user = await this.users.findOneOrFail({
      where: { id: userId },
      select: { id: true, password: true },
    });

    // Accounts created with Google / GitHub set their first password through
    // the emailed reset code: a stolen session alone must never be enough to
    // add a password (a way in that outlives the session).
    if (!user.password) {
      throw new ForbiddenException(
        'Set your first password with POST /auth/forgot-password: the emailed code proves the account is yours',
      );
    }
    const ok =
      dto.currentPassword &&
      (await bcrypt.compare(dto.currentPassword, user.password));
    if (!ok) throw new BadRequestException('Current password is incorrect');

    await this.users.update(userId, {
      password: await bcrypt.hash(dto.newPassword, this.saltRounds),
    });
    await this.users.increment({ id: userId }, 'tokenVersion', 1);
    await this.sessions.sessionsRevoked(userId);

    // Every other session is now invalid; hand this client a fresh pair.
    return {
      message: 'Password changed successfully',
      ...(await this.sessions.reissue(userId, client)),
    };
  }

  // ---------------------------------------------------------------------------
  // OAuth (token obtained by the frontend, verified here)
  // ---------------------------------------------------------------------------

  async googleLogin(
    idToken: string,
    locale: Locale = DEFAULT_LOCALE,
    options: SocialLogin = {},
  ) {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    if (!clientId)
      throw new ServiceUnavailableException('Google login is not configured');

    let payload: TokenPayload | undefined;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken,
        audience: clientId,
      });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Invalid Google token');
    }
    if (!payload?.email || !payload.email_verified) {
      throw new UnauthorizedException('Google account email is not verified');
    }

    return this.loginWithVerifiedEmail(
      payload.email.toLowerCase(),
      payload.name,
      locale,
      options,
    );
  }

  async githubLogin(
    accessToken: string,
    locale: Locale = DEFAULT_LOCALE,
    options: SocialLogin = {},
  ) {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
    };

    let profile: { name?: string; login: string };
    let emails: { email: string; primary: boolean; verified: boolean }[];
    try {
      [{ data: profile }, { data: emails }] = await Promise.all([
        axios.get('https://api.github.com/user', { headers, timeout: 5000 }),
        axios.get('https://api.github.com/user/emails', {
          headers,
          timeout: 5000,
        }),
      ]);
    } catch {
      throw new UnauthorizedException('Invalid GitHub token');
    }

    const primary = Array.isArray(emails)
      ? emails.find((e) => e.primary && e.verified)
      : undefined;
    if (!primary)
      throw new UnauthorizedException(
        'GitHub account has no verified primary email',
      );

    return this.loginWithVerifiedEmail(
      primary.email.toLowerCase(),
      profile.name || profile.login,
      locale,
      options,
    );
  }

  private async loginWithVerifiedEmail(
    email: string,
    name: string | undefined,
    locale: Locale,
    { role = Role.STUDENT, client = {} }: SocialLogin,
  ) {
    let user = await this.users.findOne({
      where: { email },
      select: {
        id: true,
        email: true,
        userName: true,
        role: true,
        isConfirmed: true,
        tokenVersion: true,
        suspendedAt: true,
        twoFactorEnabledAt: true,
      },
    });
    if (user) this.assertNotSuspended(user);

    if (!user) {
      user = await this.users.save(
        this.users.create({
          email,
          userName: (name || email.split('@')[0]).slice(0, 50),
          password: null,
          // Chosen on the sign-up screen; never admin (see the DTOs)
          role: role === Role.INSTRUCTOR ? Role.INSTRUCTOR : Role.STUDENT,
          locale,
          isConfirmed: true,
        }),
      );
      user.tokenVersion = 0;
    } else if (!user.isConfirmed) {
      // Someone registered this email with a password but never verified it.
      // The provider just proved the real owner is here: drop that unverified
      // password so a squatter can't keep access (pre-hijacking protection).
      await this.users.update(user.id, {
        isConfirmed: true,
        password: null,
        activationTokenHash: null,
        activationTokenExpires: null,
      });
      await this.users.increment({ id: user.id }, 'tokenVersion', 1);
      user.tokenVersion += 1;
    }

    return this.finishLogin(user, client);
  }
}
