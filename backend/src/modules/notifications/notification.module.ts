import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { User } from '../users/entities/user.entity';
import { Notification } from './entities/notification.entity';
import { PushDevice } from './entities/push-device.entity';
import { EmailListener } from './email.listener';
import { NotificationController } from './notification.controller';
import { NotificationListener } from './notification.listener';
import { NotificationService } from './notification.service';
import { NotificationSettingsService } from './notification-settings.service';
import { PushService } from './push.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Notification, User, Enrollment, PushDevice]),
  ],
  controllers: [NotificationController],
  providers: [
    NotificationService,
    NotificationListener,
    EmailListener,
    PushService,
    NotificationSettingsService,
  ],
  exports: [NotificationService, PushService, NotificationSettingsService],
})
export class NotificationModule {}
