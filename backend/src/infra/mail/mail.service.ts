import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { Transporter } from 'nodemailer';
import { DataSource } from 'typeorm';
import { DEFAULT_LOCALE, isLocale, Locale } from '../../common/i18n/locale';
import { JobsService } from '../jobs/jobs.service';
import {
  accountSuspendedTemplate,
  certificateReadyTemplate,
  courseApprovedTemplate,
  courseRejectedTemplate,
  emailChangeCodeTemplate,
  emailChangedTemplate,
  GiftMail,
  giftTemplate,
  orderReceiptTemplate,
  formatMoney,
  LiveSessionMail,
  liveSessionStartingTemplate,
  MailContent,
  orderRefundedTemplate,
  payoutAccountChangedTemplate,
  payoutPaidTemplate,
  payoutRejectedTemplate,
  ReceiptOrder,
  refundRequestDeclinedTemplate,
  resetPasswordTemplate,
  subscriptionEndingTemplate,
  twoFactorChangedTemplate,
  verifyEmailTemplate,
} from './mail.templates';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
}

export const MAIL_JOB = 'mail.send';

/**
 * Builds emails and hands them to the job queue: with Redis the request never
 * waits for SMTP and a failed send is retried in the background (BullMQ).
 * Without Redis the message is sent inline and a failure is only logged.
 */
@Injectable()
export class MailService implements OnModuleInit {
  protected readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly isDryRun: boolean;
  protected readonly appName: string;

  constructor(
    protected readonly config: ConfigService,
    private readonly jobs: JobsService,
    private readonly db: DataSource,
  ) {
    this.appName = config.get<string>('APP_NAME', 'Online Learning Platform');
    const host = config.get<string>('SMTP_HOST');
    this.isDryRun = !host;

    this.transporter = this.isDryRun
      ? // No SMTP configured (dev/test): build the message but don't send it.
        nodemailer.createTransport({ jsonTransport: true })
      : nodemailer.createTransport({
          host,
          port: config.get<number>('SMTP_PORT', 587),
          secure: config.get<boolean>('SMTP_SECURE', false),
          // Never hang a job (or an inline request) on a stuck SMTP server.
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 30_000,
          auth: {
            user: config.get<string>('SMTP_USER'),
            pass: config.get<string>('SMTP_PASS'),
          },
        });
  }

  onModuleInit() {
    // SMTP hiccups are common: retry for ~40 minutes before giving up.
    // Messages can hold reset codes / activation links: don't keep them in
    // Redis once sent, and only briefly when they failed.
    this.jobs.define<MailMessage>(
      MAIL_JOB,
      (message) => this.deliver(message),
      {
        attempts: 8,
        backoffMs: 20_000,
        keepCompletedSeconds: 0,
        keepFailedSeconds: 3600,
      },
    );
  }

  // ---------------------------------------------------------------------------
  // Account
  // ---------------------------------------------------------------------------

  async sendVerificationEmail(to: string, userName: string, token: string) {
    const link = `${this.config.get<string>('FRONTEND_URL')}/activate/${token}`;
    return this.send(
      to,
      verifyEmailTemplate(
        this.appName,
        userName,
        link,
        await this.localeOf(to),
      ),
    );
  }

  async sendPasswordResetCode(to: string, userName: string, code: string) {
    return this.send(
      to,
      resetPasswordTemplate(
        this.appName,
        userName,
        code,
        await this.localeOf(to),
      ),
    );
  }

  async sendTwoFactorChanged(to: string, userName: string, enabled: boolean) {
    return this.send(
      to,
      twoFactorChangedTemplate(
        this.appName,
        userName,
        enabled,
        await this.localeOf(to),
      ),
    );
  }

  /** The code confirming a new address (sent to that address, in the user's language). */
  async sendEmailChangeCode(
    to: string,
    userName: string,
    code: string,
    locale: Locale,
  ) {
    return this.send(
      to,
      emailChangeCodeTemplate(this.appName, userName, code, locale),
    );
  }

  /** The account's email changed: warns the old address (and tells the new one after an admin change). */
  async sendEmailChanged(
    to: string,
    userName: string,
    change: { newEmail: string; byAdmin: boolean; toNewAddress: boolean },
    locale: Locale,
  ) {
    return this.send(
      to,
      emailChangedTemplate(this.appName, userName, change, locale),
    );
  }

  // ---------------------------------------------------------------------------
  // Purchases
  // ---------------------------------------------------------------------------

  async sendOrderReceipt(to: string, userName: string, order: ReceiptOrder) {
    return this.send(
      to,
      orderReceiptTemplate(
        this.appName,
        userName,
        order,
        await this.localeOf(to),
      ),
    );
  }

  /** A gift to someone who may not have an account yet (hence the explicit language). */
  async sendGift(to: string, gift: GiftMail, locale: Locale) {
    return this.send(to, giftTemplate(this.appName, gift, locale));
  }

  async sendRefundRequestDeclined(
    to: string,
    userName: string,
    reference: string,
    note: string,
  ) {
    return this.send(
      to,
      refundRequestDeclinedTemplate(
        this.appName,
        userName,
        reference,
        note,
        await this.localeOf(to),
      ),
    );
  }

  async sendOrderRefunded(to: string, userName: string, order: ReceiptOrder) {
    return this.send(
      to,
      orderRefundedTemplate(
        this.appName,
        userName,
        order,
        await this.localeOf(to),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Learning & teaching
  // ---------------------------------------------------------------------------

  async sendCertificateReady(
    to: string,
    userName: string,
    courseTitle: string,
    code: string,
  ) {
    return this.send(
      to,
      certificateReadyTemplate(
        this.appName,
        userName,
        courseTitle,
        code,
        { pdf: `${this.apiBase}/certificates/verify/${code}/pdf` },
        await this.localeOf(to),
      ),
    );
  }

  async sendCourseApproved(to: string, userName: string, courseTitle: string) {
    return this.send(
      to,
      courseApprovedTemplate(
        this.appName,
        userName,
        courseTitle,
        await this.localeOf(to),
      ),
    );
  }

  async sendCourseRejected(
    to: string,
    userName: string,
    courseTitle: string,
    reason: string,
  ) {
    return this.send(
      to,
      courseRejectedTemplate(
        this.appName,
        userName,
        courseTitle,
        reason,
        await this.localeOf(to),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Payouts & account
  // ---------------------------------------------------------------------------

  async sendPayoutPaid(
    to: string,
    userName: string,
    payout: { amount: number; currency: string; reference: string },
  ) {
    return this.send(
      to,
      payoutPaidTemplate(
        this.appName,
        userName,
        formatMoney(payout.amount, payout.currency),
        payout.reference,
        await this.localeOf(to),
      ),
    );
  }

  async sendPayoutRejected(
    to: string,
    userName: string,
    payout: { amount: number; currency: string; reason: string },
  ) {
    return this.send(
      to,
      payoutRejectedTemplate(
        this.appName,
        userName,
        formatMoney(payout.amount, payout.currency),
        payout.reason,
        await this.localeOf(to),
      ),
    );
  }

  /** `method`: bank_transfer | instapay | mobile_wallet */
  async sendPayoutAccountChanged(
    to: string,
    userName: string,
    method: string,
    maskedAccount: string,
  ) {
    return this.send(
      to,
      payoutAccountChangedTemplate(
        this.appName,
        userName,
        method,
        maskedAccount,
        await this.localeOf(to),
      ),
    );
  }

  async sendAccountSuspended(to: string, userName: string, reason: string) {
    return this.send(
      to,
      accountSuspendedTemplate(
        this.appName,
        userName,
        reason,
        await this.localeOf(to),
      ),
    );
  }

  async sendSubscriptionEnding(to: string, userName: string, endsAt: Date) {
    return this.send(
      to,
      subscriptionEndingTemplate(
        this.appName,
        userName,
        endsAt,
        `${this.config.get<string>('FRONTEND_URL')}/subscription`,
        await this.localeOf(to),
      ),
    );
  }

  /**
   * "Your live session starts soon". `locale` saves a lookup when the
   * caller already has it (reminders go to a whole course at once).
   */
  async sendLiveSessionStarting(
    to: string,
    userName: string,
    session: Omit<LiveSessionMail, 'link'> & { id: string; courseId: string },
    locale?: Locale,
  ) {
    const link = `${this.config.get<string>('FRONTEND_URL')}/courses/${session.courseId}/live/${session.id}`;
    return this.send(
      to,
      liveSessionStartingTemplate(
        this.appName,
        userName,
        { ...session, link },
        locale ?? (await this.localeOf(to)),
      ),
    );
  }

  /** Public base URL of the API (links in emails). */
  protected get apiBase() {
    return `${this.config.get<string>('APP_URL')}/${this.config.get<string>('API_PREFIX', 'api/v1')}`;
  }

  /** The recipient's saved language (English for unknown addresses). */
  protected async localeOf(email: string): Promise<Locale> {
    try {
      const [row] = await this.db.query<{ locale: string }[]>(
        'SELECT locale FROM users WHERE email = $1 AND "deletedAt" IS NULL LIMIT 1',
        [email],
      );
      return isLocale(row?.locale) ? row.locale : DEFAULT_LOCALE;
    } catch {
      return DEFAULT_LOCALE;
    }
  }

  // ---------------------------------------------------------------------------

  /** Queues a message. Never throws: email must not break the request flow. */
  protected async send(to: string, { subject, html }: MailContent) {
    try {
      await this.jobs.add<MailMessage>(MAIL_JOB, { to, subject, html });
    } catch (error) {
      this.logger.error(
        `Could not queue "${subject}" to ${to}: ${(error as Error).message}`,
      );
    }
  }

  /** Actually sends a message. Throws on failure so the queue can retry. */
  protected async deliver(message: MailMessage) {
    await this.transporter.sendMail({
      from: `"${this.appName}" <${this.config.get<string>('MAIL_FROM')}>`,
      ...message,
    });
    if (this.isDryRun) {
      this.logger.warn(
        `[dry-run] "${message.subject}" -> ${message.to} (SMTP_HOST not set)`,
      );
    }
  }
}
