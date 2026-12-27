import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Course } from 'src/modules/courses/entities/course.entity';
import { Lesson } from 'src/modules/lessons/entities/lesson.entity';
import { Upload } from 'src/modules/uploads/entities/upload.entity';
import { User } from 'src/modules/users/entities/user.entity';

export enum SubmissionStatus {
  /** Waiting for the instructor */
  SUBMITTED = 'submitted',
  /** Approved: the lesson is completed */
  PASSED = 'passed',
  /** Sent back with feedback: the student can hand in a new version */
  NEEDS_REVISION = 'needs_revision',
}

/**
 * One version of a student's work for an assignment lesson. A student has at
 * most one submission waiting for review (partial unique index) and hands in
 * a new version after a "needs revision" review.
 */
@Entity('assignment_submissions')
@Index(['lessonId', 'studentId', 'attempt'], { unique: true })
@Index('UQ_assignment_submissions_pending', ['lessonId', 'studentId'], {
  unique: true,
  where: `"status" = 'submitted'`,
})
@Index(['courseId', 'status', 'createdAt'])
export class AssignmentSubmission {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => Lesson, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lessonId' })
  lesson: Lesson;

  /** Denormalised from the lesson (instructor queues) */
  @Column({ type: 'uuid' })
  courseId: string;

  @ManyToOne(() => Course, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'courseId' })
  course: Course;

  @Column({ type: 'uuid' })
  studentId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'studentId' })
  student: User;

  /** 1 for the first version, then 2, 3... */
  @Column({ type: 'smallint' })
  attempt: number;

  /** The answer itself, or notes about the attached work (Markdown) */
  @Column({ type: 'text', nullable: true })
  text: string | null;

  /** A link to the work (repository, document, video...) */
  @Column({ type: 'varchar', length: 1000, nullable: true })
  link: string | null;

  /** Attached file (private storage, signed links) */
  @Column({ type: 'uuid', nullable: true })
  fileId: string | null;

  @ManyToOne(() => Upload, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'fileId' })
  file: Upload | null;

  @Column({
    type: 'enum',
    enum: SubmissionStatus,
    default: SubmissionStatus.SUBMITTED,
  })
  status: SubmissionStatus;

  /** Optional grade, 0-100 */
  @Column({ type: 'smallint', nullable: true })
  score: number | null;

  @Column({ type: 'text', nullable: true })
  feedback: string | null;

  @Column({ type: 'uuid', nullable: true })
  reviewedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'reviewedById' })
  reviewedBy: User | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
