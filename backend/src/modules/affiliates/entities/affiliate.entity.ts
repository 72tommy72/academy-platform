import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { numericTransformer } from 'src/common/numeric.transformer';
import { User } from 'src/modules/users/entities/user.entity';

/**
 * A user's affiliate profile: their referral code. Any user can join; the
 * commissions land in the same earnings ledger as instructor sales and are
 * withdrawn with the same payouts.
 */
@Entity('affiliates')
export class Affiliate {
  @PrimaryColumn({ type: 'uuid' })
  userId: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  /** Uppercase letters and digits, used in links: ?ref=CODE */
  @Column({ type: 'varchar', length: 20, unique: true })
  code: string;

  /** Suspended affiliates' links stop earning */
  @Column({ default: true })
  isActive: boolean;

  /** Overrides AFFILIATE_COMMISSION_PERCENT for this affiliate */
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  commissionPercent: number | null;

  /** Admin note (why suspended, special deal...) */
  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
