import { Global, Module, OnModuleInit } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { JobsService } from '../jobs/jobs.service';
import { IdempotencyKey } from './idempotency-key.entity';
import { IdempotencyInterceptor } from './idempotency.interceptor';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([IdempotencyKey])],
  providers: [IdempotencyInterceptor],
  exports: [IdempotencyInterceptor, TypeOrmModule],
})
export class IdempotencyModule implements OnModuleInit {
  constructor(
    private readonly jobs: JobsService,
    @InjectRepository(IdempotencyKey)
    private readonly keys: Repository<IdempotencyKey>,
  ) {}

  onModuleInit() {
    // Keys are kept 24 hours; drop the expired ones every hour.
    this.jobs.every('idempotency.purge-expired', 3600_000, async () => {
      await this.keys.delete({ expiresAt: LessThan(new Date()) });
    });
  }
}
