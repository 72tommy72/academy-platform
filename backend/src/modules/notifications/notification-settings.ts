/**
 * What users can turn off. The in-app inbox always receives everything;
 * these switches only stop pushes to phones and the optional emails.
 * Security and money emails (activation, password reset, 2FA changes,
 * receipts, refunds, payouts, payout details changed, suspension) are
 * always sent.
 */
export const PUSH_CATEGORIES = [
  /** Courses I learn or teach: enrollments, new lessons, Q&A, live sessions, assignments, certificates, announcements, reviews */
  'courses',
  /** Orders and subscription reminders */
  'purchases',
  /** Payouts, earnings, referral commissions */
  'earnings',
  /** Admins: orders, refund requests, payouts and reports to handle, courses to review */
  'admin',
] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

export const EMAIL_CATEGORIES = [
  /** Live session reminders, certificate ready, course approved / needs changes */
  'courses',
  /** Subscription ending soon */
  'purchases',
] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

export interface NotificationSettings {
  push: Record<PushCategory, boolean>;
  email: Record<EmailCategory, boolean>;
}

/** Category of a notification by its deep-link type (unknown: always sent). */
const CATEGORY_OF_TYPE: Record<string, PushCategory> = {
  course: 'courses',
  lesson: 'courses',
  question: 'courses',
  live_session: 'courses',
  assignment_submission: 'courses',
  certificate: 'courses',
  announcement: 'courses',
  course_reviews: 'courses',
  review_reply: 'courses',
  order: 'purchases',
  subscription: 'purchases',
  payout: 'earnings',
  earnings: 'earnings',
  affiliate: 'earnings',
  admin_order: 'admin',
  admin_payout: 'admin',
  admin_report: 'admin',
  admin_refund_request: 'admin',
  course_review: 'admin',
};

export const categoryOf = (type: string | null | undefined) =>
  type ? (CATEGORY_OF_TYPE[type] ?? null) : null;

/** Stored settings (possibly partial or from an older version) with the defaults: all on. */
export function withDefaults(stored: unknown): NotificationSettings {
  const saved = (stored ?? {}) as {
    push?: Partial<Record<string, unknown>>;
    email?: Partial<Record<string, unknown>>;
  };
  const pick = <K extends string>(
    keys: readonly K[],
    values?: Partial<Record<string, unknown>>,
  ) =>
    Object.fromEntries(
      keys.map((key) => [key, values?.[key] !== false]),
    ) as Record<K, boolean>;
  return {
    push: pick(PUSH_CATEGORIES, saved.push),
    email: pick(EMAIL_CATEGORIES, saved.email),
  };
}

/** Whether a push of this notification type is wanted. */
export const wantsPush = (stored: unknown, type: string | null | undefined) => {
  const category = categoryOf(type);
  return !category || withDefaults(stored).push[category];
};
