import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import IORedis, { RedisOptions } from 'ioredis';

/** Shared Redis client, or `null` when REDIS_URL is not set. */
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

/**
 * Connection options for REDIS_URL (`redis://[user:pass@]host:port/db`, or
 * `rediss://` for TLS). Used where a library must own its connections (BullMQ).
 */
export const redisOptionsFromUrl = (url: string): RedisOptions => {
  const parsed = new URL(url);
  const db = Number(parsed.pathname.replace('/', '') || 0);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    username: decodeURIComponent(parsed.username) || undefined,
    password: decodeURIComponent(parsed.password) || undefined,
    db: Number.isInteger(db) ? db : 0,
    ...(parsed.protocol === 'rediss:' && { tls: {} }),
  };
};

/** Builds a client for REDIS_URL (`redis://` or `rediss://` for TLS). */
export const createRedisClient = (url: string, options: RedisOptions = {}) =>
  new IORedis(url, {
    // Fail a command after one reconnect attempt instead of hanging the request.
    maxRetriesPerRequest: 1,
    connectTimeout: 5_000,
    lazyConnect: false,
    ...options,
  });

/**
 * Rate-limit counters shared by every API instance (Redis). When Redis is not
 * configured — or is briefly unavailable — counting falls back to memory, so
 * a Redis outage degrades rate limiting instead of failing every request.
 */
@Injectable()
export class RateLimitStorage
  implements ThrottlerStorage, OnApplicationShutdown
{
  private readonly logger = new Logger(RateLimitStorage.name);
  private readonly memory = new ThrottlerStorageService();
  private readonly redis: ThrottlerStorageRedisService | null;
  private lastWarning = 0;

  constructor(@Inject(REDIS_CLIENT) client: IORedis | null) {
    this.redis = client ? new ThrottlerStorageRedisService(client) : null;
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ) {
    if (this.redis) {
      try {
        return await this.redis.increment(
          key,
          ttl,
          limit,
          blockDuration,
          throttlerName,
        );
      } catch (error) {
        // Log at most once a minute during an outage.
        if (Date.now() - this.lastWarning > 60_000) {
          this.lastWarning = Date.now();
          this.logger.warn(
            `Redis rate limiting unavailable, using memory: ${(error as Error).message}`,
          );
        }
      }
    }
    return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
  }

  onApplicationShutdown() {
    this.memory.onApplicationShutdown();
  }
}

/** Closes the shared client after every module has stopped using it. */
@Injectable()
class RedisLifecycle implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: IORedis | null) {}

  async onApplicationShutdown() {
    if (!this.client || this.client.status === 'end') return;
    await this.client.quit().catch(() => this.client?.disconnect());
  }
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = config.get<string>('REDIS_URL');
        if (!url) return null;
        // Fail fast while disconnected, and when a connected Redis stalls:
        // callers (rate limiting, health) fall back instead of waiting.
        const client = createRedisClient(url, {
          enableOfflineQueue: false,
          commandTimeout: 500,
        });
        const logger = new Logger('Redis');
        let lastError = 0;
        client.on('error', (error: Error) => {
          if (Date.now() - lastError > 60_000) {
            lastError = Date.now();
            logger.error(`Redis error: ${error.message}`);
          }
        });
        return client;
      },
    },
    RateLimitStorage,
    RedisLifecycle,
  ],
  exports: [REDIS_CLIENT, RateLimitStorage],
})
export class RedisModule {}
