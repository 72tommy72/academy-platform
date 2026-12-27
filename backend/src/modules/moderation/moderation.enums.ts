export enum ReportTarget {
  COURSE = 'course',
  REVIEW = 'review',
  QUESTION = 'question',
  ANSWER = 'answer',
  USER = 'user',
}

export enum ReportReason {
  SPAM = 'spam',
  INAPPROPRIATE = 'inappropriate',
  HARASSMENT = 'harassment',
  COPYRIGHT = 'copyright',
  MISLEADING = 'misleading',
  OTHER = 'other',
}

export enum ReportStatus {
  OPEN = 'open',
  RESOLVED = 'resolved',
  DISMISSED = 'dismissed',
}

export enum ModerationAction {
  /** No violation */
  DISMISS = 'dismiss',
  /** Delete the review / question / answer, or unpublish (archive) the course */
  REMOVE_CONTENT = 'remove_content',
  /** Suspend the author (or the reported user) */
  SUSPEND_USER = 'suspend_user',
}
