import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** Override of a feature's default (see features.ts). */
@Entity('feature_flags')
export class FeatureFlag {
  @PrimaryColumn({ length: 64 })
  key: string;

  @Column({ default: true })
  enabled: boolean;

  /** Share of users (0-100) who get the feature, stable per user */
  @Column({ type: 'smallint', default: 100 })
  rolloutPercent: number;

  /** Only these roles (empty = everyone) */
  @Column('text', { array: true, default: () => "'{}'" })
  roles: string[];

  /** Always on for these users, even when disabled (testers) */
  @Column('uuid', { array: true, default: () => "'{}'" })
  userIds: string[];

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
