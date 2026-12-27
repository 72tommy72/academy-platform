import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { numericTransformer } from 'src/common/numeric.transformer';
import { OrderItem } from 'src/modules/commerce/entities/order-item.entity';
import { User } from 'src/modules/users/entities/user.entity';
import { SubscriptionPlan } from './subscription-plan.entity';

/**
 * One paid stretch of subscription (a month or a year). Buying again adds a
 * period that starts when the last one ends. The user is a subscriber while
 * a non-refunded period covers "now".
 */
@Entity('subscription_periods')
@Index(['userId', 'endsAt'])
export class SubscriptionPeriod {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'uuid', nullable: true })
  planId: string | null;

  @ManyToOne(() => SubscriptionPlan, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'planId' })
  plan: SubscriptionPlan | null;

  @Column({ length: 100 })
  planName: string;

  @Column({ type: 'uuid', nullable: true })
  orderId: string | null;

  /** The paid order item: one period per purchase */
  @Index({ unique: true })
  @Column({ type: 'uuid', nullable: true })
  orderItemId: string | null;

  @ManyToOne(() => OrderItem, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'orderItemId' })
  orderItem: OrderItem | null;

  @Column({ type: 'timestamptz' })
  startsAt: Date;

  @Column({ type: 'timestamptz' })
  endsAt: Date;

  /** What was paid for this period */
  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    transformer: numericTransformer,
  })
  amount: number;

  @Column({ length: 3 })
  currency: string;

  /** Refunded: the period no longer gives access */
  @Column({ type: 'timestamptz', nullable: true })
  refundedAt: Date | null;

  /** "Your subscription ends soon" was sent */
  @Column({ type: 'timestamptz', nullable: true })
  reminderSentAt: Date | null;

  /** The instructors' share was added to the earnings ledger */
  @Column({ type: 'timestamptz', nullable: true })
  distributedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
