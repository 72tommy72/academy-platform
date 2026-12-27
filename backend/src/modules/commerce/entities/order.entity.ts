import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { numericTransformer } from 'src/common/numeric.transformer';
import { User } from 'src/modules/users/entities/user.entity';
import { OrderStatus, PaymentProvider } from '../commerce.enums';
import { Coupon } from './coupon.entity';
import { OrderItem } from './order-item.entity';

const money = {
  type: 'numeric' as const,
  precision: 10,
  scale: 2,
  transformer: numericTransformer,
};

/**
 * A purchase of one or more courses. Orders are financial records: they are
 * kept (user set to NULL) even if the user or a course is deleted.
 */
@Entity('orders')
@Index(['userId', 'status'])
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'userId' })
  user: User | null;

  @Index()
  @Column({ type: 'enum', enum: OrderStatus, default: OrderStatus.PENDING })
  status: OrderStatus;

  /**
   * The order's own readable number (ORD-1001): what the buyer quotes, what
   * support searches for, and what the receipt prints next to its own number.
   */
  @Index('IDX_orders_order_number', { unique: true })
  @Column({ type: 'varchar', length: 20, nullable: true })
  orderNumber: string | null;

  /**
   * The readable number the receipt carries (RC-1001). Allocated once, when
   * the payment is recorded, and kept for the life of the order — a refunded
   * receipt keeps the number it was issued with.
   */
  @Index('IDX_orders_receipt_number', { unique: true })
  @Column({ type: 'varchar', length: 20, nullable: true })
  receiptNumber: string | null;

  @Column({ length: 3 })
  currency: string;

  @Column(money)
  subtotal: number;

  @Column({ ...money, default: 0 })
  discount: number;

  @Column(money)
  total: number;

  @Column({ type: 'uuid', nullable: true })
  couponId: string | null;

  @ManyToOne(() => Coupon, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'couponId' })
  coupon: Coupon | null;

  /** Snapshot of the code used, kept even if the coupon is deleted */
  @Column({ type: 'varchar', length: 40, nullable: true })
  couponCode: string | null;

  @Column({ type: 'enum', enum: PaymentProvider })
  provider: PaymentProvider;

  /** Paymob intention id */
  @Column({ type: 'varchar', nullable: true })
  providerIntentionId: string | null;

  /** Paymob order id */
  @Index()
  @Column({ type: 'varchar', nullable: true })
  providerOrderId: string | null;

  /** Paymob transaction id of the successful payment (one transaction pays one order) */
  @Index('UQ_orders_provider_transaction', {
    unique: true,
    where: '"providerTransactionId" IS NOT NULL',
  })
  @Column({ type: 'varchar', nullable: true })
  providerTransactionId: string | null;

  /** Where the buyer pays (resumable while the order is pending) */
  @Column({ type: 'text', nullable: true })
  checkoutUrl: string | null;

  @Column({ type: 'text', nullable: true })
  failureReason: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  refundedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  refundReason: string | null;

  /** Provider id of the refund transaction (API refunds) */
  @Column({ type: 'varchar', nullable: true })
  providerRefundId: string | null;

  /** When course access was removed after the refund (retries skip it) */
  @Column({ type: 'timestamptz', nullable: true })
  accessRevokedAt: Date | null;

  /** Why an admin should look at this order (null once resolved) */
  @Column({ type: 'text', nullable: true })
  attentionReason: string | null;

  @Index({ where: '"attentionAt" IS NOT NULL' })
  @Column({ type: 'timestamptz', nullable: true })
  attentionAt: Date | null;

  /** Bought for someone else (see Gift): the buyer gets no access */
  @Column({ default: false })
  isGift: boolean;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: ['insert'] })
  items: OrderItem[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
