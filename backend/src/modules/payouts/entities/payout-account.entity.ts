import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from 'src/modules/users/entities/user.entity';
import { PayoutMethod } from '../payouts.enums';

/** Where an instructor wants to receive payouts (one per instructor). */
@Entity('payout_accounts')
export class PayoutAccount {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  userId: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'enum', enum: PayoutMethod })
  method: PayoutMethod;

  /** Account holder name */
  @Column({ length: 100 })
  accountName: string;

  /** IBAN / account number, InstaPay address, or wallet phone number */
  @Column({ length: 64 })
  accountNumber: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  bankName: string | null;

  /** Bumped only when the destination itself changes (method / number) */
  @Column({ type: 'timestamptz', default: () => 'now()' })
  destinationUpdatedAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
