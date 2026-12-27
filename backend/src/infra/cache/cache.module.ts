import { Global, Module } from '@nestjs/common';
import { CacheInvalidationSubscriber } from './cache.subscriber';
import { CacheService } from './cache.service';

@Global()
@Module({
  providers: [CacheService, CacheInvalidationSubscriber],
  exports: [CacheService],
})
export class CacheModule {}
