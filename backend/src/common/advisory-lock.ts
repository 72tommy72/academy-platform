import { DataSource } from 'typeorm';

/**
 * Runs `fn` while holding a Postgres advisory lock on `key` (a session lock
 * on its own connection): calls with the same key never overlap, on any
 * instance.
 */
export async function withAdvisoryLock<T>(
  db: DataSource,
  key: string,
  fn: () => Promise<T>,
): Promise<T> {
  const runner = db.createQueryRunner();
  await runner.connect();
  try {
    await runner.query('SELECT pg_advisory_lock(hashtext($1))', [key]);
    return await fn();
  } finally {
    await runner
      .query('SELECT pg_advisory_unlock(hashtext($1))', [key])
      .catch(() => undefined);
    await runner.release();
  }
}

/** The lock refunds of an order take (also taken to redeem its gift). */
export const refundLockKey = (orderId: string) => `refund:${orderId}`;
