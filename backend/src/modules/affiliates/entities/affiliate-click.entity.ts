import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Affiliate } from './affiliate.entity';

/**
 * A visit through a referral link (for the affiliate's stats). Visitors are
 * only kept as a hash of their IP and browser, and rows older than
 * AFFILIATE_CLICKS_RETENTION_DAYS are deleted.
 */
@Entity('affiliate_clicks')
@Index(['affiliateId', 'createdAt'])
export class AffiliateClick {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  affiliateId: string;

  @ManyToOne(() => Affiliate, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'affiliateId' })
  affiliate: Affiliate;

  /** The course the link pointed to, if any */
  @Column({ type: 'uuid', nullable: true })
  courseId: string | null;

  /** sha256 of IP + user agent: repeated visits within 30 minutes count once */
  @Column({ type: 'varchar', length: 64 })
  visitorHash: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
