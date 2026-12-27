import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { numericTransformer } from 'src/common/numeric.transformer';
import { Course } from 'src/modules/courses/entities/course.entity';
import { Bundle } from './bundle.entity';

@Entity('bundle_courses')
export class BundleCourse {
  @PrimaryColumn({ type: 'uuid' })
  bundleId: string;

  @ManyToOne(() => Bundle, (b) => b.courses, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bundleId' })
  bundle: Bundle;

  @Index()
  @PrimaryColumn({ type: 'uuid' })
  courseId: string;

  @ManyToOne(() => Course, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'courseId' })
  course: Course;

  @Column({ type: 'smallint', default: 0 })
  position: number;

  /**
   * The course's price when the bundle was saved: the bundle price is split
   * by these, so an instructor changing a price later can't move money
   * between the instructors of a bundle.
   */
  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    transformer: numericTransformer,
  })
  listPrice: number;
}
