import { Exclude } from 'class-transformer';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { numericTransformer } from 'src/common/numeric.transformer';
import { Course } from 'src/modules/courses/entities/course.entity';
import { User } from 'src/modules/users/entities/user.entity';
import { Order } from './order.entity';

const money = {
  type: 'numeric' as const,
  precision: 10,
  scale: 2,
  transformer: numericTransformer,
};

export enum OrderItemKind {
  COURSE = 'course',
  SUBSCRIPTION = 'subscription',
}

/** One course (or subscription period) in an order, with prices frozen at purchase time. */
@Entity('order_items')
export class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'enum', enum: OrderItemKind, default: OrderItemKind.COURSE })
  kind: OrderItemKind;

  /** Bought as part of this bundle (its price split across the courses) */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  bundleId: string | null;

  /** kind = subscription: the plan bought */
  @Column({ type: 'uuid', nullable: true })
  planId: string | null;

  @Index()
  @Column({ type: 'uuid' })
  orderId: string;

  @ManyToOne(() => Order, (order) => order.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'orderId' })
  order: Order;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  courseId: string | null;

  @ManyToOne(() => Course, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'courseId' })
  course: Course | null;

  /** Course title, or the plan name for a subscription */
  @Column({ length: 200 })
  courseTitle: string;

  /** Instructor at purchase time (for revenue reports) */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  teacherId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'teacherId' })
  teacher: User | null;

  @Column(money)
  price: number;

  @Column({ ...money, default: 0 })
  discount: number;

  /** price - discount: what the buyer actually paid for this course */
  @Column(money)
  finalPrice: number;

  /** Referred by this affiliate (never shown to the buyer) */
  @Exclude()
  @Index()
  @Column({ type: 'uuid', nullable: true })
  affiliateId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'affiliateId' })
  affiliate: User | null;

  /**
   * The affiliate's commission, taken from finalPrice before the
   * instructor / platform split (never shown to the buyer)
   */
  @Exclude()
  @Column({ ...money, default: 0 })
  affiliateCommission: number;

  /**
   * Whether this order gave the holder the course. False for a gift's course
   * the redeemer already had: a refund leaves it with them.
   */
  @Exclude()
  @Column({ default: true })
  accessGranted: boolean;

  /**
   * The holder had the course through their subscription before: a refund
   * gives it back to the subscription instead of removing it.
   */
  @Exclude()
  @Column({ default: false })
  restoreSubscription: boolean;
}
