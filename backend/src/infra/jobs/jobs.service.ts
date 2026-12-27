import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue, Worker } from 'bullmq';
import { EventEmitter } from 'events';
import { RedisOptions } from 'ioredis';
import { redisOptionsFromUrl } from '../redis/redis.module';

export type JobHandler<T> = (data: T) => Promise<void>;

export interface JobOptions {
  /** Tries before the job is given up (BullMQ only). Default 5 */
  attempts?: number;
  /** First retry delay, doubled on every retry. Default 10s */
  backoffMs?: number;
  /** How long finished jobs stay in Redis. Use 0 for sensitive payloads. Default 1 day */
  keepCompletedSeconds?: number;
  /** How long failed jobs stay in Redis (to inspect/retry them). Default 14 days */
  keepFailedSeconds?: number;
}

interface Definition {
  handler: JobHandler<unknown>;
  attempts: number;
  backoffMs: number;
  keepCompletedSeconds: number;
  keepFailedSeconds: number;
}

interface Recurring {
  name: string;
  everyMs: number;
}

export const JOBS_QUEUE = 'lms-jobs';
const ENQUEUE_TIMEOUT_MS = 5_000;

const noop = () => undefined;

/** BullMQ's internal connections of a queue/worker, with their ioredis client. */
const connectionsOf = (owner: Queue | Worker | undefined) => {
  const internals = owner as unknown as
    | Record<'connection' | 'blockingConnection', unknown>
    | undefined;
  return [internals?.connection, internals?.blockingConnection]
    .filter((c): c is EventEmitter => c instanceof EventEmitter)
    .map((connection) => ({
      connection,
      client: (connection as unknown as { _client?: EventEmitter })._client,
    }));
};

class EnqueueTimeout extends Error {}

const withTimeout = <T>(promise: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new EnqueueTimeout('timeout')), ms);
    timer.unref();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });

/**
 * Background jobs with two drivers:
 *  - **bullmq** (REDIS_URL set): jobs are persisted in Redis, processed by a
 *    worker with retries + exponential backoff, and recurring jobs run on one
 *    instance only — the production setup.
 *  - **inline** (no Redis): jobs run immediately in the caller, errors are
 *    logged and never propagated — enough for development and tests.
 *
 * Feature modules register handlers in `onModuleInit` with `define()` /
 * `every()` and enqueue with `add()`.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private readonly definitions = new Map<string, Definition>();
  private readonly recurring: Recurring[] = [];
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly redisUrl: string;
  private queue?: Queue;
  /** The queue's connection, once it has been established */
  private producer?: { status: string };
  private worker?: Worker;
  private starting?: Promise<unknown>;
  private readonly lastLogged = new Map<string, number>();

  /** Jobs that failed for good (last attempt) in this process, by name (metrics). */
  readonly failedTotals = new Map<string, number>();

  constructor(private readonly config: ConfigService) {
    this.redisUrl = config.get<string>('REDIS_URL', '');
  }

  get driver(): 'bullmq' | 'inline' {
    return this.redisUrl ? 'bullmq' : 'inline';
  }

  /** Registers the handler of a job type. */
  define<T>(name: string, handler: JobHandler<T>, options: JobOptions = {}) {
    if (this.definitions.has(name)) {
      throw new Error(`Job "${name}" is already defined`);
    }
    this.definitions.set(name, {
      handler: handler as JobHandler<unknown>,
      attempts: options.attempts ?? 5,
      backoffMs: options.backoffMs ?? 10_000,
      keepCompletedSeconds: options.keepCompletedSeconds ?? 24 * 3600,
      keepFailedSeconds: options.keepFailedSeconds ?? 14 * 24 * 3600,
    });
  }

  /** Registers a recurring job (maintenance). Runs on one instance with BullMQ. */
  every(name: string, everyMs: number, handler: () => Promise<void>) {
    this.define(name, handler, { attempts: 1 });
    this.recurring.push({ name, everyMs });
  }

  /**
   * Enqueues a job. Never throws because of the job itself: with BullMQ it
   * is retried in the background; inline, a failure is logged.
   */
  async add<T>(
    name: string,
    data: T,
    options: { delayMs?: number; jobId?: string } = {},
  ) {
    const definition = this.definitions.get(name);
    if (!definition) throw new Error(`Unknown job "${name}"`);

    // Redis unreachable: better to do the work now than to hang or lose it.
    if (this.queue && this.producer?.status === 'ready') {
      const enqueued = this.queue.add(name, data, {
        attempts: definition.attempts,
        backoff: { type: 'exponential', delay: definition.backoffMs },
        delay: options.delayMs,
        jobId: options.jobId,
        removeOnComplete: definition.keepCompletedSeconds
          ? { age: definition.keepCompletedSeconds, count: 1000 }
          : true,
        removeOnFail: { age: definition.keepFailedSeconds },
      });
      try {
        await withTimeout(enqueued, ENQUEUE_TIMEOUT_MS);
        return;
      } catch (error) {
        if (error instanceof EnqueueTimeout) {
          // Still in flight: it either lands in Redis (the worker runs it) or
          // fails later (then it runs here) — never both, never lost.
          enqueued.catch(() => this.runInline(name, definition, data));
          this.warnOnce(
            'enqueue',
            `Redis is slow: "${name}" is still being queued`,
          );
          return;
        }
        this.warnOnce(
          'enqueue',
          `Could not enqueue "${name}" (${(error as Error).message}), running it inline`,
        );
      }
    } else if (this.queue) {
      this.warnOnce('enqueue', `Redis unavailable: running "${name}" inline`);
    }

    if (options.delayMs) {
      const timer = setTimeout(
        () => void this.runInline(name, definition, data),
        options.delayMs,
      );
      timer.unref();
      return;
    }
    await this.runInline(name, definition, data);
  }

  /** Jobs per state (for metrics); empty without Redis. */
  async counts(): Promise<Record<string, number>> {
    if (!this.queue || this.producer?.status !== 'ready') return {};
    try {
      return await withTimeout(
        this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed'),
        2_000,
      );
    } catch {
      return {};
    }
  }

  /**
   * Waits until every enqueued job is done, retries included (tests,
   * scripts). The next run of a recurring job doesn't count.
   */
  async drain(timeoutMs = 10_000) {
    if (!this.queue) return;
    const queue = this.queue;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const [waiting, active, delayed] = await Promise.all([
        queue.getWaiting(),
        queue.getActive(),
        queue.getDelayed(),
      ]);
      const pending = [...waiting, ...active, ...delayed].filter(
        (job) => !job.repeatJobKey,
      );
      if (!pending.length) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('Timed out waiting for background jobs');
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  onApplicationBootstrap() {
    const workerEnabled = this.config.get<boolean>('JOBS_WORKER_ENABLED', true);
    const schedulerEnabled = this.config.get<boolean>(
      'JOBS_SCHEDULER_ENABLED',
      true,
    );

    if (!this.redisUrl) {
      if (this.config.get<string>('NODE_ENV') === 'production') {
        this.logger.warn(
          'REDIS_URL is not set: background jobs run inline without retries',
        );
      }
      if (schedulerEnabled) {
        for (const job of this.recurring) {
          // Like BullMQ: a first run soon after start, then on schedule.
          const first = setTimeout(
            () =>
              void this.runInline(
                job.name,
                this.definitions.get(job.name)!,
                {},
              ),
            10_000,
          );
          first.unref();
          this.timers.push(first);
          const timer = setInterval(
            () =>
              void this.runInline(
                job.name,
                this.definitions.get(job.name)!,
                {},
              ),
            job.everyMs,
          );
          timer.unref();
          this.timers.push(timer);
        }
      }
      return;
    }

    // BullMQ owns (and closes) its connections. The producer fails fast
    // instead of queueing commands while Redis is down.
    this.queue = new Queue(JOBS_QUEUE, {
      connection: this.connection({ enableOfflineQueue: false }),
    });
    this.queue.on('error', (error) =>
      this.warnOnce('queue', `Queue error: ${error.message}`),
    );
    // Resolves once connected (possibly later, after an outage at start-up).
    this.queue.client
      .then((client) => (this.producer = client))
      .catch(() => undefined);

    // In the background: a Redis outage must not block the application start
    // (BullMQ waits for the connection and finishes once Redis is back).
    if (schedulerEnabled) {
      this.starting = this.syncSchedulers().catch((error: Error) =>
        this.logger.error(
          `Could not schedule recurring jobs: ${error.message}`,
        ),
      );
    }

    if (workerEnabled) {
      this.worker = new Worker(JOBS_QUEUE, (job) => this.process(job), {
        connection: this.connection({ maxRetriesPerRequest: null }),
        concurrency: 5,
      });
      this.worker.on('failed', (job, error) => {
        if (!job) return;
        const final = job.attemptsMade >= (job.opts.attempts ?? 1);
        const message = `Job "${job.name}" (${job.id}) failed, attempt ${job.attemptsMade}/${job.opts.attempts ?? 1}: ${error.message}`;
        if (final) {
          this.logger.error(message);
          this.countFailure(job.name);
        } else this.logger.warn(message);
      });
      this.worker.on('error', (error) =>
        this.warnOnce('worker', `Worker error: ${error.message}`),
      );
    }
    this.logger.log(
      `Background jobs on Redis (worker ${workerEnabled ? 'on' : 'off'}, scheduler ${schedulerEnabled ? 'on' : 'off'})`,
    );
  }

  async onModuleDestroy() {
    this.timers.forEach((timer) => clearInterval(timer));
    // Lets running jobs finish, but never blocks the shutdown for long.
    // Let a start-up still in progress settle first (bounded).
    await withTimeout(
      Promise.all([
        this.starting,
        this.queue?.waitUntilReady(),
        this.worker?.waitUntilReady(),
      ]),
      2_000,
    ).catch(noop);

    const connections = [this.worker, this.queue].flatMap(connectionsOf);
    // BullMQ may report a late error from a connection closed while it was
    // still connecting (Redis down at shutdown): swallow it, don't crash.
    connections.forEach(({ client }) => client?.on('error', noop));
    await withTimeout(
      Promise.all([this.worker?.close(), this.queue?.close()]),
      10_000,
    ).catch(() => undefined);
    connections.forEach(({ connection }) => connection.on('error', noop));
  }

  // ---------------------------------------------------------------------------

  private async process(job: Job) {
    const definition = this.definitions.get(job.name);
    if (!definition) throw new Error(`No handler for job "${job.name}"`);
    await definition.handler(job.data);
  }

  private async runInline(name: string, definition: Definition, data: unknown) {
    try {
      await definition.handler(data);
    } catch (error) {
      this.logger.error(`Job "${name}" failed: ${(error as Error).message}`);
      this.countFailure(name);
    }
  }

  private countFailure(name: string) {
    this.failedTotals.set(name, (this.failedTotals.get(name) ?? 0) + 1);
  }

  /** Creates/updates the recurring jobs and removes the ones no longer in the code. */
  private async syncSchedulers() {
    const queue = this.queue!;
    const wanted = new Set(this.recurring.map((r) => r.name));
    for (const scheduler of await queue.getJobSchedulers()) {
      if (scheduler.key && !wanted.has(scheduler.key)) {
        await queue.removeJobScheduler(scheduler.key);
      }
    }
    for (const job of this.recurring) {
      await queue.upsertJobScheduler(
        job.name,
        { every: job.everyMs },
        {
          name: job.name,
          data: {},
          opts: { removeOnComplete: 100, removeOnFail: 100 },
        },
      );
    }
  }

  /** Logs a recurring problem at most once a minute. */
  private warnOnce(key: string, message: string) {
    const last = this.lastLogged.get(key) ?? 0;
    if (Date.now() - last < 60_000) return;
    this.lastLogged.set(key, Date.now());
    this.logger.error(message);
  }

  private connection(options: RedisOptions): RedisOptions {
    return {
      ...redisOptionsFromUrl(this.redisUrl),
      connectTimeout: 5_000,
      ...options,
    };
  }
}
