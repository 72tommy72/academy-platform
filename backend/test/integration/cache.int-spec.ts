/**
 * CacheService against a real Redis (shared by instances) and without it.
 * The Redis part runs when TEST_REDIS_URL is set.
 */
import { ConfigService } from '@nestjs/config';
import IORedis from 'ioredis';
import { CacheService } from '../../src/infra/cache/cache.service';
import { createRedisClient } from '../../src/infra/redis/redis.module';

const url = process.env.TEST_REDIS_URL;
const config = {
  get: (_k: string, fallback?: unknown) => fallback,
} as ConfigService;

describe('CacheService (integration)', () => {
  describe('in memory (no Redis)', () => {
    it('caches until the namespace is invalidated', async () => {
      const cache = new CacheService(null, config);
      let calls = 0;
      const load = () => Promise.resolve({ n: ++calls, at: new Date(0) });

      expect(await cache.wrap('catalog', 'k', load)).toEqual({
        n: 1,
        at: new Date(0),
      });
      // Cached values come back as JSON (like the HTTP response)
      expect(await cache.wrap('catalog', 'k', load)).toEqual({
        n: 1,
        at: '1970-01-01T00:00:00.000Z',
      });
      await cache.invalidate('catalog');
      expect(await cache.wrap('catalog', 'k', load)).toMatchObject({ n: 2 });
      // Other namespaces are untouched
      expect(await cache.wrap('categories', 'k', load)).toMatchObject({ n: 3 });
      expect(await cache.wrap('categories', 'k', load)).toMatchObject({ n: 3 });
      expect(cache.stats).toMatchObject({ hits: 2, misses: 3 });
    });

    it('expires entries after their TTL', async () => {
      const cache = new CacheService(null, config);
      let calls = 0;
      const load = () => Promise.resolve(++calls);
      await cache.wrap('catalog', 'ttl', load, 1);
      await new Promise((r) => setTimeout(r, 1100));
      expect(await cache.wrap('catalog', 'ttl', load, 1)).toBe(2);
    });
  });

  (url ? describe : describe.skip)('on Redis', () => {
    let a: IORedis;
    let b: IORedis;

    beforeAll(async () => {
      a = createRedisClient(url!);
      b = createRedisClient(url!);
      await a.flushdb();
    });
    afterAll(() => {
      a?.disconnect();
      b?.disconnect();
    });

    it('is shared by every instance, and so is invalidation', async () => {
      const one = new CacheService(a, config);
      const two = new CacheService(b, config);
      let calls = 0;
      const load = () => Promise.resolve({ n: ++calls });

      await one.wrap('catalog', 'shared', load);
      expect(await two.wrap('catalog', 'shared', load)).toEqual({ n: 1 });
      await two.invalidate('catalog');
      expect(await one.wrap('catalog', 'shared', load)).toEqual({ n: 2 });
      expect(await a.ttl('cache:catalog:1:shared')).toBeGreaterThan(50);
    });

    it('falls back to the source when Redis fails', async () => {
      const broken = createRedisClient('redis://127.0.0.1:6399', {
        enableOfflineQueue: false,
      });
      broken.on('error', () => undefined);
      const cache = new CacheService(broken, config);
      await expect(
        cache.wrap('catalog', 'x', () => Promise.resolve('fresh')),
      ).resolves.toBe('fresh');
      expect(cache.stats.errors).toBeGreaterThan(0);
      broken.disconnect();
    });
  });
});
