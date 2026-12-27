import { ConfigService } from '@nestjs/config';
import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
  MemoryHealthIndicator,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import IORedis from 'ioredis';
import { Public } from 'src/common/decorators/auth.decorators';
import { REDIS_CLIENT } from '../redis/redis.module';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: TypeOrmHealthIndicator,
    private readonly memory: MemoryHealthIndicator,
    private readonly indicator: HealthIndicatorService,
    @Inject(REDIS_CLIENT) private readonly redis: IORedis | null,
    private readonly config: ConfigService,
  ) {}

  /** Liveness/readiness probe (used by Docker and load balancers) */
  @Public()
  @SkipThrottle()
  @Get()
  @HealthCheck()
  check() {
    // Unhealthy above HEALTH_MAX_HEAP_MB of JS heap (0: not checked)
    const maxHeapMb = this.config.get<number>('HEALTH_MAX_HEAP_MB', 1024);
    return this.health.check([
      () => this.db.pingCheck('database', { timeout: 3000 }),
      ...(maxHeapMb > 0
        ? [() => this.memory.checkHeap('memory_heap', maxHeapMb * 1024 * 1024)]
        : []),
      ...(this.redis ? [() => this.pingRedis()] : []),
    ]);
  }

  /**
   * Redis is optional at runtime (jobs run inline, rate limits in memory), so
   * an outage is reported as degraded without failing the probe — otherwise
   * every instance would be restarted at once for a problem they survive.
   */
  private async pingRedis() {
    const session = this.indicator.check('redis');
    try {
      await this.redis!.ping();
      return session.up();
    } catch (error) {
      return session.up({
        degraded: true,
        message: `Unreachable, running without it: ${(error as Error).message}`,
      });
    }
  }
}
