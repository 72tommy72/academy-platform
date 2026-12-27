import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import axios, { AxiosError } from 'axios';
import { createSign } from 'crypto';
import { In, Repository } from 'typeorm';
import { Events, SessionsRevokedEvent } from 'src/common/events';
import { isLocale } from 'src/common/i18n/locale';
import { JobsService } from 'src/infra/jobs/jobs.service';
import { NotificationData } from './entities/notification.entity';
import { PushDevice, PushPlatform } from './entities/push-device.entity';
import { localizeNotification } from './localize';
import { wantsPush } from './notification-settings';

export const PUSH_JOB = 'notifications.push';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const MAX_DEVICES_PER_USER = 10;
const CONCURRENCY = 10;
const TIMEOUT_MS = 10_000;

interface PushRow {
  id: string;
  title: string;
  message: string;
  data: NotificationData | null;
  locale: string;
  token: string;
  platform: PushPlatform;
  unread: number;
  settings: unknown;
}

type SendResult = 'sent' | 'invalid' | 'failed';

const base64url = (value: string) => Buffer.from(value).toString('base64url');

interface FcmError {
  error?: {
    status?: string;
    message?: string;
    details?: { errorCode?: string }[];
  };
}

/** FCM's error code (UNREGISTERED, SENDER_ID_MISMATCH, THIRD_PARTY_AUTH_ERROR...). */
const fcmErrorCode = (body: unknown) =>
  (body as FcmError | undefined)?.error?.details?.find((d) => d.errorCode)
    ?.errorCode;

/** FCM's 400 for a malformed registration token (not for our own payload bugs). */
const badToken = (body: unknown) =>
  /registration token/i.test(
    (body as FcmError | undefined)?.error?.message ?? '',
  );

/**
 * Push notifications to phones (and browsers) through Firebase Cloud
 * Messaging (HTTP v1 API, service account credentials FCM_*). Every in-app
 * notification is also pushed to its recipient's devices, in their language,
 * with its deep-link data. Sent by a background job; devices FCM reports as
 * gone are forgotten. Without FCM_* nothing is sent (devices can still
 * register).
 */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);
  private token: { value: string; expiresAt: number } | null = null;
  /** The token being fetched: concurrent sends share one request. */
  private fetching: Promise<string> | null = null;

  constructor(
    @InjectRepository(PushDevice)
    private readonly devices: Repository<PushDevice>,
    private readonly config: ConfigService,
    private readonly jobs: JobsService,
  ) {}

  get configured() {
    return !!(
      this.config.get<string>('FCM_PROJECT_ID') &&
      this.config.get<string>('FCM_CLIENT_EMAIL') &&
      this.config.get<string>('FCM_PRIVATE_KEY')
    );
  }

  onModuleInit() {
    // One try: a retry could push twice to the devices that got it.
    this.jobs.define<{ ids: string[] }>(
      PUSH_JOB,
      async ({ ids }) => {
        await this.sendNotifications(ids);
      },
      { attempts: 1 },
    );
  }

  // ---------------------------------------------------------------------------
  // Devices
  // ---------------------------------------------------------------------------

  /** The app registers its token at every start (and when it changes). */
  async register(
    userId: string,
    token: string,
    platform: PushPlatform,
    sessionId: string | null = null,
  ) {
    await this.devices.query(
      `INSERT INTO push_devices ("userId", token, platform, "sessionId", "lastSeenAt")
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (token) DO UPDATE
         SET "userId" = EXCLUDED."userId", platform = EXCLUDED.platform,
             "sessionId" = EXCLUDED."sessionId", "lastSeenAt" = now()`,
      [userId, token, platform, sessionId],
    );
    // Keep the most recent devices only.
    await this.devices.query(
      `DELETE FROM push_devices
        WHERE "userId" = $1 AND id NOT IN (
          SELECT id FROM push_devices WHERE "userId" = $1
           ORDER BY "lastSeenAt" DESC LIMIT $2)`,
      [userId, MAX_DEVICES_PER_USER],
    );
    return {
      registered: true,
      /** false: this server has no FCM credentials, nothing will be pushed */
      pushEnabled: this.configured,
    };
  }

  /** Logging out on one device. */
  async unregister(userId: string, token: string) {
    await this.devices.delete({ userId, token });
    return { message: 'Device removed' };
  }

  /** Signed out everywhere (logout, password change, suspension...): no more pushes. */
  @OnEvent(Events.SESSIONS_REVOKED)
  async sessionsRevoked({ userId }: SessionsRevokedEvent) {
    try {
      await this.devices.delete({ userId });
    } catch (error) {
      this.logger.warn(
        `Could not forget the devices of ${userId}: ${(error as Error).message}`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Sending
  // ---------------------------------------------------------------------------

  /** Queues the push of stored notifications. Never throws. */
  async queue(notificationIds: string[]) {
    if (!this.configured || !notificationIds.length) return;
    try {
      await this.jobs.add(PUSH_JOB, { ids: notificationIds });
    } catch (error) {
      this.logger.warn(`Could not queue a push: ${(error as Error).message}`);
    }
  }

  /** Job: each notification to each of its recipient's devices. */
  async sendNotifications(ids: string[]) {
    if (!this.configured || !ids.length) return { sent: 0, failed: 0 };
    const all = await this.devices.query<PushRow[]>(
      `SELECT n.id, n.title, n.message, n.data, u.locale, u."notificationSettings" AS settings,
              d.token, d.platform,
              (SELECT COUNT(*) FROM notifications x
                WHERE x."userId" = n."userId" AND NOT x."isRead")::int AS unread
         FROM notifications n
         JOIN users u ON u.id = n."userId" AND u."deletedAt" IS NULL
         JOIN push_devices d ON d."userId" = n."userId"
        WHERE n.id = ANY($1::uuid[])`,
      [ids],
    );
    // Pushes the recipient turned off for this category stay in the inbox only.
    const rows = all.filter((row) => wantsPush(row.settings, row.data?.type));
    if (!rows.length) return { sent: 0, failed: 0 };
    try {
      await this.accessToken(); // fail once, not once per device
    } catch {
      return { sent: 0, failed: rows.length };
    }
    const invalid: string[] = [];
    let sent = 0;
    let failed = 0;
    for (let i = 0; i < rows.length; i += CONCURRENCY) {
      const results = await Promise.all(
        rows.slice(i, i + CONCURRENCY).map((row) => this.sendOne(row)),
      );
      results.forEach((result, j) => {
        if (result === 'sent') sent++;
        else if (result === 'invalid') invalid.push(rows[i + j].token);
        else failed++;
      });
    }
    if (invalid.length) await this.devices.delete({ token: In(invalid) });
    if (failed) this.logger.warn(`Push: ${failed} message(s) not delivered`);
    return { sent, failed, removed: invalid.length };
  }

  private async sendOne(row: PushRow, retried = false): Promise<SendResult> {
    const { title, message } = localizeNotification(
      { title: row.title, message: row.message },
      isLocale(row.locale) ? row.locale : 'en',
    );
    try {
      await axios.request({
        method: 'POST',
        url: `https://fcm.googleapis.com/v1/projects/${this.config.get<string>('FCM_PROJECT_ID')}/messages:send`,
        headers: { Authorization: `Bearer ${await this.accessToken()}` },
        timeout: TIMEOUT_MS,
        data: {
          message: {
            token: row.token,
            notification: { title, body: message },
            data: { notificationId: row.id, ...(row.data ?? {}) },
            android: { priority: 'HIGH', notification: { sound: 'default' } },
            apns: {
              payload: { aps: { sound: 'default', badge: row.unread } },
            },
          },
        },
      });
      return 'sent';
    } catch (error) {
      const response = (error as AxiosError).response;
      const status = response?.status;
      const code = fcmErrorCode(response?.data);
      // The app was uninstalled, the token rotated, or it belongs to another
      // Firebase project: forget the device.
      // (A 403 without SENDER_ID_MISMATCH is our own credentials lacking a
      // permission: the devices are fine.)
      if (
        status === 404 ||
        code === 'UNREGISTERED' ||
        code === 'SENDER_ID_MISMATCH' ||
        (status === 400 && badToken(response?.data))
      ) {
        return 'invalid';
      }
      // Our access token was refused (expired or revoked): one fresh try.
      // (THIRD_PARTY_AUTH_ERROR is an APNs / web push setup problem instead.)
      if (status === 401 && code !== 'THIRD_PARTY_AUTH_ERROR' && !retried) {
        return this.retryWithFreshToken(row);
      }
      return 'failed';
    }
  }

  private retryWithFreshToken(row: PushRow) {
    this.token = null;
    return this.sendOne(row, true);
  }

  /** OAuth access token of the service account (JWT bearer grant), cached. */
  private accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) {
      return Promise.resolve(this.token.value);
    }
    this.fetching ??= this.fetchToken().finally(() => {
      this.fetching = null;
    });
    return this.fetching;
  }

  private async fetchToken() {
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(
      JSON.stringify({
        iss: this.config.get<string>('FCM_CLIENT_EMAIL'),
        scope: SCOPE,
        aud: TOKEN_URL,
        iat: now,
        exp: now + 3600,
      }),
    )}`;
    const key = this.config
      .get<string>('FCM_PRIVATE_KEY', '')
      .replace(/\\n/g, '\n');
    const signature = createSign('RSA-SHA256')
      .update(unsigned)
      .sign(key, 'base64url');
    try {
      const res = await axios.request<{
        access_token: string;
        expires_in: number;
      }>({
        method: 'POST',
        url: TOKEN_URL,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        data: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion: `${unsigned}.${signature}`,
        }).toString(),
        timeout: TIMEOUT_MS,
      });
      this.token = {
        value: res.data.access_token,
        expiresAt: Date.now() + res.data.expires_in * 1000,
      };
      return this.token.value;
    } catch (error) {
      const status = (error as AxiosError).response?.status;
      this.logger.error(
        `FCM authentication failed${status ? ` (HTTP ${status})` : ''}`,
      );
      throw error;
    }
  }
}
