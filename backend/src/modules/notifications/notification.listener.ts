import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role } from 'src/common/enums/role.enum';
import {
  AnswerPostedEvent,
  CertificateIssuedEvent,
  CourseApprovedEvent,
  CourseCompletedEvent,
  CourseRejectedEvent,
  CourseSubmittedEvent,
  EnrollmentEvent,
  Events,
  GiftRedeemedEvent,
  LessonAddedEvent,
  OrderEvent,
  OrderNeedsAttentionEvent,
  PayoutEvent,
  QuestionAskedEvent,
  RefundRequestDecidedEvent,
  RefundRequestEvent,
  ReportCreatedEvent,
  ReportResolvedEvent,
  ReviewCreatedEvent,
  ReviewRepliedEvent,
} from 'src/common/events';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { User } from '../users/entities/user.entity';
import { NotificationData } from './entities/notification.entity';
import { NotificationService } from './notification.service';

/** Turns domain events into in-app notifications. */
@Injectable()
export class NotificationListener {
  private readonly logger = new Logger(NotificationListener.name);

  constructor(
    private readonly notifications: NotificationService,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
  ) {}

  @OnEvent(Events.COURSE_SUBMITTED)
  async courseSubmitted(e: CourseSubmittedEvent) {
    await this.notifyAdmins(
      'Course waiting for review',
      `"${e.courseTitle}" was submitted for review.`,
      { type: 'course_review', courseId: e.courseId },
    );
  }

  @OnEvent(Events.ORDER_NEEDS_ATTENTION)
  async orderNeedsAttention(e: OrderNeedsAttentionEvent) {
    await this.notifyAdmins(
      'Order needs attention',
      `Order ${e.orderId}: ${e.reason}`,
      { type: 'admin_order', orderId: e.orderId },
    );
  }

  @OnEvent(Events.REVIEW_REPLIED)
  async reviewReplied(e: ReviewRepliedEvent) {
    await this.notifications.notify(
      e.studentId,
      'Your review got a reply',
      `The instructor of "${e.courseTitle}" replied to your review.`,
      { type: 'review_reply', reviewId: e.reviewId, courseId: e.courseId },
    );
  }

  @OnEvent(Events.GIFT_REDEEMED)
  async giftRedeemed(e: GiftRedeemedEvent) {
    await this.notifications.notify(
      e.buyerId,
      'Your gift was redeemed',
      `${e.recipientName} can now learn ${e.courseTitles.map((t) => `"${t}"`).join(', ')}.`,
      { type: 'order', orderId: e.orderId },
    );
  }

  @OnEvent(Events.REFUND_REQUESTED)
  async refundRequested(e: RefundRequestEvent) {
    await this.notifyAdmins(
      'Refund requested',
      `A buyer asked for a refund of order ${e.orderId.slice(0, 8).toUpperCase()}.`,
      {
        type: 'admin_refund_request',
        refundRequestId: e.refundRequestId,
        orderId: e.orderId,
      },
    );
  }

  @OnEvent(Events.REFUND_REQUEST_DECIDED)
  async refundRequestDecided(e: RefundRequestDecidedEvent) {
    const reference = e.orderId.slice(0, 8).toUpperCase();
    await this.notifications.notify(
      e.userId,
      e.approved ? 'Refund approved' : 'Refund request declined',
      e.approved
        ? `Your refund request for order ${reference} was approved.`
        : `Your refund request for order ${reference} was declined: ${e.note}`,
      { type: 'order', orderId: e.orderId },
    );
  }

  @OnEvent(Events.PAYOUT_REQUESTED)
  async payoutRequested(e: PayoutEvent) {
    await this.notifyAdmins(
      'Payout requested',
      `An instructor requested a payout of ${e.amount} ${e.currency}.`,
      { type: 'admin_payout', payoutId: e.payoutId },
    );
  }

  @OnEvent(Events.PAYOUT_PAID)
  async payoutPaid(e: PayoutEvent) {
    await this.notifications.notify(
      e.instructorId,
      'Payout sent 💸',
      `${e.amount} ${e.currency} was sent to you (reference ${e.reference}).`,
      { type: 'payout', payoutId: e.payoutId },
    );
  }

  @OnEvent(Events.PAYOUT_REJECTED)
  async payoutRejected(e: PayoutEvent) {
    await this.notifications.notify(
      e.instructorId,
      'Payout not processed',
      `Your payout of ${e.amount} ${e.currency} was not processed: ${e.reason}`,
      { type: 'payout', payoutId: e.payoutId },
    );
  }

  @OnEvent(Events.REPORT_CREATED)
  async reportCreated(e: ReportCreatedEvent) {
    // One alert per reported item, not per report.
    if (e.openReports !== 1) return;
    await this.notifyAdmins(
      'New report',
      `A ${e.targetType} was reported (${e.reason}).`,
      { type: 'admin_report', reportId: e.reportId },
    );
  }

  @OnEvent(Events.REPORT_RESOLVED)
  async reportResolved(e: ReportResolvedEvent) {
    await this.notifications.notifyMany(
      e.reporterIds,
      'Thanks for your report',
      e.action === 'dismiss'
        ? `We reviewed the ${e.targetType} you reported and found no violation.`
        : `We reviewed the ${e.targetType} you reported and took action.`,
      { type: 'report' },
    );
  }

  /** Never throws: a notification must not undo the action it announces. */
  private async notifyAdmins(
    title: string,
    message: string,
    data?: NotificationData,
  ) {
    try {
      const admins = await this.users.find({
        where: { role: Role.ADMIN },
        select: { id: true },
      });
      await this.notifications.notifyMany(
        admins.map((a) => a.id),
        title,
        message,
        data,
      );
    } catch (error) {
      this.logger.warn(
        `Could not notify admins ("${title}"): ${(error as Error).message}`,
      );
    }
  }

  @OnEvent(Events.COURSE_APPROVED)
  async courseApproved(e: CourseApprovedEvent) {
    await this.notifications.notify(
      e.teacherId,
      'Course published',
      `"${e.courseTitle}" was approved and is now live.`,
      { type: 'course', courseId: e.courseId },
    );
  }

  @OnEvent(Events.COURSE_REJECTED)
  async courseRejected(e: CourseRejectedEvent) {
    await this.notifications.notify(
      e.teacherId,
      'Course needs changes',
      `"${e.courseTitle}" was not approved: ${e.reason}`,
      { type: 'course', courseId: e.courseId },
    );
  }

  @OnEvent(Events.ENROLLMENT_CREATED)
  async enrollmentCreated(e: EnrollmentEvent) {
    await Promise.all([
      this.notifications.notify(
        e.studentId,
        'Enrollment confirmed',
        `You are now enrolled in "${e.courseTitle}".`,
        { type: 'course', courseId: e.courseId },
      ),
      this.notifications.notify(
        e.teacherId,
        'New student',
        `A new student enrolled in "${e.courseTitle}".`,
        { type: 'course', courseId: e.courseId },
      ),
    ]);
  }

  @OnEvent(Events.LESSON_ADDED)
  async lessonAdded(e: LessonAddedEvent) {
    const students = await this.enrollments.find({
      where: { courseId: e.courseId },
      select: { studentId: true },
    });
    await this.notifications.notifyMany(
      students.map((s) => s.studentId),
      'New lesson available',
      `"${e.lessonTitle}" was added to "${e.courseTitle}".`,
      { type: 'lesson', lessonId: e.lessonId, courseId: e.courseId },
    );
  }

  @OnEvent(Events.REVIEW_CREATED)
  async reviewCreated(e: ReviewCreatedEvent) {
    await this.notifications.notify(
      e.teacherId,
      'New review',
      `Your course "${e.courseTitle}" received a ${e.rating}-star review.`,
      { type: 'course_reviews', courseId: e.courseId },
    );
  }

  @OnEvent(Events.COURSE_COMPLETED)
  async courseCompleted(e: CourseCompletedEvent) {
    await this.notifications.notify(
      e.studentId,
      'Course completed 🎉',
      `Congratulations! You finished "${e.courseTitle}".`,
      { type: 'course', courseId: e.courseId },
    );
  }

  @OnEvent(Events.ORDER_PAID)
  async orderPaid(e: OrderEvent) {
    const titles = e.items.map((i) => `"${i.courseTitle}"`).join(', ');
    await this.notifications.notify(
      e.userId,
      e.gift ? 'Gift sent' : 'Payment received',
      e.gift
        ? `Thank you! Your gift of ${titles} was emailed.`
        : `Thank you! You now have access to ${titles}.`,
      { type: 'order', orderId: e.orderId },
    );
    for (const item of e.items) {
      await this.notifications.notify(
        item.teacherId,
        'New sale 💰',
        `"${item.courseTitle}" was purchased (${item.finalPrice} ${e.currency}).`,
        { type: 'earnings' },
      );
    }
  }

  @OnEvent(Events.ORDER_REFUNDED)
  async orderRefunded(e: OrderEvent) {
    await this.notifications.notify(
      e.userId,
      'Order refunded',
      `Your order of ${e.total} ${e.currency} was refunded.`,
      { type: 'order', orderId: e.orderId },
    );
  }

  @OnEvent(Events.CERTIFICATE_ISSUED)
  async certificateIssued(e: CertificateIssuedEvent) {
    await this.notifications.notify(
      e.userId,
      'Your certificate is ready',
      `Download your certificate for "${e.courseTitle}" (ID ${e.code}).`,
      { type: 'certificate', certificateId: e.certificateId },
    );
  }

  @OnEvent(Events.QUESTION_ASKED)
  async questionAsked(e: QuestionAskedEvent) {
    if (e.teacherId === e.authorId) return;
    await this.notifications.notify(
      e.teacherId,
      'New question',
      `A student asked "${e.questionTitle}" in "${e.courseTitle}".`,
      { type: 'question', questionId: e.questionId, courseId: e.courseId },
    );
  }

  @OnEvent(Events.ANSWER_POSTED)
  async answerPosted(e: AnswerPostedEvent) {
    if (e.questionAuthorId === e.answerAuthorId) return;
    await this.notifications.notify(
      e.questionAuthorId,
      'New answer',
      `Your question "${e.questionTitle}" has a new answer.`,
      { type: 'question', questionId: e.questionId, courseId: e.courseId },
    );
  }
}
