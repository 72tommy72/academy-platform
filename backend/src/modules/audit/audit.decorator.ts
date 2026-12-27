import { SetMetadata } from '@nestjs/common';

export const AUDIT_KEY = 'audit';

export interface AuditOptions {
  /** Kind of object acted on: "course", "order", "user", ... */
  target: string;
  /**
   * Where the target id comes from: a route param (default "id"),
   * "response" for `result.id`, or "actor" for the user making the call.
   */
  targetId?: string;
  /** Request body fields worth keeping. Never list secrets. */
  body?: string[];
  /** Record only when an admin does it (routes shared with owners) */
  adminOnly?: boolean;
}

export interface AuditMetadata extends AuditOptions {
  action: string;
}

/**
 * Records a successful call of the route in the audit log.
 * @example @Audit('course.approved', { target: 'course' })
 */
export const Audit = (action: string, options: AuditOptions) =>
  SetMetadata(AUDIT_KEY, { action, ...options } satisfies AuditMetadata);
