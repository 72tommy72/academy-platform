import {
  AfterLoad,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { numericTransformer } from 'src/common/numeric.transformer';
import { Category } from 'src/modules/categories/entities/category.entity';
import { Lesson } from 'src/modules/lessons/entities/lesson.entity';
import { Section } from 'src/modules/lessons/entities/section.entity';
import { ImageVariants, imageVariants } from 'src/modules/uploads/image-urls';
import { User } from 'src/modules/users/entities/user.entity';
import { CourseLevel, CourseStatus } from '../course.enums';

export const COURSE_SEARCH_VECTOR_SQL = `setweight(to_tsvector('simple', lms_normalize("title")), 'A') || setweight(to_tsvector('simple', lms_normalize("subtitle")), 'B') || setweight(to_tsvector('simple', lms_normalize("description")), 'C')`;

@Entity('courses')
export class Course {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 200 })
  title: string;

  /** URL-friendly identifier, e.g. "nestjs-in-depth-3f9a1c" */
  @Index({ unique: true })
  @Column({ length: 220 })
  slug: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  subtitle: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', nullable: true })
  thumbnail: string | null;

  /** Optimised, resized versions of `thumbnail` (not stored) */
  thumbnailVariants?: ImageVariants | null;

  @AfterLoad()
  protected computeImageVariants() {
    if (this.thumbnail !== undefined) {
      this.thumbnailVariants = imageVariants(this.thumbnail);
    }
  }

  @Column({ type: 'enum', enum: CourseLevel, default: CourseLevel.ALL_LEVELS })
  level: CourseLevel;

  /** ISO 639-1 code, e.g. "ar", "en" */
  @Column({ length: 5, default: 'ar' })
  language: string;

  /** 0 = free */
  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    transformer: numericTransformer,
  })
  price: number;

  /** The usual price, shown struck through when higher than `price` (a sale) */
  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  compareAtPrice: number | null;

  @Column({ length: 3, default: 'EGP' })
  currency: string;

  /** The instructor includes the course in the subscription (subscribers enroll for free) */
  @Column({ default: false })
  includedInSubscription: boolean;

  /** What students need before starting */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  requirements: string[];

  /** What students will be able to do afterwards */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  outcomes: string[];

  // ----- Lifecycle -----

  @Index()
  @Column({ type: 'enum', enum: CourseStatus, default: CourseStatus.DRAFT })
  status: CourseStatus;

  /** Reason given by the admin when the course was rejected */
  @Column({ type: 'text', nullable: true })
  reviewNote: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  submittedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  /**
   * Set when an admin took the course down (moderation). Only an admin can
   * bring it back; the owner can't restore or resubmit it meanwhile.
   */
  @Column({ type: 'timestamptz', nullable: true })
  takenDownAt: Date | null;

  @Column({ type: 'text', nullable: true })
  takedownReason: string | null;

  // ----- Denormalised stats (kept up to date by CourseStatsService) -----

  @Column({
    type: 'numeric',
    precision: 3,
    scale: 2,
    default: 0,
    transformer: numericTransformer,
  })
  ratingAverage: number;

  @Column({ type: 'int', default: 0 })
  ratingCount: number;

  @Column({ type: 'int', default: 0 })
  studentsCount: number;

  @Column({ type: 'int', default: 0 })
  lessonsCount: number;

  @Column({ type: 'int', default: 0 })
  totalDurationSeconds: number;

  /** A free-preview video lesson shown as the course's promo video */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  promoLessonId: string | null;

  @ManyToOne(() => Lesson, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'promoLessonId' })
  promoLesson?: Lesson | null;

  /**
   * Full-text search document (title > subtitle > description), maintained by
   * Postgres itself. Arabic is normalised (hamza forms, taa marbuta, harakat)
   * by the lms_normalize() SQL function. GIN index created in the migration.
   */
  @Index('IDX_courses_search_vector', { synchronize: false })
  @Column({
    type: 'tsvector',
    select: false,
    insert: false,
    update: false,
    nullable: true,
    generatedType: 'STORED',
    asExpression: COURSE_SEARCH_VECTOR_SQL,
  })
  searchVector?: string;

  // ----- Relations -----

  @Column({ type: 'uuid', nullable: true })
  categoryId: string | null;

  @ManyToOne(() => Category, (category) => category.courses, {
    onDelete: 'SET NULL',
    nullable: true,
  })
  @JoinColumn({ name: 'categoryId' })
  category: Category | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  teacherId: string | null;

  @ManyToOne(() => User, (user) => user.courses, {
    onDelete: 'SET NULL',
    nullable: true,
  })
  @JoinColumn({ name: 'teacherId' })
  teacher: User | null;

  @OneToMany(() => Section, (section) => section.course)
  sections: Section[];

  @OneToMany(() => Lesson, (lesson) => lesson.course)
  lessons: Lesson[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  /** Soft delete: hidden everywhere, recoverable by an admin, purged later */
  @Index()
  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
