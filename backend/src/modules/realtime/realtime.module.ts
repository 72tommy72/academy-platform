import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EnrollmentModule } from '../enrollments/enrollment.module';
import { NotificationModule } from '../notifications/notification.module';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeListener } from './realtime.listener';
import { RealtimeService } from './realtime.service';

@Global()
@Module({
  imports: [AuthModule, EnrollmentModule, NotificationModule],
  providers: [RealtimeService, RealtimeGateway, RealtimeListener],
  exports: [RealtimeService],
})
export class RealtimeModule {}
