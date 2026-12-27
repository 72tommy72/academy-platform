/**
 * Domain events. Services emit them with `await events.emitAsync(...)` so that
 * listeners (stats, notifications, certificates, ...) run before the response
 * is sent — decoupled but still consistent. Listeners must never throw.
 */
export const Events = {
  COURSE_SUBMITTED: 'course.submitted',
  COURSE_APPROVED: 'course.approved',
  COURSE_REJECTED: 'course.rejected',
  CURRICULUM_CHANGED: 'curriculum.changed',
  LESSON_ADDED: 'lesson.added',
  ENROLLMENT_CREATED: 'enrollment.created',
  ENROLLMENT_CANCELLED: 'enrollment.cancelled',
  REVIEW_CREATED: 'review.created',
  /** The course instructor answered a review (first answer only) */
  REVIEW_REPLIED: 'review.replied',
  REVIEWS_CHANGED: 'reviews.changed',
  COURSE_COMPLETED: 'course.completed',
  ORDER_PAID: 'order.paid',
  ORDER_REFUNDED: 'order.refunded',
  /** Something about an order an admin has to look at (duplicate payment, provider refund to confirm...) */
  ORDER_NEEDS_ATTENTION: 'order.needs_attention',
  CERTIFICATE_ISSUED: 'certificate.issued',
  QUESTION_ASKED: 'question.asked',
  ANSWER_POSTED: 'answer.posted',
  PAYOUT_REQUESTED: 'payout.requested',
  PAYOUT_PAID: 'payout.paid',
  PAYOUT_REJECTED: 'payout.rejected',
  PAYOUT_ACCOUNT_CHANGED: 'payout_account.changed',
  REPORT_CREATED: 'report.created',
  REPORT_RESOLVED: 'report.resolved',
  USER_SUSPENDED: 'user.suspended',
  /** Every session of a user ended (logout, password change, suspension, deletion, role change). */
  SESSIONS_REVOKED: 'sessions.revoked',
  /** One signed-in device was signed out (the user's other sessions go on). */
  SESSION_ENDED: 'session.ended',
  /** An account was (soft) deleted. */
  USER_DELETED: 'user.deleted',
  /** A deleted course is about to be removed for good: clean up outside systems */
  COURSE_PURGING: 'course.purging',
  /** A buyer asked for a refund of a paid order */
  REFUND_REQUESTED: 'refund_request.created',
  /** An admin approved or declined a refund request */
  REFUND_REQUEST_DECIDED: 'refund_request.decided',
  /** Someone redeemed a gift */
  GIFT_REDEEMED: 'gift.redeemed',
} as const;

export interface RefundRequestEvent {
  refundRequestId: string;
  orderId: string;
  userId: string | null;
  reason: string;
}

export interface RefundRequestDecidedEvent extends RefundRequestEvent {
  approved: boolean;
  /** The admin's note (the reason when declined) */
  note: string | null;
}

export interface CoursePurgingEvent {
  courseId: string;
}

export interface CourseRef {
  courseId: string;
  courseTitle: string;
  teacherId: string | null;
}

export type CourseSubmittedEvent = CourseRef;
export type CourseApprovedEvent = CourseRef;
export interface CourseRejectedEvent extends CourseRef {
  reason: string;
}

export interface CurriculumChangedEvent {
  courseId: string;
}

export interface LessonAddedEvent extends CourseRef {
  lessonId: string;
  lessonTitle: string;
}

export interface EnrollmentEvent extends CourseRef {
  studentId: string;
  enrollmentId: string;
}

export interface ReviewCreatedEvent extends CourseRef {
  rating: number;
}

export interface ReviewRepliedEvent extends CourseRef {
  reviewId: string;
  studentId: string;
}

export interface ReviewsChangedEvent {
  courseId: string;
}

export interface CourseCompletedEvent extends CourseRef {
  studentId: string;
  enrollmentId: string;
}

export interface OrderEvent {
  orderId: string;
  /** The readable number on the receipt: RC-1001. */
  reference: string;
  /** The order's own number: ORD-1001. */
  orderNumber: string;
  /** The buyer */
  userId: string | null;
  /** Bought for someone else (the buyer gets no access) */
  gift: boolean;
  currency: string;
  subtotal: number;
  discount: number;
  total: number;
  couponCode: string | null;
  provider: string;
  paidAt: Date | null;
  items: {
    itemId: string;
    /** "course" or "subscription" */
    kind: string;
    bundleId: string | null;
    planId: string | null;
    courseId: string | null;
    courseTitle: string;
    teacherId: string | null;
    price: number;
    finalPrice: number;
    /** Referred by this affiliate */
    affiliateId: string | null;
    affiliateCommission: number;
  }[];
}

export interface OrderNeedsAttentionEvent {
  orderId: string;
  reason: string;
}

export interface CertificateIssuedEvent {
  certificateId: string;
  code: string;
  userId: string;
  courseTitle: string;
}

export interface QuestionAskedEvent extends CourseRef {
  questionId: string;
  questionTitle: string;
  authorId: string;
}

export interface AnswerPostedEvent {
  questionId: string;
  questionTitle: string;
  questionAuthorId: string;
  answerAuthorId: string;
  courseId: string;
}

export interface PayoutEvent {
  payoutId: string;
  instructorId: string | null;
  amount: number;
  currency: string;
  /** Bank / wallet reference (paid) or the reason (rejected) */
  reference?: string | null;
  reason?: string | null;
}

export interface ReportCreatedEvent {
  reportId: string;
  targetType: string;
  targetId: string;
  reason: string;
  /** Open reports on this target, this one included */
  openReports: number;
}

export interface ReportResolvedEvent {
  targetType: string;
  targetId: string;
  action: string;
  reporterIds: string[];
}

export interface SessionsRevokedEvent {
  userId: string;
}

export interface SessionEndedEvent {
  userId: string;
  sessionId: string;
}

export interface UserDeletedEvent {
  userId: string;
}

export interface UserSuspendedEvent {
  userId: string;
  reason: string;
}

export interface PayoutAccountChangedEvent {
  userId: string;
  method: string;
  /** Last characters only, e.g. "•••• 4821" */
  maskedAccount: string;
}

export interface GiftRedeemedEvent {
  giftId: string;
  orderId: string;
  buyerId: string | null;
  recipientName: string;
  courseTitles: string[];
}
