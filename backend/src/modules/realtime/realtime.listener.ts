import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  AnswerPostedEvent,
  EnrollmentEvent,
  Events,
  LessonAddedEvent,
  OrderEvent,
  PayoutEvent,
  QuestionAskedEvent,
  SessionEndedEvent,
  SessionsRevokedEvent,
} from 'src/common/events';
import { RealtimeEvents, RealtimeService } from './realtime.service';

/** Domain events that clients see live. (Notifications push themselves.) */
@Injectable()
export class RealtimeListener {
  constructor(private readonly realtime: RealtimeService) {}

  @OnEvent(Events.SESSIONS_REVOKED)
  sessionsRevoked(e: SessionsRevokedEvent) {
    this.realtime.disconnectUser(e.userId);
  }

  @OnEvent(Events.SESSION_ENDED)
  sessionEnded(e: SessionEndedEvent) {
    this.realtime.disconnectSession(e.sessionId);
  }

  /** Unenrolled or refunded: no more live Q&A / lessons of that course. */
  @OnEvent(Events.ENROLLMENT_CANCELLED)
  enrollmentCancelled(e: EnrollmentEvent) {
    this.realtime.leaveCourse(e.studentId, e.courseId);
  }

  @OnEvent(Events.ORDER_PAID)
  orderPaid(e: OrderEvent) {
    this.realtime.toUser(e.userId, RealtimeEvents.ORDER_UPDATED, {
      orderId: e.orderId,
      status: 'paid',
      courseIds: e.items.map((i) => i.courseId),
    });
  }

  @OnEvent(Events.ORDER_REFUNDED)
  orderRefunded(e: OrderEvent) {
    this.realtime.toUser(e.userId, RealtimeEvents.ORDER_UPDATED, {
      orderId: e.orderId,
      status: 'refunded',
      courseIds: e.items.map((i) => i.courseId),
    });
  }

  @OnEvent(Events.PAYOUT_PAID)
  payoutPaid(e: PayoutEvent) {
    this.payout(e, 'paid');
  }

  @OnEvent(Events.PAYOUT_REJECTED)
  payoutRejected(e: PayoutEvent) {
    this.payout(e, 'rejected');
  }

  @OnEvent(Events.QUESTION_ASKED)
  questionAsked(e: QuestionAskedEvent) {
    this.realtime.toCourse(e.courseId, RealtimeEvents.QUESTION_NEW, {
      courseId: e.courseId,
      questionId: e.questionId,
      title: e.questionTitle,
      authorId: e.authorId,
    });
  }

  @OnEvent(Events.ANSWER_POSTED)
  answerPosted(e: AnswerPostedEvent) {
    this.realtime.toCourse(e.courseId, RealtimeEvents.ANSWER_NEW, {
      courseId: e.courseId,
      questionId: e.questionId,
      authorId: e.answerAuthorId,
    });
  }

  @OnEvent(Events.LESSON_ADDED)
  lessonAdded(e: LessonAddedEvent) {
    this.realtime.toCourse(e.courseId, RealtimeEvents.LESSON_NEW, {
      courseId: e.courseId,
      lessonId: e.lessonId,
      title: e.lessonTitle,
    });
  }

  private payout(e: PayoutEvent, status: string) {
    this.realtime.toUser(e.instructorId, RealtimeEvents.PAYOUT_UPDATED, {
      payoutId: e.payoutId,
      status,
      amount: e.amount,
      currency: e.currency,
    });
  }
}
