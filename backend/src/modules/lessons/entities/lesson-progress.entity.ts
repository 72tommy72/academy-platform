import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { User } from 'src/modules/users/entities/user.entity';
import { Lesson } from './lesson.entity';

/** One row per (student, lesson) the student has opened. */
@Entity('lesson_progress')
@Unique('UQ_lesson_progress_student_lesson', ['studentId', 'lessonId'])
@Index(['studentId', 'courseId'])
export class LessonProgress {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  studentId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'studentId' })
  student: User;

  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => Lesson, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lessonId' })
  lesson: Lesson;

  /** Denormalised for per-course aggregation */
  @Column({ type: 'uuid' })
  courseId: string;

  @Column({ default: false })
  completed: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  /** Where the student stopped in the video ("continue watching") */
  @Column({ type: 'int', default: 0 })
  lastPositionSeconds: number;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
