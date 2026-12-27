import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';
import { Role } from 'src/common/enums/role.enum';
import { MailService } from '../../infra/mail/mail.service';
import { User } from '../users/entities/user.entity';
import { AuthService } from './auth.service';
import { JobsService } from '../../infra/jobs/jobs.service';
import { AuthSession } from './entities/auth-session.entity';
import { SessionService } from './session.service';
import { TwoFactorService } from './two-factor/two-factor.service';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

const CONFIG: Record<string, unknown> = {
  JWT_ACCESS_SECRET: 'unit_access_secret_0123456789abcdef0123456789',
  JWT_REFRESH_SECRET: 'unit_refresh_secret_0123456789abcdef0123456789',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
  BCRYPT_SALT_ROUNDS: 4, // fast hashing in tests
};

type Row = Partial<AuthSession> & { id: string };

const matches = (row: Row, where: Record<string, unknown>) =>
  Object.entries(where).every(([k, v]) => row[k as keyof Row] === v);

/** In-memory auth_sessions with the few repository calls SessionService makes. */
function fakeSessions(rows: Map<string, Row>) {
  let next = 0;
  return {
    insert: jest.fn((value: Partial<AuthSession>) => {
      const id = `s${++next}`;
      rows.set(id, { ...value, id });
      return Promise.resolve({ identifiers: [{ id }] });
    }),
    query: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(
        [...rows.values()].find((r) => matches(r, where)) ?? null,
      ),
    ),
    delete: jest.fn((where: Record<string, unknown>) => {
      let affected = 0;
      for (const [id, row] of rows) {
        if (matches(row, where)) {
          rows.delete(id);
          affected++;
        }
      }
      return Promise.resolve({ affected });
    }),
    createQueryBuilder: () => {
      const state: {
        mode?: 'update' | 'delete';
        set?: Partial<AuthSession>;
        id?: string;
        previous?: string;
      } = {};
      const qb = {
        update: () => ((state.mode = 'update'), qb),
        delete: () => ((state.mode = 'delete'), qb),
        returning: () => qb,
        set: (value: Partial<AuthSession>) => ((state.set = value), qb),
        where: (_: string, p: { id?: string }) => ((state.id = p?.id), qb),
        andWhere: (_: string, p: { previous: string }) => (
          (state.previous = p.previous),
          qb
        ),
        execute: () => {
          // The cap on sessions per user never kicks in here.
          if (state.mode === 'delete') return Promise.resolve({ raw: [] });
          const row = rows.get(state.id!);
          if (
            !row ||
            (state.previous && row.refreshTokenHash !== state.previous)
          ) {
            return Promise.resolve({ affected: 0 });
          }
          if (state.previous) {
            row.previousRefreshTokenHash = state.previous;
            row.rotatedAt = new Date(Date.now() - 60_000); // outside the grace
          }
          row.refreshTokenHash = state.set!.refreshTokenHash;
          row.expiresAt = state.set!.expiresAt;
          return Promise.resolve({ affected: 1 });
        },
      };
      return qb;
    },
  } as unknown as Repository<AuthSession>;
}

describe('AuthService', () => {
  let service: AuthService;
  let users: jest.Mocked<
    Pick<
      Repository<User>,
      | 'exists'
      | 'findOne'
      | 'findOneOrFail'
      | 'create'
      | 'save'
      | 'update'
      | 'increment'
    >
  >;
  let mail: {
    sendVerificationEmail: jest.Mock;
    sendPasswordResetCode: jest.Mock;
  };
  let jwt: JwtService;
  let sessionRows: Map<string, Row>;

  beforeEach(() => {
    users = {
      exists: jest.fn(),
      findOne: jest.fn(),
      findOneOrFail: jest.fn(),
      create: jest.fn((v) => v as User),
      save: jest.fn((v) => Promise.resolve({ id: 'new-id', ...v } as User)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      increment: jest.fn().mockResolvedValue({ affected: 1 }),
    } as any;
    mail = {
      sendVerificationEmail: jest.fn().mockResolvedValue(undefined),
      sendPasswordResetCode: jest.fn().mockResolvedValue(undefined),
    };
    const config = {
      get: jest.fn(
        (key: string, fallback?: unknown) => CONFIG[key] ?? fallback,
      ),
      getOrThrow: jest.fn((key: string) => CONFIG[key]),
    } as unknown as ConfigService;
    jwt = new JwtService({});
    sessionRows = new Map();
    const sessions = new SessionService(
      users as unknown as Repository<User>,
      fakeSessions(sessionRows),
      jwt,
      config,
      {
        emitAsync: jest.fn().mockResolvedValue([]),
      } as unknown as EventEmitter2,
      { every: jest.fn() } as unknown as JobsService,
    );
    service = new AuthService(
      users as unknown as Repository<User>,
      jwt,
      config,
      mail as unknown as MailService,
      sessions,
      { challenge: jest.fn() } as unknown as TwoFactorService,
    );
  });

  describe('register', () => {
    it('rejects an existing email', async () => {
      users.exists.mockResolvedValue(true);
      await expect(
        service.register({
          userName: 'Mo',
          email: 'mo@x.com',
          password: 'Passw0rd',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('stores only hashes and emails the raw activation token', async () => {
      users.exists.mockResolvedValue(false);
      const res = await service.register({
        userName: 'Mo',
        email: 'mo@x.com',
        password: 'Passw0rd',
      });

      expect(JSON.stringify(res)).not.toMatch(/token/i);
      const token = mail.sendVerificationEmail.mock.calls[0][2] as string;
      expect(token).toMatch(/^[0-9a-f]{64}$/);

      const saved = users.create.mock.calls[0][0] as Partial<User>;
      expect(saved.activationTokenHash).toBe(sha256(token));
      expect(saved.password).not.toBe('Passw0rd');
      expect(await bcrypt.compare('Passw0rd', saved.password!)).toBe(true);
      expect(saved.role).toBe(Role.STUDENT);
    });
  });

  describe('login', () => {
    const stored = async (overrides: Partial<User> = {}) =>
      ({
        id: 'u1',
        email: 'mo@x.com',
        userName: 'Mo',
        role: Role.STUDENT,
        isConfirmed: true,
        tokenVersion: 0,
        password: await bcrypt.hash('Passw0rd', 4),
        ...overrides,
      }) as User;

    it('gives the same error for unknown email and wrong password', async () => {
      users.findOne.mockResolvedValueOnce(null);
      const a = await service
        .login({ email: 'ghost@x.com', password: 'Passw0rd' })
        .then(() => new Error('should have failed'))
        .catch((e: Error) => e);
      users.findOne.mockResolvedValueOnce(await stored());
      const b = await service
        .login({ email: 'mo@x.com', password: 'Wrong999' })
        .then(() => new Error('should have failed'))
        .catch((e: Error) => e);

      expect(a).toBeInstanceOf(UnauthorizedException);
      expect(b).toBeInstanceOf(UnauthorizedException);
      expect(a.message).toBe(b.message);
    });

    it('requires a verified email', async () => {
      users.findOne.mockResolvedValue(await stored({ isConfirmed: false }));
      await expect(
        service.login({ email: 'mo@x.com', password: 'Passw0rd' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('opens a session per sign-in and stores its refresh token hashed', async () => {
      users.findOne.mockResolvedValue(await stored());
      const res = (await service.login(
        { email: 'mo@x.com', password: 'Passw0rd' },
        { deviceName: 'Pixel 8' },
      )) as {
        accessToken: string;
        refreshToken: string;
        sessionId: string;
        user: unknown;
      };

      const payload = jwt.verify<{ sub: string; tv: number; sid: string }>(
        res.accessToken,
        { secret: CONFIG.JWT_ACCESS_SECRET as string },
      );
      expect(payload).toMatchObject({ sub: 'u1', tv: 0, sid: res.sessionId });
      expect(sessionRows.get(res.sessionId)).toMatchObject({
        userId: 'u1',
        refreshTokenHash: sha256(res.refreshToken),
      });

      // A second device gets its own session; the first one keeps working
      const other = (await service.login({
        email: 'mo@x.com',
        password: 'Passw0rd',
      })) as { sessionId: string };
      expect(other.sessionId).not.toBe(res.sessionId);
      expect(sessionRows.size).toBe(2);
      expect(res.user).toEqual({
        id: 'u1',
        email: 'mo@x.com',
        userName: 'Mo',
        role: Role.STUDENT,
      });
    });
  });

  describe('refresh', () => {
    it('signs the device out when one of its old refresh tokens is replayed', async () => {
      users.findOne.mockResolvedValue({
        id: 'u1',
        email: 'mo@x.com',
        userName: 'Mo',
        role: Role.STUDENT,
        isConfirmed: true,
        tokenVersion: 0,
        password: await bcrypt.hash('Passw0rd', 4),
      } as User);
      const phone = (await service.login({
        email: 'mo@x.com',
        password: 'Passw0rd',
      })) as { refreshToken: string; sessionId: string };
      const web = (await service.login({
        email: 'mo@x.com',
        password: 'Passw0rd',
      })) as { sessionId: string };

      const rotated = await service.refresh(phone.refreshToken);
      expect(rotated.sessionId).toBe(phone.sessionId);
      await expect(service.refresh(phone.refreshToken)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      // That device is out; the other one isn't, and no tokenVersion bump
      expect(sessionRows.has(phone.sessionId)).toBe(false);
      expect(sessionRows.has(web.sessionId)).toBe(true);
      expect(users.increment).not.toHaveBeenCalled();
    });

    it('rejects tokens signed with another secret', async () => {
      const forged = await jwt.signAsync(
        { sub: 'u1', tv: 0, jti: 'x' },
        { secret: 'attacker-secret' },
      );
      await expect(service.refresh(forged)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(users.findOne).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    const dto = (code: string) => ({
      email: 'mo@x.com',
      code,
      newPassword: 'NewPassw0rd',
      confirmPassword: 'NewPassw0rd',
    });
    const withCode = (code: string, attempts: number) =>
      ({
        id: 'u1',
        resetCodeHash: sha256(`u1:${code}`),
        resetCodeExpires: new Date(Date.now() + 60_000),
        resetAttempts: attempts,
      }) as User;

    it('counts wrong attempts', async () => {
      users.findOne.mockResolvedValue(withCode('123456', 0));
      await expect(service.resetPassword(dto('000000'))).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(users.update).toHaveBeenCalledWith('u1', { resetAttempts: 1 });
    });

    it('burns the code on the 5th wrong attempt', async () => {
      users.findOne.mockResolvedValue(withCode('123456', 4));
      await expect(service.resetPassword(dto('000000'))).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(users.update).toHaveBeenCalledWith('u1', {
        resetCodeHash: null,
        resetCodeExpires: null,
        resetAttempts: 0,
      });
    });

    it('rejects expired codes even when correct', async () => {
      users.findOne.mockResolvedValue({
        ...withCode('123456', 0),
        resetCodeExpires: new Date(Date.now() - 1000),
      } as User);
      await expect(service.resetPassword(dto('123456'))).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(users.update).not.toHaveBeenCalled();
    });

    it('sets the new password and logs out every session', async () => {
      users.findOne.mockResolvedValue(withCode('123456', 2));
      await service.resetPassword(dto('123456'));

      const update = users.update.mock.calls[0][1] as Partial<User>;
      expect(await bcrypt.compare('NewPassw0rd', update.password!)).toBe(true);
      expect(update).toMatchObject({ resetCodeHash: null, isConfirmed: true });
      expect(users.increment).toHaveBeenCalledWith(
        { id: 'u1' },
        'tokenVersion',
        1,
      );
    });
  });
});
