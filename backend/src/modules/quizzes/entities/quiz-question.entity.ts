import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Exclude } from 'class-transformer';
import { Lesson } from 'src/modules/lessons/entities/lesson.entity';

export interface QuizOption {
  id: string; // "a", "b", "c", ...
  text: string;
}

@Entity('quiz_questions')
@Index(['lessonId', 'order'])
export class QuizQuestion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => Lesson, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lessonId' })
  lesson: Lesson;

  @Column({ type: 'text' })
  prompt: string;

  @Column({ type: 'jsonb' })
  options: QuizOption[];

  /** Never sent to students (select: false + @Exclude) */
  @Exclude()
  @Column({ type: 'text', array: true, select: false })
  correctOptionIds: string[];

  /** More than one correct option (checkboxes instead of radio buttons) */
  @Column({ default: false })
  multiple: boolean;

  /** Shown after an attempt */
  @Column({ type: 'text', nullable: true })
  explanation: string | null;

  @Column({ type: 'int', default: 0 })
  order: number;
}
