import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from 'src/modules/users/entities/user.entity';
import {
  ModerationAction,
  ReportReason,
  ReportStatus,
  ReportTarget,
} from '../moderation.enums';

/**
 * A user flagging content (or another user) for the admins. All open reports
 * on the same item are resolved together.
 */
@Entity('reports')
@Index(['targetType', 'targetId', 'status'])
@Index(
  'UQ_reports_open_per_reporter',
  ['reporterId', 'targetType', 'targetId'],
  { unique: true, where: `"status" = 'open'` },
)
export class Report {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  reporterId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'reporterId' })
  reporter: User | null;

  @Column({ type: 'enum', enum: ReportTarget })
  targetType: ReportTarget;

  /** Not a foreign key: the item may be deleted, the report stays */
  @Column({ type: 'uuid' })
  targetId: string;

  /** Author of the item when it was reported (evidence survives deletion) */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  targetOwnerId: string | null;

  /** First words of the item when it was reported */
  @Column({ type: 'varchar', length: 200, nullable: true })
  targetSummary: string | null;

  @Column({ type: 'enum', enum: ReportReason })
  reason: ReportReason;

  @Column({ type: 'text', nullable: true })
  details: string | null;

  @Index()
  @Column({ type: 'enum', enum: ReportStatus, default: ReportStatus.OPEN })
  status: ReportStatus;

  @Column({ type: 'enum', enum: ModerationAction, nullable: true })
  action: ModerationAction | null;

  /** Admin note */
  @Column({ type: 'text', nullable: true })
  resolution: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  resolvedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'resolvedById' })
  resolvedBy: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
