import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from 'src/modules/users/entities/user.entity';
import { Order } from './order.entity';

export enum GiftStatus {
  /** The order isn't paid yet */
  PENDING_PAYMENT = 'pending_payment',
  /** Paid; the code was emailed to the recipient */
  SENT = 'sent',
  REDEEMED = 'redeemed',
  /** The order was refunded: the code stopped working (and access went) */
  REVOKED = 'revoked',
}

/** Courses bought for someone else: the recipient redeems them with an emailed code. */
@Entity('gifts')
export class Gift {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** One gift per order (unique through the one-to-one relation) */
  @Column({ type: 'uuid' })
  orderId: string;

  @OneToOne(() => Order, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'orderId' })
  order: Order;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  buyerId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'buyerId' })
  buyer: User | null;

  @Column({ length: 255 })
  recipientEmail: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  recipientName: string | null;

  /** A few words from the buyer, in the email */
  @Column({ type: 'text', nullable: true })
  message: string | null;

  /** SHA-256 of the code (the code itself only goes out by email) */
  @Index({ unique: true, where: '"codeHash" IS NOT NULL' })
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  codeHash: string | null;

  @Column({
    type: 'enum',
    enum: GiftStatus,
    default: GiftStatus.PENDING_PAYMENT,
  })
  status: GiftStatus;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  /** Emails sent again by the buyer (capped) */
  @Column({ type: 'smallint', default: 0 })
  resendCount: number;

  @Column({ type: 'timestamptz', nullable: true })
  redeemedAt: Date | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  redeemedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'redeemedById' })
  redeemedBy: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
