import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CertificateIssuedEvent,
  CourseApprovedEvent,
  CourseRejectedEvent,
  Events,
  OrderEvent,
  PayoutAccountChangedEvent,
  PayoutEvent,
  RefundRequestDecidedEvent,
  UserSuspendedEvent,
} from 'src/common/events';
import { MailService } from '../../infra/mail/mail.service';
import {
  paymentMethodLabel,
  ReceiptOrder,
} from '../../infra/mail/mail.templates';
import { User } from '../users/entities/user.entity';
import { NotificationSettingsService } from './notification-settings.service';

/**
 * Transactional emails for the moments that matter (money, certificates,
 * course reviews). Everything else stays an in-app notification.
 * Emails are queued, so these handlers only look up the recipient.
 */
@Injectable()
export class EmailListener {
  private readonly logger = new Logger(EmailListener.name);

  constructor(
    private readonly mail: MailService,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly settings: NotificationSettingsService,
  ) {}

  @OnEvent(Events.ORDER_PAID)
  async orderPaid(e: OrderEvent) {
    const user = await this.recipient(e.userId);
    if (user) {
      await this.mail.sendOrderReceipt(user.email, user.userName, toReceipt(e));
    }
  }

  @OnEvent(Events.ORDER_REFUNDED)
  async orderRefunded(e: OrderEvent) {
    const user = await this.recipient(e.userId);
    if (user && e.total > 0) {
      await this.mail.sendOrderRefunded(
        user.email,
        user.userName,
        toReceipt(e),
      );
    }
  }

  /** A declined refund request is about money: always emailed, with the reason. */
  @OnEvent(Events.REFUND_REQUEST_DECIDED)
  async refundRequestDecided(e: RefundRequestDecidedEvent) {
    if (e.approved) return; // the refund notice follows the refund itself
    const user = await this.recipient(e.userId);
    if (user) {
      await this.mail.sendRefundRequestDeclined(
        user.email,
        user.userName,
        e.orderId.slice(0, 8).toUpperCase(),
        e.note ?? '',
      );
    }
  }

  @OnEvent(Events.CERTIFICATE_ISSUED)
  async certificateIssued(e: CertificateIssuedEvent) {
    const user = await this.recipient(e.userId);
    // Optional email (notification settings); the in-app notification stays.
    if (user && (await this.settings.wantsEmail(user.id, 'courses'))) {
      await this.mail.sendCertificateReady(
        user.email,
        user.userName,
        e.courseTitle,
        e.code,
      );
    }
  }

  @OnEvent(Events.COURSE_APPROVED)
  async courseApproved(e: CourseApprovedEvent) {
    const user = await this.recipient(e.teacherId);
    // Optional email (notification settings); the in-app notification stays.
    if (user && (await this.settings.wantsEmail(user.id, 'courses'))) {
      await this.mail.sendCourseApproved(
        user.email,
        user.userName,
        e.courseTitle,
      );
    }
  }

  @OnEvent(Events.COURSE_REJECTED)
  async courseRejected(e: CourseRejectedEvent) {
    const user = await this.recipient(e.teacherId);
    // Optional email (notification settings); the in-app notification stays.
    if (user && (await this.settings.wantsEmail(user.id, 'courses'))) {
      await this.mail.sendCourseRejected(
        user.email,
        user.userName,
        e.courseTitle,
        e.reason,
      );
    }
  }

  @OnEvent(Events.PAYOUT_PAID)
  async payoutPaid(e: PayoutEvent) {
    const user = await this.recipient(e.instructorId);
    if (user) {
      await this.mail.sendPayoutPaid(user.email, user.userName, {
        amount: e.amount,
        currency: e.currency,
        reference: e.reference ?? '',
      });
    }
  }

  @OnEvent(Events.PAYOUT_REJECTED)
  async payoutRejected(e: PayoutEvent) {
    const user = await this.recipient(e.instructorId);
    if (user) {
      await this.mail.sendPayoutRejected(user.email, user.userName, {
        amount: e.amount,
        currency: e.currency,
        reason: e.reason ?? '',
      });
    }
  }

  @OnEvent(Events.PAYOUT_ACCOUNT_CHANGED)
  async payoutAccountChanged(e: PayoutAccountChangedEvent) {
    const user = await this.recipient(e.userId);
    if (user) {
      await this.mail.sendPayoutAccountChanged(
        user.email,
        user.userName,
        e.method,
        e.maskedAccount,
      );
    }
  }

  @OnEvent(Events.USER_SUSPENDED)
  async userSuspended(e: UserSuspendedEvent) {
    const user = await this.recipient(e.userId);
    if (user) {
      await this.mail.sendAccountSuspended(user.email, user.userName, e.reason);
    }
  }

  /** Listeners must never throw (see src/common/events.ts). */
  private async recipient(userId: string | null | undefined) {
    if (!userId) return null;
    try {
      return await this.users.findOne({
        where: { id: userId },
        select: { id: true, email: true, userName: true },
      });
    } catch (error) {
      this.logger.warn(
        `Could not load recipient ${userId}: ${(error as Error).message}`,
      );
      return null;
    }
  }
}

export const toReceipt = (e: OrderEvent): ReceiptOrder => ({
  reference: e.orderNumber,
  date: e.paidAt ? new Date(e.paidAt) : new Date(),
  currency: e.currency,
  subtotal: e.subtotal,
  discount: e.discount,
  total: e.total,
  couponCode: e.couponCode,
  provider: e.provider,
  paymentMethod: paymentMethodLabel(e.provider, 'en'),
  gift: e.gift,
  items: e.items.map((i) => ({
    title: i.courseTitle,
    price: i.price,
    finalPrice: i.finalPrice,
  })),
});
