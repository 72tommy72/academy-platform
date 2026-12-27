import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Course } from 'src/modules/courses/entities/course.entity';
import { Lesson } from 'src/modules/lessons/entities/lesson.entity';
import { User } from 'src/modules/users/entities/user.entity';

@Entity('enrollments')
@Unique('UQ_enrollment_student_course', ['studentId', 'courseId'])
export class Enrollment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  studentId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'studentId' })
  student: User;

  @Index()
  @Column({ type: 'uuid' })
  courseId: string;

  @ManyToOne(() => Course, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'courseId' })
  course: Course;

  /** Completed lessons / lessons in the course, 0-100 (computed on the server) */
  @Column({ type: 'smallint', default: 0 })
  progressPercent: number;

  @Column({ type: 'int', default: 0 })
  completedLessonsCount: number;

  /** Set once the student reaches 100% — stays true even if lessons are added later */
  @Column({ default: false })
  completed: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  /** Last lesson opened ("continue where you left off") */
  @Column({ type: 'uuid', nullable: true })
  lastLessonId: string | null;

  @ManyToOne(() => Lesson, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'lastLessonId' })
  lastLesson: Lesson | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastAccessedAt: Date | null;

  /** Enrolled through a subscription: access lasts while the subscription does */
  @Column({ default: false })
  viaSubscription: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  enrolledAt: Date;
}
