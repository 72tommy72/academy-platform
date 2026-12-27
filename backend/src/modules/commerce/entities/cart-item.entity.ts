import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Bundle } from 'src/modules/bundles/entities/bundle.entity';
import { Course } from 'src/modules/courses/entities/course.entity';
import { User } from 'src/modules/users/entities/user.entity';

/** A course or a bundle in someone's cart (kept on the server: same cart on every device). */
@Entity('cart_items')
@Index('UQ_cart_items_user_course', ['userId', 'courseId'], {
  unique: true,
  where: '"courseId" IS NOT NULL',
})
@Index('UQ_cart_items_user_bundle', ['userId', 'bundleId'], {
  unique: true,
  where: '"bundleId" IS NOT NULL',
})
@Check(
  'CHK_cart_items_one_target',
  '("courseId" IS NULL) <> ("bundleId" IS NULL)',
)
export class CartItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  courseId: string | null;

  @ManyToOne(() => Course, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'courseId' })
  course: Course | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  bundleId: string | null;

  @ManyToOne(() => Bundle, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'bundleId' })
  bundle: Bundle | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
