import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from 'src/modules/users/entities/user.entity';

/**
 * What a notification is about, so apps can open the right screen:
 * `type` (course, lesson, order, live_session, assignment_submission...)
 * plus the ids it needs. String values only (push payloads).
 */
export type NotificationData = { type: string } & Record<string, string>;

@Entity('notifications')
@Index(['userId', 'isRead'])
// The inbox: newest first, per user
@Index(['userId', 'createdAt'])
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 200 })
  title: string;

  @Column('text')
  message: string;

  /** Deep link: what this is about (see NotificationData) */
  @Column({ type: 'jsonb', nullable: true })
  data: NotificationData | null;

  @Column({ default: false })
  isRead: boolean;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, (user) => user.notifications, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
