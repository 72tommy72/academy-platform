import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Course } from 'src/modules/courses/entities/course.entity';
import { Upload } from 'src/modules/uploads/entities/upload.entity';
import { HlsStatus, LessonType, VideoDelivery } from '../lesson.enums';
import { Section } from './section.entity';

@Entity('lessons')
@Index(['sectionId', 'order'])
export class Lesson {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 200 })
  title: string;

  @Column({ type: 'enum', enum: LessonType, default: LessonType.VIDEO })
  type: LessonType;

  /** Article body (Markdown) or notes under a video */
  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({ type: 'varchar', nullable: true })
  videoUrl: string | null;

  @Column({ type: 'varchar', nullable: true })
  publicId: string | null;

  @Column({ length: 20, default: VideoDelivery.PUBLIC })
  videoDelivery: VideoDelivery;

  /**
   * The HLS rendition of the video: processing (play `videoUrl`), ready or
   * failed; null for lessons without a video (and videos from before)
   */
  @Index({ where: `"hlsStatus" = 'processing'` })
  @Column({ type: 'enum', enum: HlsStatus, nullable: true })
  hlsStatus: HlsStatus | null;

  /** Last time the periodic check asked Cloudinary about a processing video */
  @Column({ type: 'timestamptz', nullable: true, select: false })
  hlsCheckedAt: Date | null;

  /** Quiz lessons: minimum score (0-100) to pass */
  @Column({ type: 'smallint', nullable: true })
  passingScore: number | null;

  /** Video length, or estimated reading time for articles */
  @Column({ type: 'int', nullable: true })
  durationSeconds: number | null;

  @Column({ default: false })
  isFreePreview: boolean;

  /** Position inside its section */
  @Column({ type: 'int', default: 0 })
  order: number;

  @Index()
  @Column({ type: 'uuid' })
  sectionId: string;

  @ManyToOne(() => Section, (section) => section.lessons, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'sectionId' })
  section: Section;

  /** Denormalised from the section for simple access checks and queries */
  @Index()
  @Column({ type: 'uuid' })
  courseId: string;

  @ManyToOne(() => Course, (course) => course.lessons, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'courseId' })
  course: Course;

  /** Downloadable resources (PDFs, images) attached to the lesson */
  @OneToMany(() => Upload, (upload) => upload.lesson)
  uploads: Upload[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
