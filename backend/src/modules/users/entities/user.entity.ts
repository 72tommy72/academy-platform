import { Locale } from 'src/common/i18n/locale';
import {
  AfterLoad,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Exclude } from 'class-transformer';
import { Role } from 'src/common/enums/role.enum';
import { Course } from 'src/modules/courses/entities/course.entity';
import { Notification } from 'src/modules/notifications/entities/notification.entity';
import { Upload } from 'src/modules/uploads/entities/upload.entity';
import { AvatarVariants, avatarVariants } from 'src/modules/uploads/image-urls';

/**
 * Sensitive columns are `select: false` (never loaded unless explicitly asked for,
 * including when the user is loaded as a relation) AND `@Exclude()` (stripped by the
 * global ClassSerializerInterceptor if they ever do get loaded).
 * All tokens/codes are stored as SHA-256 hashes, never in plain text.
 */
@Entity('users')
// A deleted account frees its email for a new sign-up.
@Index('UQ_users_email_active', ['email'], {
  unique: true,
  where: '"deletedAt" IS NULL',
})
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 255 })
  email: string;

  @Column({ length: 50 })
  userName: string;

  @Exclude()
  @Column({ type: 'varchar', nullable: true, select: false })
  password: string | null; // null for OAuth-only accounts

  @Column({ type: 'enum', enum: Role, default: Role.STUDENT })
  role: Role;

  @Column({ default: false })
  isConfirmed: boolean;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone: string | null;

  @Column({ type: 'text', nullable: true })
  bio: string | null;

  /** Profile picture (public URL) */
  @Column({ type: 'varchar', nullable: true })
  avatar: string | null;

  /** Where the picture is stored (to replace or delete it) */
  @Exclude()
  @Column({ type: 'varchar', nullable: true, select: false })
  avatarPublicId: string | null;

  /** Square, optimised versions of `avatar` (not stored) */
  avatarVariants?: AvatarVariants | null;

  @AfterLoad()
  protected computeAvatarVariants() {
    if (this.avatar !== undefined) {
      this.avatarVariants = avatarVariants(this.avatar);
    }
  }

  /** Language of emails and notifications ("en" or "ar") */
  @Column({ length: 5, default: 'en' })
  locale: Locale;

  /** Push and optional email switches (GET /notifications/settings); {} = all on */
  @Exclude()
  @Column({ type: 'jsonb', default: () => "'{}'", select: false })
  notificationSettings: {
    push?: Record<string, boolean>;
    email?: Record<string, boolean>;
  };

  @Exclude()
  @Index()
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  activationTokenHash: string | null;

  @Exclude()
  @Column({ type: 'timestamptz', nullable: true, select: false })
  activationTokenExpires: Date | null;

  @Exclude()
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  resetCodeHash: string | null;

  @Exclude()
  @Column({ type: 'timestamptz', nullable: true, select: false })
  resetCodeExpires: Date | null;

  @Exclude()
  @Column({ type: 'smallint', default: 0, select: false })
  resetAttempts: number;

  // ---- Email change (a code sent to the new address confirms it) ----

  /** The new address waiting for its code */
  @Exclude()
  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  pendingEmail: string | null;

  @Exclude()
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  emailChangeCodeHash: string | null;

  @Exclude()
  @Column({ type: 'timestamptz', nullable: true, select: false })
  emailChangeExpires: Date | null;

  @Exclude()
  @Column({ type: 'smallint', default: 0, select: false })
  emailChangeAttempts: number;

  /** Bumped on logout / password change: invalidates every access token issued before. */
  @Exclude()
  @Column({ type: 'int', default: 0, select: false })
  tokenVersion: number;

  @Column({ type: 'timestamptz', nullable: true })
  lastLogin: Date | null;

  // ---- Two-factor authentication (TOTP) ----

  /** When 2FA was turned on (null = off) */
  @Column({ type: 'timestamptz', nullable: true })
  twoFactorEnabledAt: Date | null;

  /** TOTP seed, encrypted (SecretBox). Set during setup, before it is enabled. */
  @Exclude()
  @Column({ type: 'text', nullable: true, select: false })
  twoFactorSecret: string | null;

  /** SHA-256 of the unused recovery codes */
  @Exclude()
  @Column('varchar', {
    length: 64,
    array: true,
    default: () => "'{}'",
    select: false,
  })
  twoFactorRecoveryCodes: string[];

  /** Last TOTP time step accepted: a code works only once */
  @Exclude()
  @Column({ type: 'int', nullable: true, select: false })
  twoFactorLastStep: number | null;

  @Exclude()
  @Column({ type: 'smallint', default: 0, select: false })
  twoFactorFailedAttempts: number;

  @Exclude()
  @Column({ type: 'timestamptz', nullable: true, select: false })
  twoFactorLockedUntil: Date | null;

  /** Set by an admin: the user can't log in or use existing sessions */
  @Column({ type: 'timestamptz', nullable: true })
  suspendedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  suspensionReason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  /** Soft delete: the account is gone for the app, its history stays */
  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @OneToMany(() => Course, (course) => course.teacher)
  courses: Course[];

  @OneToMany(() => Notification, (notification) => notification.user)
  notifications: Notification[];

  @OneToMany(() => Upload, (upload) => upload.uploadedBy)
  uploads: Upload[];
}
