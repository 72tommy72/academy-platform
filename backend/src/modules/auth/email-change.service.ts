import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { randomInt, timingSafeEqual } from 'crypto';
import { Repository } from 'typeorm';
import { isLocale, DEFAULT_LOCALE } from 'src/common/i18n/locale';
import { MailService } from '../../infra/mail/mail.service';
import { User } from '../users/entities/user.entity';
import { ChangeEmailDto } from './dto/auth.dto';
import { ClientInfo, SessionService, sha256 } from './session.service';
import { TwoFactorService } from './two-factor/two-factor.service';

const CODE_TTL_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const safeEqual = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Nothing pending any more. */
const CLEARED = {
  pendingEmail: null,
  emailChangeCodeHash: null,
  emailChangeExpires: null,
  emailChangeAttempts: 0,
};

/**
 * Changing the account's email in two steps: the owner proves it's them
 * (password, and a 2FA code when it's on), a 6-digit code goes to the new
 * address, and entering it makes the change. The old address is warned and
 * every other session ends (like a password change).
 */
@Injectable()
export class EmailChangeService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly twoFactor: TwoFactorService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
  ) {}

  async request(userId: string, dto: ChangeEmailDto) {
    const user = await this.users.findOneOrFail({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        userName: true,
        password: true,
        locale: true,
      },
    });
    if (dto.newEmail === user.email) {
      throw new BadRequestException('This is already your email');
    }
    if (!user.password) {
      throw new ForbiddenException(
        'Set a password first (POST /auth/forgot-password), then change your email',
      );
    }
    if (!(await bcrypt.compare(dto.password, user.password))) {
      throw new ForbiddenException('Wrong password');
    }
    await this.twoFactor.confirmIfEnabled(userId, dto);
    if (await this.users.exists({ where: { email: dto.newEmail } })) {
      throw new ConflictException('Email already registered');
    }

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    await this.users.update(userId, {
      pendingEmail: dto.newEmail,
      emailChangeCodeHash: this.hash(userId, dto.newEmail, code),
      emailChangeExpires: expiresAt,
      emailChangeAttempts: 0,
    });
    await this.mail.sendEmailChangeCode(
      dto.newEmail,
      user.userName,
      code,
      isLocale(user.locale) ? user.locale : DEFAULT_LOCALE,
    );
    return {
      message:
        'We sent a code to your new email. Enter it to confirm the change.',
      pendingEmail: dto.newEmail,
      expiresAt,
    };
  }

  /** The change waiting for its code, if any (e.g. after the app restarts). */
  async status(userId: string) {
    const user = await this.users.findOneOrFail({
      where: { id: userId },
      select: { id: true, pendingEmail: true, emailChangeExpires: true },
    });
    const waiting =
      !!user.pendingEmail &&
      !!user.emailChangeExpires &&
      user.emailChangeExpires > new Date();
    return {
      pendingEmail: waiting ? user.pendingEmail : null,
      expiresAt: waiting ? user.emailChangeExpires : null,
    };
  }

  async cancel(userId: string) {
    await this.users.update(userId, CLEARED);
    return { message: 'Email change cancelled' };
  }

  async confirm(userId: string, code: string, client: ClientInfo = {}) {
    const invalid = new BadRequestException('Invalid or expired code');
    const user = await this.users.findOneOrFail({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        userName: true,
        locale: true,
        pendingEmail: true,
        emailChangeCodeHash: true,
        emailChangeExpires: true,
        emailChangeAttempts: true,
      },
    });
    const newEmail = user.pendingEmail;
    if (
      !newEmail ||
      !user.emailChangeCodeHash ||
      !user.emailChangeExpires ||
      user.emailChangeExpires < new Date()
    ) {
      throw invalid;
    }
    if (
      !safeEqual(user.emailChangeCodeHash, this.hash(user.id, newEmail, code))
    ) {
      // Counted atomically (parallel guesses included); too many wrong
      // guesses burn the code so it can't be brute-forced.
      const counted = await this.users
        .createQueryBuilder()
        .update(User)
        .set({ emailChangeAttempts: () => '"emailChangeAttempts" + 1' })
        .where('id = :id', { id: user.id })
        .returning('"emailChangeAttempts"')
        .execute();
      const rows = counted.raw as { emailChangeAttempts: number }[];
      if ((rows[0]?.emailChangeAttempts ?? MAX_ATTEMPTS) >= MAX_ATTEMPTS) {
        await this.users.update(user.id, CLEARED);
      }
      throw invalid;
    }
    // Someone may have signed up with that address in the meantime.
    if (await this.users.exists({ where: { email: newEmail } })) {
      await this.users.update(user.id, CLEARED);
      throw new ConflictException('Email already registered');
    }

    await this.users.update(user.id, {
      email: newEmail,
      isConfirmed: true, // the code proves they own the new address
      ...CLEARED,
      // A reset code sent to the old address stops working
      resetCodeHash: null,
      resetCodeExpires: null,
      resetAttempts: 0,
    });
    // Like a password change: every other session ends, this one continues.
    await this.sessions.revokeAllSessions(user.id);
    await this.mail.sendEmailChanged(
      user.email,
      user.userName,
      { newEmail, byAdmin: false, toNewAddress: false },
      isLocale(user.locale) ? user.locale : DEFAULT_LOCALE,
    );
    return {
      message: 'Your email was changed',
      email: newEmail,
      ...(await this.sessions.reissue(user.id, client)),
    };
  }

  private hash(userId: string, email: string, code: string) {
    return sha256(`${userId}:${email}:${code}`);
  }
}
