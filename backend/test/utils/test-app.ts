/**
 * Shared bootstrap for the e2e suites.
 *
 * Runs the real AppModule (same global setup as production) against a real
 * PostgreSQL database, with two fakes:
 *  - MailService: the real one (templates + job queue) minus SMTP; captures
 *    every message plus activation tokens / reset codes
 *  - UploadService: keeps all DB bookkeeping but never calls Cloudinary
 */
process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.TEST_DB_NAME ?? 'lms_test';
process.env.DB_RUN_MIGRATIONS = 'false';
process.env.THROTTLE_ENABLED = 'false';
process.env.SMTP_HOST = '';
// Fake first (the default), Stripe also enabled with test keys (never called)
process.env.PAYMENT_PROVIDER = 'fake,stripe';
process.env.STRIPE_SECRET_KEY = 'sk_test_dummy';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';
process.env.APP_URL = 'http://api.test';
process.env.PAYMOB_HMAC_SECRET = 'test_hmac_secret';
process.env.PLATFORM_FEE_PERCENT = '20';
// Jobs run inline (deterministic); the BullMQ driver has its own suite.
process.env.REDIS_URL = process.env.TEST_APP_REDIS_URL ?? '';
process.env.JOBS_SCHEDULER_ENABLED = 'false';
// Every e2e suite runs in one Jest process: its heap is not the app's.
process.env.HEALTH_MAX_HEAP_MB = '0';
// Signs the fake Cloudinary notifications (see cloudinaryNotify)
process.env.CLOUDINARY_API_SECRET = 'test_cloudinary_secret';
process.env.JWT_ACCESS_SECRET ??=
  'test_access_secret_0123456789abcdef0123456789';
process.env.JWT_REFRESH_SECRET ??=
  'test_refresh_secret_0123456789abcdef0123456789';

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomUUID } from 'crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { UploadApiOptions } from 'cloudinary';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { Role } from '../../src/common/enums/role.enum';
import { Locale } from '../../src/common/i18n/locale';
import { JobsService } from '../../src/infra/jobs/jobs.service';
import { MailMessage, MailService } from '../../src/infra/mail/mail.service';
import {
  CloudAsset,
  CloudFile,
  DeliveryType,
  ResourceType,
  UploadService,
  VideoUrls,
} from '../../src/modules/uploads/upload.service';
import { User } from '../../src/modules/users/entities/user.entity';

export const API = '/api/v1';
export const PASSWORD = 'Passw0rd!';

/** No response anywhere should ever contain these. */
export const SECRET_FIELDS =
  /"(password|refreshTokenHash|activationTokenHash|resetCodeHash|tokenVersion|resetAttempts|twoFactorSecret|twoFactorRecoveryCodes|twoFactorLastStep|twoFactorFailedAttempts|twoFactorLockedUntil|emailChangeCodeHash|emailChangeAttempts)"/;

export class FakeMailService extends MailService {
  activation = new Map<string, string>();
  resetCodes = new Map<string, string>();
  sent: MailMessage[] = [];

  sendVerificationEmail(to: string, name: string, token: string) {
    this.activation.set(to, token);
    return super.sendVerificationEmail(to, name, token);
  }

  sendPasswordResetCode(to: string, name: string, code: string) {
    this.resetCodes.set(to, code);
    return super.sendPasswordResetCode(to, name, code);
  }

  emailChangeCodes = new Map<string, string>();

  sendEmailChangeCode(to: string, name: string, code: string, locale: Locale) {
    this.emailChangeCodes.set(to, code);
    return super.sendEmailChangeCode(to, name, code, locale);
  }

  /** Messages sent to an address, oldest first. */
  to(email: string) {
    return this.sent.filter((m) => m.to === email);
  }

  protected deliver(message: MailMessage) {
    this.sent.push(message);
    return Promise.resolve();
  }
}

/** Real UploadService minus the network: files "land" on a fake CDN. */
export class FakeUploadService extends UploadService {
  destroyed: string[] = [];
  /** Files uploaded straight to the "CDN" by a browser: publicId -> bytes */
  directUploads = new Map<string, number>();
  protected configured = true;

  protected signUploadParams(params: Record<string, string>) {
    return `signed(${Object.keys(params).sort().join(',')})`;
  }

  protected fetchFromCloud(publicId: string): Promise<CloudAsset | null> {
    const bytes = this.directUploads.get(publicId);
    return Promise.resolve(
      bytes === undefined
        ? null
        : {
            secureUrl: `https://cdn.test/${publicId}`,
            publicId,
            bytes,
            duration: 300.4,
            format: 'mp4',
          },
    );
  }

  protected pushToCloud(
    file: Express.Multer.File,
    options: UploadApiOptions,
  ): Promise<CloudFile> {
    const publicId = `${options.folder}/${randomUUID()}`;
    return Promise.resolve({
      secureUrl: `https://cdn.test/${publicId}`,
      publicId,
      bytes: file.size,
      duration: options.resource_type === 'video' ? 120 : undefined,
    });
  }

  protected removeFromCloud(
    publicId: string,
    _type: ResourceType,
    _delivery: DeliveryType,
  ) {
    this.destroyed.push(publicId);
    return Promise.resolve();
  }

  protected buildPrivateUrl(
    publicId: string,
    resourceType: ResourceType,
    _fileName: string,
  ) {
    return `https://cdn.test/${resourceType}/authenticated/s--signed--/${publicId}`;
  }

  /** Transformations Cloudinary "derived" per video (HLS ready: 'sp_auto/m3u8'; null: gone) */
  derived = new Map<string, string[] | null>();

  protected fetchDerived(publicId: string): Promise<string[] | null> {
    const derived = this.derived.get(publicId);
    return Promise.resolve(derived === undefined ? [] : derived);
  }

  protected buildVideoUrls(
    publicId: string,
    delivery: DeliveryType,
  ): VideoUrls {
    const signature = delivery === 'authenticated' ? 's--signed--/' : '';
    return {
      videoUrl: `https://cdn.test/video/${delivery}/${signature}${publicId}.mp4`,
      hlsUrl: `https://cdn.test/video/${delivery}/${signature}sp_auto/${publicId}.m3u8`,
    };
  }
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  id: string;
}

export class TestContext {
  app: INestApplication<App>;
  http: ReturnType<typeof request>;
  mail: FakeMailService;
  uploads: FakeUploadService;
  db: DataSource;
  sessions: Record<string, Session> = {};

  /**
   * Waits for queued jobs (emails, notifications) to finish: with Redis
   * (TEST_APP_REDIS_URL) they run in the background.
   */
  settle = () => this.app.get(JobsService).drain();

  /** Emails sent to an address, oldest first, once the queue has run. */
  mailsTo = async (email: string) => {
    await this.settle();
    return this.mail.to(email);
  };

  /** A signed Cloudinary notification, as Cloudinary would send it. */
  cloudinaryNotify = (body: object, secret = 'test_cloudinary_secret') => {
    const raw = JSON.stringify(body);
    const timestamp = String(Math.floor(Date.now() / 1000));
    return this.http
      .post(`${API}/uploads/cloudinary/notifications`)
      .set('Content-Type', 'application/json')
      .set('X-Cld-Timestamp', timestamp)
      .set(
        'X-Cld-Signature',
        createHash('sha1')
          .update(raw + timestamp + secret)
          .digest('hex'),
      )
      .send(raw);
  };

  auth = (who: string) => ({
    Authorization: `Bearer ${this.sessions[who].accessToken}`,
  });

  /** Register + activate + log in; stored under `key` (email `${key}@test.com`). */
  async signUp(
    key: string,
    role: Role.STUDENT | Role.INSTRUCTOR = Role.STUDENT,
  ) {
    const email = `${key}@test.com`;
    await this.http
      .post(`${API}/auth/register`)
      .send({ userName: key, email, password: PASSWORD, role })
      .expect(201);
    await this.http
      .patch(`${API}/auth/activate/${this.mail.activation.get(email)}`)
      .expect(200);
    return this.login(key);
  }

  async login(key: string, password = PASSWORD) {
    const res = await this.http
      .post(`${API}/auth/login`)
      .send({ email: `${key}@test.com`, password })
      .expect(200);
    this.sessions[key] = { ...res.body, id: res.body.user.id };
    return res.body;
  }

  /** Sign up a user and promote it to admin directly in the DB. */
  async createAdmin(key = 'admin') {
    await this.signUp(key);
    await this.db
      .getRepository(User)
      .update({ email: `${key}@test.com` }, { role: Role.ADMIN });
    return this.login(key);
  }
}

export async function createTestApp(): Promise<TestContext> {
  const ctx = new TestContext();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useClass(FakeMailService)
    .overrideProvider(UploadService)
    .useClass(FakeUploadService)
    .compile();

  ctx.app = configureApp(moduleRef.createNestApplication({ rawBody: true }));
  await ctx.app.init();
  ctx.http = request(ctx.app.getHttpServer());
  ctx.uploads = ctx.app.get(UploadService);
  ctx.mail = ctx.app.get(MailService);

  ctx.db = ctx.app.get(DataSource);
  await ctx.db.dropDatabase();
  await ctx.db.runMigrations();
  return ctx;
}
