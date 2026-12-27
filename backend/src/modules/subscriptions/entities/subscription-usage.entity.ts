import {
  CreateDateColumn,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { SubscriptionPeriod } from './subscription-period.entity';

/**
 * A lesson a subscriber worked on during a period (watched, completed,
 * approved). Written as it happens and never changed, so sharing a finished
 * period between instructors gives the same result however late or often it
 * runs.
 */
@Entity('subscription_usage')
@Index(['periodId', 'courseId'])
export class SubscriptionUsage {
  @PrimaryColumn({ type: 'uuid' })
  periodId: string;

  @ManyToOne(() => SubscriptionPeriod, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'periodId' })
  period: SubscriptionPeriod;

  /** No foreign key: deleting a lesson later doesn't erase the work done */
  @PrimaryColumn({ type: 'uuid' })
  lessonId: string;

  @Column({ type: 'uuid' })
  courseId: string;

  @Index()
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
