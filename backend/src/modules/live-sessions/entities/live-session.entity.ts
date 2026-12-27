import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Course } from 'src/modules/courses/entities/course.entity';

export enum LiveProvider {
  /** A meeting URL pasted by the instructor (Google Meet, Teams, Zoom...) */
  LINK = 'link',
  /** A Jitsi Meet room created automatically */
  JITSI = 'jitsi',
  /** A Zoom meeting created through the Zoom API (ZOOM_* keys) */
  ZOOM = 'zoom',
}

/** Scheduled live class of a course. */
@Entity('live_sessions')
@Index(['courseId', 'startsAt'])
export class LiveSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  courseId: string;

  @ManyToOne(() => Course, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'courseId' })
  course: Course;

  @Column({ length: 200 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Index()
  @Column({ type: 'timestamptz' })
  startsAt: Date;

  @Column({ type: 'smallint' })
  durationMinutes: number;

  @Column({ type: 'enum', enum: LiveProvider })
  provider: LiveProvider;

  /** Given to participants only around the session (POST /live-sessions/:id/join) */
  @Column({ type: 'text', select: false })
  joinUrl: string;

  /** Zoom: the host's start link (instructor only) */
  @Column({ type: 'text', nullable: true, select: false })
  hostUrl: string | null;

  /** Zoom meeting id (updates and cancellation) */
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  providerMeetingId: string | null;

  @Column({ type: 'text', nullable: true })
  recordingUrl: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  /** "Starting in an hour" was sent (reset on reschedule) */
  @Column({ type: 'timestamptz', nullable: true })
  reminderSentAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
