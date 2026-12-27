import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EnrollmentModule } from '../enrollments/enrollment.module';
import { NotificationModule } from '../notifications/notification.module';
import { LiveAttendance } from './entities/live-attendance.entity';
import { LiveSession } from './entities/live-session.entity';
import { LiveSessionsController } from './live-sessions.controller';
import { LiveSessionsService } from './live-sessions.service';
import { JitsiProvider } from './providers/jitsi.provider';
import { LinkProvider } from './providers/link.provider';
import { MeetingProviders } from './providers/meeting-providers';
import { ZoomProvider } from './providers/zoom.provider';

@Module({
  imports: [
    TypeOrmModule.forFeature([LiveSession, LiveAttendance]),
    EnrollmentModule,
    NotificationModule,
  ],
  controllers: [LiveSessionsController],
  providers: [
    LiveSessionsService,
    MeetingProviders,
    LinkProvider,
    JitsiProvider,
    ZoomProvider,
  ],
  exports: [LiveSessionsService],
})
export class LiveSessionsModule {}
