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
import { BundleCourse } from './bundle-course.entity';

/**
 * Several courses sold together at one price. When bought, the price is
 * split across the courses (in proportion to their prices), so each course
 * is an ordinary order item: access, refunds and instructor earnings work as
 * for a single course.
 */
@Entity('bundles')
export class Bundle {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 200 })
  title: string;

  @Index({ unique: true })
  @Column({ length: 220 })
  slug: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    transformer: numericTransformer,
  })
  price: number;

  @Column({ length: 3 })
  currency: string;

  /** Creator: an instructor (own courses only) or an admin */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  ownerId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'ownerId' })
  owner: User | null;

  /** Listed and purchasable (as long as all its courses are published) */
  @Column({ default: false })
  isPublished: boolean;

  @OneToMany(() => BundleCourse, (bc) => bc.bundle, { cascade: true })
  courses: BundleCourse[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
