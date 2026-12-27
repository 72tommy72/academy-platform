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
import { User } from 'src/modules/users/entities/user.entity';

/**
 * Issued once when a student completes a course. Names and titles are
 * snapshots, so the certificate never changes after issuing.
 */
@Entity('certificates')
@Unique('UQ_certificate_user_course', ['userId', 'courseId'])
export class Certificate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Public verification code, e.g. "LMS-7K3Q-9XWD" */
  @Index({ unique: true })
  @Column({ length: 20 })
  code: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'uuid', nullable: true })
  courseId: string | null;

  @ManyToOne(() => Course, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'courseId' })
  course: Course | null;

  @Column({ length: 100 })
  studentName: string;

  @Column({ length: 200 })
  courseTitle: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  instructorName: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  issuedAt: Date;
}
