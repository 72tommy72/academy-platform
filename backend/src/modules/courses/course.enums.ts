/**
 * Course lifecycle:
 *
 *   draft ──submit──▶ pending_review ──approve──▶ published ──archive──▶ archived
 *     ▲                    │                          ▲                     │
 *     └──── (edit) ◀── rejected ◀──reject─┘            └──────restore────────┘
 */
export enum CourseStatus {
  DRAFT = 'draft',
  PENDING_REVIEW = 'pending_review',
  PUBLISHED = 'published',
  REJECTED = 'rejected',
  ARCHIVED = 'archived',
}

export enum CourseLevel {
  BEGINNER = 'beginner',
  INTERMEDIATE = 'intermediate',
  ADVANCED = 'advanced',
  ALL_LEVELS = 'all_levels',
}

export enum CourseSort {
  /** Best text match first (default when `search` is given) */
  RELEVANCE = 'relevance',
  NEWEST = 'newest',
  POPULAR = 'popular',
  RATING = 'rating',
  PRICE_ASC = 'price_asc',
  PRICE_DESC = 'price_desc',
  /** Admin review queue: waiting longest first (submittedAt) */
  SUBMITTED = 'submitted',
}

export enum PriceFilter {
  FREE = 'free',
  PAID = 'paid',
}
