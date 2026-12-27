import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from 'src/modules/users/entities/user.entity';
import { LiveSession } from './live-session.entity';

/** Who opened the join link of a session, and when. */
@Entity('live_session_attendance')
export class LiveAttendance {
  @PrimaryColumn({ type: 'uuid' })
  sessionId: string;

  @ManyToOne(() => LiveSession, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sessionId' })
  session: LiveSession;

  @PrimaryColumn({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'timestamptz' })
  firstJoinedAt: Date;

  @Column({ type: 'timestamptz' })
  lastJoinedAt: Date;

  @Column({ type: 'smallint', default: 1 })
  joins: number;
}
