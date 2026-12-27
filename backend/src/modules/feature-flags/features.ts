/**
 * Every feature flag the code knows about, with its default. A row in
 * `feature_flags` overrides the default; unknown keys can't be created, so a
 * typo never silently turns into a new, always-off flag.
 */
export const FEATURES = {
  bundles: {
    description: 'Course bundles (several courses at one price)',
    default: true,
  },
  subscriptions: {
    description: 'Subscription plans giving access to included courses',
    default: true,
  },
  live_sessions: {
    description: 'Scheduled live sessions for enrolled students',
    default: true,
  },
  assignments: {
    description: 'Assignment lessons with submissions and grading',
    default: true,
  },
  affiliates: {
    description: 'Affiliate program: referral links and commissions',
    default: true,
  },
  instructor_analytics: {
    description: 'Course analytics for instructors',
    default: true,
  },
  gifts: {
    description: 'Buying courses as a gift for someone else',
    default: true,
  },
  refund_requests: {
    description:
      'Buyers ask for a refund in the app; admins approve or decline',
    default: true,
  },
} as const;

export type FeatureKey = keyof typeof FEATURES;

export const isFeatureKey = (key: string): key is FeatureKey =>
  Object.prototype.hasOwnProperty.call(FEATURES, key);
