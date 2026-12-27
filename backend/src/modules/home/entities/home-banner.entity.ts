import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Where tapping a banner goes. */
export enum BannerLink {
  NONE = 'none',
  COURSE = 'course',
  BUNDLE = 'bundle',
  CATEGORY = 'category',
  SUBSCRIPTION = 'subscription',
  URL = 'url',
}

/** A promotional banner at the top of the home screen, set by admins. */
@Entity('home_banners')
@Index(['isActive', 'position'])
export class HomeBanner {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 120 })
  title: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  subtitle: string | null;

  /** Wide image (upload it with POST /uploads) */
  @Column({ type: 'varchar', length: 500 })
  imageUrl: string;

  @Column({ type: 'enum', enum: BannerLink, default: BannerLink.NONE })
  linkType: BannerLink;

  /** Course / bundle / category id, or an https URL (linkType url) */
  @Column({ type: 'varchar', length: 500, nullable: true })
  linkTarget: string | null;

  /** Only for readers of this language (null: everyone) */
  @Column({ type: 'varchar', length: 5, nullable: true })
  locale: string | null;

  /** Smaller first */
  @Column({ type: 'smallint', default: 0 })
  position: number;

  @Column({ default: true })
  isActive: boolean;

  /** Shown from / until (null: no limit) */
  @Column({ type: 'timestamptz', nullable: true })
  startsAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  endsAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
