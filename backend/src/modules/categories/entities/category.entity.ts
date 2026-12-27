import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Course } from 'src/modules/courses/entities/course.entity';

@Entity('categories')
export class Category {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 100, unique: true })
  name: string;

  /**
   * The Arabic label. Content is entered by an admin, so it can be empty: the
   * client falls back to `name` when the Arabic UI has nothing better to show.
   */
  @Column({ type: 'varchar', length: 100, nullable: true })
  nameAr: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => Course, (course) => course.category)
  courses: Course[];
}
