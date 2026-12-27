import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Lesson } from 'src/modules/lessons/entities/lesson.entity';
import { User } from 'src/modules/users/entities/user.entity';

export enum UploadPurpose {
  GENERAL = 'general',
  LESSON_VIDEO = 'lesson_video',
  LESSON_RESOURCE = 'lesson_resource',
  /** A user's profile picture */
  AVATAR = 'avatar',
  /** A student's assignment file: private, signed links only */
  ASSIGNMENT_SUBMISSION = 'assignment_submission',
}

/** Audit record of every file pushed to Cloudinary. */
@Entity('uploads')
export class Upload {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  originalName: string;

  @Column()
  publicId: string;

  @Column()
  url: string;

  @Column({ length: 20 })
  resourceType: string; // image | video | raw

  @Column({ length: 100 })
  mimeType: string;

  /** Cloudinary delivery type: "upload" (public) or "authenticated" (signed URLs only) */
  @Column({ length: 20, default: 'upload' })
  deliveryType: string;

  /** What the file is used for */
  @Column({ length: 30, default: UploadPurpose.GENERAL })
  purpose: UploadPurpose;

  @Column({ type: 'bigint', nullable: true })
  size: number | null;

  @Column({ type: 'uuid', nullable: true })
  lessonId: string | null;

  @ManyToOne(() => Lesson, (lesson) => lesson.uploads, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'lessonId' })
  lesson: Lesson | null;

  @Column({ type: 'uuid', nullable: true })
  uploadedById: string | null;

  @ManyToOne(() => User, (user) => user.uploads, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'uploadedById' })
  uploadedBy: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
