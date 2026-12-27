import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Lesson } from 'src/modules/lessons/entities/lesson.entity';
import { User } from 'src/modules/users/entities/user.entity';

export interface QuizAnswer {
  questionId: string;
  optionIds: string[];
}

@Entity('quiz_attempts')
@Index(['studentId', 'lessonId'])
export class QuizAttempt {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => Lesson, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lessonId' })
  lesson: Lesson;

  @Column({ type: 'uuid' })
  studentId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'studentId' })
  student: User;

  @Column({ type: 'uuid' })
  courseId: string;

  @Column({ type: 'jsonb' })
  answers: QuizAnswer[];

  /** 0-100 */
  @Column({ type: 'smallint' })
  score: number;

  @Column({ type: 'smallint' })
  correctCount: number;

  @Column({ type: 'smallint' })
  questionsCount: number;

  @Column()
  passed: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
