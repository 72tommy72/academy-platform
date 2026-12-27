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
import { Order } from 'src/modules/commerce/entities/order.entity';
import { OrderItem } from 'src/modules/commerce/entities/order-item.entity';
import { User } from 'src/modules/users/entities/user.entity';
import { EarningType } from '../payouts.enums';
import { Payout } from './payout.entity';

const money = {
  type: 'numeric' as const,
  precision: 12,
  scale: 2,
  transformer: numericTransformer,
};

/**
 * Earnings ledger: one row per sold course, and one negative row when that
 * sale is refunded; instructors' shares of subscriptions; affiliate
 * commissions. `instructorId` is whoever earned the row. Rows are never updated except to attach them
 * to a payout, so balances are always sums over the ledger.
 */
@Entity('earnings')
@Index(['instructorId', 'currency', 'payoutId'])
@Index('UQ_earnings_item_type', ['orderItemId', 'type'], { unique: true })
@Index(
  'UQ_earnings_subscription',
  ['subscriptionPeriodId', 'courseId', 'type'],
  { unique: true, where: '"subscriptionPeriodId" IS NOT NULL' },
)
export class Earning {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  instructorId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'instructorId' })
  instructor: User | null;

  @Column({ type: 'enum', enum: EarningType })
  type: EarningType;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  orderId: string | null;

  @ManyToOne(() => Order, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'orderId' })
  order: Order | null;

  @Column({ type: 'uuid', nullable: true })
  orderItemId: string | null;

  @ManyToOne(() => OrderItem, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'orderItemId' })
  orderItem: OrderItem | null;

  @Column({ type: 'uuid', nullable: true })
  courseId: string | null;

  /** Subscription shares: the period they come from (orderItemId stays empty) */
  @Column({ type: 'uuid', nullable: true })
  subscriptionPeriodId: string | null;

  /** Snapshot, kept if the course is deleted */
  @Column({ length: 200 })
  courseTitle: string;

  @Column({ length: 3 })
  currency: string;

  /**
   * The amount shared: what the buyer paid for the course minus any
   * affiliate commission (the commission itself on `affiliate` rows);
   * negative for a refund
   */
  @Column(money)
  gross: number;

  /** Platform's share */
  @Column(money)
  platformFee: number;

  /** Instructor's share: gross - platformFee */
  @Column(money)
  net: number;

  /** PLATFORM_FEE_PERCENT at the time of the sale */
  @Column({ ...money, precision: 5 })
  feePercent: number;

  /** End of the refund window: the amount can be paid out from then on */
  @Column({ type: 'timestamptz' })
  availableAt: Date;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  payoutId: string | null;

  @ManyToOne(() => Payout, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'payoutId' })
  payout: Payout | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
