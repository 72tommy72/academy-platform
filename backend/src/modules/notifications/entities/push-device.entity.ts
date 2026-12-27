import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AuthSession } from 'src/modules/auth/entities/auth-session.entity';
import { User } from 'src/modules/users/entities/user.entity';

export enum PushPlatform {
  IOS = 'ios',
  ANDROID = 'android',
  WEB = 'web',
}

/**
 * A device that receives push notifications (a Firebase Cloud Messaging
 * registration token). A token belongs to whoever signed in on the device
 * last; tokens are dropped when the device signs out (its session ends),
 * when every session of the user ends, or when FCM says they are no longer
 * valid.
 */
@Entity('push_devices')
export class PushDevice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  /** The signed-in session that registered it: signing that device out removes it */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  sessionId: string | null;

  @ManyToOne(() => AuthSession, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'sessionId' })
  session: AuthSession | null;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 512 })
  token: string;

  @Column({ type: 'enum', enum: PushPlatform })
  platform: PushPlatform;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  /** Registered again (the app does it at every start) */
  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastSeenAt: Date;
}
