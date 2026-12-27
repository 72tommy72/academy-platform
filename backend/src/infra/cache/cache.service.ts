import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { instanceToPlain } from 'class-transformer';
import IORedis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module';

/** Groups of cached data invalidated together. */
export type CacheNamespace = 'catalog' | 'categories' | 'flags' | 'analytics';

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

const MEMORY_MAX_ENTRIES = 1000;

/**
 * Read-through cache for hot public reads (catalog, course pages,
 * categories). Stored in Redis — shared by every instance — or in process
 * memory without Redis.
 *
 * Invalidation is by namespace version: `invalidate('catalog')` bumps the
 * version, so every key of the old version is simply never read again (and
 * expires on its own). Entries also expire after a short TTL, which bounds
 * staleness for changes nobody announced.
 *
 * The cache never breaks a request: any Redis error falls back to the source.
 */
@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  private readonly memory = new Map<string, MemoryEntry>();
  private readonly memoryVersions = new Map<CacheNamespace, number>();
  private readonly enabled: boolean;
  readonly defaultTtl: number;
  /** Hits/misses since start (exposed as metrics) */
  readonly stats = { hits: 0, misses: 0, errors: 0 };

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: IORedis | null,
    config: ConfigService,
  ) {
    this.enabled = config.get<boolean>('CACHE_ENABLED', true);
    this.defaultTtl = config.get<number>('CACHE_TTL_SECONDS', 60);
  }

  /**
   * Returns the cached value, or computes, stores and returns it.
   * `refresh`: compute now and store the result for the next reads.
   */
  async wrap<T>(
    namespace: CacheNamespace,
    key: string,
    compute: () => Promise<T>,
    ttlSeconds = this.defaultTtl,
    { refresh = false }: { refresh?: boolean } = {},
  ): Promise<T> {
    if (!this.enabled) return compute();

    let fullKey: string | null = null;
    try {
      fullKey = `cache:${namespace}:${await this.version(namespace)}:${key}`;
      const hit = refresh ? null : await this.get(fullKey);
      if (hit !== null) {
        this.stats.hits++;
        return JSON.parse(hit) as T;
      }
    } catch (error) {
      this.onError(error);
    }

    this.stats.misses++;
    const value = await compute();
    if (fullKey) {
      // Serialised like the HTTP response (@Exclude'd fields never cached).
      await this.set(
        fullKey,
        JSON.stringify(instanceToPlain(value)),
        ttlSeconds,
      ).catch((error) => this.onError(error));
    }
    return value;
  }

  /** Makes every entry of the namespace stale at once. */
  async invalidate(namespace: CacheNamespace) {
    this.memoryVersions.set(
      namespace,
      (this.memoryVersions.get(namespace) ?? 0) + 1,
    );
    if (!this.redis) return;
    try {
      await this.redis.incr(`cache:version:${namespace}`);
    } catch (error) {
      this.onError(error);
    }
  }

  // ---------------------------------------------------------------------------

  private async version(namespace: CacheNamespace) {
    if (this.redis) {
      return (await this.redis.get(`cache:version:${namespace}`)) ?? '0';
    }
    return String(this.memoryVersions.get(namespace) ?? 0);
  }

  private async get(key: string) {
    if (this.redis) return this.redis.get(key);
    const entry = this.memory.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
      this.memory.delete(key);
      return null;
    }
    return entry.value;
  }

  private async set(key: string, value: string, ttlSeconds: number) {
    if (this.redis) {
      await this.redis.set(key, value, 'EX', ttlSeconds);
      return;
    }
    if (this.memory.size >= MEMORY_MAX_ENTRIES) {
      // Maps keep insertion order: drop the oldest entry.
      this.memory.delete(this.memory.keys().next().value!);
    }
    this.memory.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  private onError(error: unknown) {
    this.stats.errors++;
    this.logger.warn(`Cache unavailable: ${(error as Error).message}`);
  }
}

/** Stable key for a query object (same filters in any order = same key). */
export const cacheKey = (prefix: string, query: object) =>
  `${prefix}:${JSON.stringify(
    Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .sort(([a], [b]) => a.localeCompare(b)),
  )}`;
