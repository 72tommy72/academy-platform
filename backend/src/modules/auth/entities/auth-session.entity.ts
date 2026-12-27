import { Exclude } from 'class-transformer';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from 'src/modules/users/entities/user.entity';

/**
 * One signed-in device (or browser). Each has its own rotating refresh
 * token, so signing in on a phone doesn't sign the web app out, and a
 * device can be signed out on its own.
 */
@Entity('auth_sessions')
export class AuthSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  /** SHA-256 of the current refresh token (rotated on every refresh) */
  @Exclude()
  @Index({ unique: true })
  @Column({ length: 64 })
  refreshTokenHash: string;

  /**
   * The refresh token it replaced and when: a second tab (or a retry after a
   * lost response) presenting it right after gets a 401 without being taken
   * for a stolen token
   */
  @Exclude()
  @Column({ type: 'varchar', length: 64, nullable: true })
  previousRefreshTokenHash: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  rotatedAt: Date | null;

  /** Sent by the app in `X-Device-Name` (e.g. "Pixel 8"), else null */
  @Column({ type: 'varchar', length: 100, nullable: true })
  deviceName: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  userAgent: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastUsedAt: Date;

  /** When the current refresh token expires */
  @Index()
  @Column({ type: 'timestamptz' })
  expiresAt: Date;
}
