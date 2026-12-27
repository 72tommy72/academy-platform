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
import { User } from 'src/modules/users/entities/user.entity';
import { Order } from './order.entity';

export enum RefundRequestReason {
  NOT_AS_DESCRIBED = 'not_as_described',
  TECHNICAL_PROBLEM = 'technical_problem',
  BOUGHT_BY_MISTAKE = 'bought_by_mistake',
  QUALITY = 'quality',
  OTHER = 'other',
}

export enum RefundRequestStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  CANCELLED = 'cancelled',
}

/** A buyer asking for their money back; an admin approves (refund) or declines. */
@Entity('refund_requests')
@Index(['status', 'createdAt'])
// One request waiting per order
@Index('UQ_refund_requests_pending_order', ['orderId'], {
  unique: true,
  where: `"status" = 'pending'`,
})
export class RefundRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  orderId: string;

  @ManyToOne(() => Order, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'orderId' })
  order: Order;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'userId' })
  user: User | null;

  @Column({ type: 'enum', enum: RefundRequestReason })
  reason: RefundRequestReason;

  @Column({ type: 'text', nullable: true })
  details: string | null;

  @Column({
    type: 'enum',
    enum: RefundRequestStatus,
    default: RefundRequestStatus.PENDING,
  })
  status: RefundRequestStatus;

  /** The admin's note to the buyer (required when declining) */
  @Column({ type: 'text', nullable: true })
  adminNote: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  decidedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'decidedById' })
  decidedBy: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
