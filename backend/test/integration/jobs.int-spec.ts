/**
 * The BullMQ job driver and the Redis rate-limit storage against a real Redis.
 * Runs only when TEST_REDIS_URL is set (CI provides one), e.g.
 *   TEST_REDIS_URL=redis://localhost:6379/14 npm run test:integration
 * The database index is flushed before the suite.
 */
import { INestApplication, Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { JOBS_QUEUE, JobsService } from '../../src/infra/jobs/jobs.service';
import { JobsModule } from '../../src/infra/jobs/jobs.module';
import {
  createRedisClient,
  RateLimitStorage,
  RedisModule,
} from '../../src/infra/redis/redis.module';

const url = process.env.TEST_REDIS_URL;

const waitFor = async (check: () => boolean, timeoutMs = 5000) => {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
};

/** Registers a recurring job the way feature modules do. */
@Injectable()
class Ticker implements OnModuleInit {
  ticks = 0;
  constructor(private readonly jobs: JobsService) {}
  onModuleInit() {
    this.jobs.every('test.tick', 150, () => {
      this.ticks++;
      return Promise.resolve();
    });
  }
}

async function startApp(env: Record<string, unknown>) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [() => env],
      }),
      RedisModule,
      JobsModule,
    ],
    providers: [Ticker],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  return app;
}

(url ? describe : describe.skip)('Background jobs on Redis (e2e)', () => {
  let app: INestApplication;
  let jobs: JobsService;
  let redis: IORedis;
  let inspect: Queue;

  beforeAll(async () => {
    redis = createRedisClient(url!);
    await redis.flushdb();
    inspect = new Queue(JOBS_QUEUE, { connection: redis });
    // A scheduler left behind by an older version of the code
    await inspect.upsertJobScheduler('removed.task', { every: 60_000 });

    app = await startApp({
      REDIS_URL: url,
      JOBS_WORKER_ENABLED: true,
      JOBS_SCHEDULER_ENABLED: true,
    });
    jobs = app.get(JobsService);
  });

  afterAll(async () => {
    await app?.close();
    await inspect?.close();
    redis?.disconnect();
  });

  it('uses the BullMQ driver', () => {
    expect(jobs.driver).toBe('bullmq');
  });

  it('retries a failing job with backoff until it succeeds', async () => {
    let calls = 0;
    jobs.define(
      'test.flaky',
      () => {
        calls++;
        return calls < 3
          ? Promise.reject(new Error('temporary'))
          : Promise.resolve();
      },
      { attempts: 5, backoffMs: 20 },
    );
    await waitForReady();
    await jobs.add('test.flaky', { n: 1 });
    await jobs.drain();
    expect(calls).toBe(3);
  });

  it('gives up after the last attempt and keeps the failed job', async () => {
    let calls = 0;
    jobs.define(
      'test.broken',
      () => {
        calls++;
        return Promise.reject(new Error('permanent'));
      },
      { attempts: 2, backoffMs: 20 },
    );
    await jobs.add('test.broken', {});
    await jobs.drain();
    expect(calls).toBe(2);
    const failed = await inspect.getFailed();
    expect(failed.map((j) => [j.name, j.attemptsMade])).toContainEqual([
      'test.broken',
      2,
    ]);
    // Counted once, as a permanent failure (lms_jobs_failed_total), not per attempt
    for (let i = 0; i < 40 && !jobs.failedTotals.get('test.broken'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(jobs.failedTotals.get('test.broken')).toBe(1);
  });

  it('runs recurring jobs and removes schedulers no longer in the code', async () => {
    const ticker = app.get(Ticker);
    await waitFor(() => ticker.ticks >= 2);
    const keys = (await inspect.getJobSchedulers()).map((s) => s.key);
    expect(keys).toEqual(['test.tick']);
  });

  it('shares rate-limit counters between instances through Redis', async () => {
    const second = await startApp({
      REDIS_URL: url,
      JOBS_WORKER_ENABLED: false,
      JOBS_SCHEDULER_ENABLED: false,
    });
    try {
      const a = app.get(RateLimitStorage);
      const b = second.get(RateLimitStorage);
      await waitForClient(app);
      await waitForClient(second);
      const key = `ip-${Date.now()}`;
      await a.increment(key, 60_000, 2, 60_000, 'default');
      await b.increment(key, 60_000, 2, 60_000, 'default');
      const third = await a.increment(key, 60_000, 2, 60_000, 'default');
      expect(third.totalHits).toBe(3);
      expect(third.isBlocked).toBe(true);
    } finally {
      await second.close();
    }
  });

  it('neither blocks nor runs a job twice when Redis stalls', async () => {
    let runs = 0;
    jobs.define('test.stall', () => {
      runs++;
      return Promise.resolve();
    });
    await waitForReady();
    await waitForClient(app);
    await redis.call('CLIENT', 'PAUSE', '6500', 'WRITE');

    const started = Date.now();
    await jobs.add('test.stall', {});
    expect(Date.now() - started).toBeLessThan(5500); // gave up waiting...
    expect(runs).toBe(0); // ...without running it inline

    const limitStarted = Date.now();
    await app
      .get(RateLimitStorage)
      .increment(`ip-stall-${Date.now()}`, 60_000, 5, 60_000, 'default');
    expect(Date.now() - limitStarted).toBeLessThan(1500); // memory fallback

    await waitFor(() => runs === 1, 10_000); // queued once Redis is back
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(runs).toBe(1);
  }, 20_000);

  it('keeps working when Redis is unreachable', async () => {
    const offline = await startApp({
      REDIS_URL: 'redis://127.0.0.1:6399',
      JOBS_WORKER_ENABLED: true,
      JOBS_SCHEDULER_ENABLED: true,
    });
    try {
      const offlineJobs = offline.get(JobsService);
      let ran = 0;
      offlineJobs.define('test.offline', () => {
        ran++;
        return Promise.resolve();
      });
      const started = Date.now();
      await offlineJobs.add('test.offline', {});
      expect(ran).toBe(1); // ran inline, immediately
      expect(Date.now() - started).toBeLessThan(1000);

      const limit = await offline
        .get(RateLimitStorage)
        .increment('ip-offline', 60_000, 5, 60_000, 'default');
      expect(limit.totalHits).toBe(1); // counted in memory
    } finally {
      await offline.close();
    }
  });

  /** The producer connects asynchronously after start. */
  async function waitForReady() {
    await waitFor(
      () =>
        (jobs as unknown as { producer?: { status: string } }).producer
          ?.status === 'ready',
    );
  }

  async function waitForClient(target: INestApplication) {
    const storage: unknown = target.get(RateLimitStorage);
    const { redis } = storage as { redis: { redis: IORedis } | null };
    await waitFor(() => redis?.redis.status === 'ready');
  }
});
