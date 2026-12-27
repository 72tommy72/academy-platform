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
import { numericTransformer } from 'src/common/numeric.transformer';
import { User } from 'src/modules/users/entities/user.entity';
import { PayoutMethod, PayoutStatus } from '../payouts.enums';

export interface PayoutDestination {
  method: PayoutMethod;
  accountName: string;
  accountNumber: string;
  bankName: string | null;
}

/**
 * An instructor's request to be paid their available balance. The earnings
 * it covers point to it; rejecting or cancelling it releases them.
 */
@Entity('payouts')
@Index('UQ_payouts_open_per_currency', ['instructorId', 'currency'], {
  unique: true,
  where: `"status" IN ('requested', 'processing')`,
})
export class Payout {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  instructorId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'instructorId' })
  instructor: User | null;

  @Index()
  @Column({ type: 'enum', enum: PayoutStatus, default: PayoutStatus.REQUESTED })
  status: PayoutStatus;

  @Column({ length: 3 })
  currency: string;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: numericTransformer,
  })
  amount: number;

  /** Where to send the money, frozen when the payout was requested */
  @Column({ type: 'jsonb' })
  destination: PayoutDestination;

  /** When the instructor last changed the destination (recent = look twice) */
  @Column({ type: 'timestamptz', nullable: true })
  destinationUpdatedAt: Date | null;

  /** Bank / wallet transfer reference, set when paid */
  @Column({ type: 'varchar', length: 100, nullable: true })
  reference: string | null;

  /** Admin note, or why the payout was rejected */
  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  processedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'processedById' })
  processedBy: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  processedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
