import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** A request made with an Idempotency-Key header, and its response once done. */
@Entity('idempotency_keys')
@Index(['userId', 'key'], { unique: true })
export class IdempotencyKey {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ length: 255 })
  key: string;

  /** SHA-256 of method, path and body: the same key can't be reused for another request */
  @Column({ length: 64 })
  requestHash: string;

  /** "METHOD /path" (for inspection) */
  @Column({ length: 300 })
  endpoint: string;

  /** processing | completed */
  @Column({ length: 16, default: 'processing' })
  /** ran: succeeded, but the response couldn't be stored (retries get 409) */
  status: 'processing' | 'completed' | 'ran';

  @Column({ type: 'jsonb', nullable: true })
  responseBody: unknown;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Index()
  @Column({ type: 'timestamptz' })
  expiresAt: Date;
}
