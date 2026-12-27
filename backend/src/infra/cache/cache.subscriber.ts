import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  DataSource,
  EntitySubscriberInterface,
  InsertEvent,
  QueryRunner,
  RecoverEvent,
  RemoveEvent,
  SoftRemoveEvent,
  TransactionCommitEvent,
  TransactionRollbackEvent,
  UpdateEvent,
} from 'typeorm';
import { CacheNamespace, CacheService } from './cache.service';

/** Namespaces to invalidate once the current transaction commits. */
const PENDING = 'cacheNamespacesToInvalidate';

/** Tables whose changes make the public catalog stale. */
const CATALOG_TABLES = new Set([
  'courses',
  'sections',
  'lessons',
  'reviews',
  'categories',
  'quiz_questions',
]);

/**
 * Invalidates cached catalog data whenever a course, its curriculum, its
 * reviews or a category is written through TypeORM — so no service has to
 * remember to do it. (Denormalised stats updated with raw SQL are invalidated
 * by CourseStatsService; user changes by UsersService.)
 *
 * Inside a transaction the invalidation waits for the commit: done earlier, a
 * concurrent read could cache the old rows under the new version.
 */
@Injectable()
export class CacheInvalidationSubscriber implements EntitySubscriberInterface {
  constructor(
    @InjectDataSource() db: DataSource,
    private readonly cache: CacheService,
  ) {
    db.subscribers.push(this);
  }

  afterInsert(event: InsertEvent<unknown>) {
    return this.changed(event.metadata.tableName, event.queryRunner);
  }

  afterUpdate(event: UpdateEvent<unknown>) {
    return this.changed(event.metadata.tableName, event.queryRunner);
  }

  afterRemove(event: RemoveEvent<unknown>) {
    return this.changed(event.metadata.tableName, event.queryRunner);
  }

  afterSoftRemove(event: SoftRemoveEvent<unknown>) {
    return this.changed(event.metadata.tableName, event.queryRunner);
  }

  afterRecover(event: RecoverEvent<unknown>) {
    return this.changed(event.metadata.tableName, event.queryRunner);
  }

  async afterTransactionCommit({ queryRunner }: TransactionCommitEvent) {
    // Still active: only a savepoint was released, the real commit comes later.
    if (queryRunner.isTransactionActive) return;
    const pending = this.takePending(queryRunner);
    for (const namespace of pending) await this.cache.invalidate(namespace);
  }

  afterTransactionRollback({ queryRunner }: TransactionRollbackEvent) {
    if (!queryRunner.isTransactionActive) this.takePending(queryRunner);
  }

  private async changed(table: string, queryRunner?: QueryRunner) {
    if (!CATALOG_TABLES.has(table)) return;
    // Categories carry their course counts.
    const namespaces: CacheNamespace[] =
      table === 'categories' || table === 'courses'
        ? ['catalog', 'categories']
        : ['catalog'];
    if (queryRunner?.isTransactionActive) {
      const data = queryRunner.data as Record<string, Set<CacheNamespace>>;
      data[PENDING] ??= new Set();
      namespaces.forEach((n) => data[PENDING].add(n));
      return;
    }
    for (const namespace of namespaces) await this.cache.invalidate(namespace);
  }

  private takePending(queryRunner: QueryRunner) {
    const data = queryRunner.data as Record<string, Set<CacheNamespace>>;
    const pending = data?.[PENDING] ?? new Set<CacheNamespace>();
    if (data) delete data[PENDING];
    return pending;
  }
}
