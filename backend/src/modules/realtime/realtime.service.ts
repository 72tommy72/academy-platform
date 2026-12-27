import { Injectable } from '@nestjs/common';
import { Namespace } from 'socket.io';

/** Server -> client events (see README "Real-time"). */
export const RealtimeEvents = {
  READY: 'ready',
  NOTIFICATION: 'notification:new',
  ORDER_UPDATED: 'order:updated',
  PAYOUT_UPDATED: 'payout:updated',
  QUESTION_NEW: 'question:new',
  ANSWER_NEW: 'answer:new',
  LESSON_NEW: 'lesson:new',
  /** The course instructor posted an announcement */
  ANNOUNCEMENT_NEW: 'announcement:new',
  /** A live session was scheduled, rescheduled, cancelled or got a recording */
  LIVE_UPDATED: 'live:updated',
  /** A live session starts within the hour */
  LIVE_STARTING: 'live:starting',
  /** To the instructor: a student handed in an assignment */
  ASSIGNMENT_SUBMITTED: 'assignment:submitted',
  /** To the student: their submission was approved or sent back */
  ASSIGNMENT_REVIEWED: 'assignment:reviewed',
  /** Sent just before the server closes a connection whose token expired. */
  SESSION_EXPIRED: 'session:expired',
} as const;

export const userRoom = (userId: string) => `user:${userId}`;
export const courseRoom = (courseId: string) => `course:${courseId}`;
export const sessionRoom = (sessionId: string) => `session:${sessionId}`;

/**
 * Pushes events to connected clients. With Redis the Socket.IO adapter
 * forwards them to every API instance, so it doesn't matter which instance a
 * user is connected to. Without a server (scripts, the worker in tests) it's a
 * no-op.
 */
@Injectable()
export class RealtimeService {
  private server?: Namespace;

  attach(server: Namespace) {
    this.server = server;
  }

  toUser(userId: string | null | undefined, event: string, payload: unknown) {
    if (userId) this.server?.to(userRoom(userId)).emit(event, payload);
  }

  toUsers(userIds: string[], event: string, payload: unknown) {
    if (userIds.length) {
      this.server?.to(userIds.map(userRoom)).emit(event, payload);
    }
  }

  toCourse(courseId: string, event: string, payload: unknown) {
    this.server?.to(courseRoom(courseId)).emit(event, payload);
  }

  /** Ends every connection of a user, on every instance (sessions revoked). */
  disconnectUser(userId: string) {
    this.server?.in(userRoom(userId)).disconnectSockets(true);
  }

  /** Ends the connections of one signed-in device, on every instance. */
  disconnectSession(sessionId: string) {
    this.server?.in(sessionRoom(sessionId)).disconnectSockets(true);
  }

  /** Takes a user's connections out of a course room (access removed). */
  leaveCourse(userId: string, courseId: string) {
    this.server?.in(userRoom(userId)).socketsLeave(courseRoom(courseId));
  }
}
