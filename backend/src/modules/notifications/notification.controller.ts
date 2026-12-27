import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { Locale } from 'src/common/i18n/locale';
import { RequestLocale } from 'src/common/i18n/locale.decorator';
import {
  localizeNotification,
  NotificationService,
} from './notification.service';
import {
  CreateNotificationDto,
  ListNotificationsQuery,
  RegisterDeviceDto,
  UnregisterDeviceDto,
  UpdateNotificationSettingsDto,
} from './dto/notification.dto';
import { NotificationSettingsService } from './notification-settings.service';
import { PushService } from './push.service';
import { Audit } from '../audit/audit.decorator';

/** Every route works on the logged-in user's own notifications only. */
@ApiTags('Notifications')
@Controller('notifications')
export class NotificationController {
  constructor(
    private readonly notificationService: NotificationService,
    private readonly pushes: PushService,
    private readonly settingsService: NotificationSettingsService,
  ) {}

  /**
   * Receive push notifications on this device: the app sends its Firebase
   * Cloud Messaging token at every start (and when it changes). Logging this
   * device out (POST /auth/logout) or every device drops it.
   */
  @HttpCode(200)
  @Post('devices')
  registerDevice(
    @CurrentUser() user: AuthUser,
    @Body() body: RegisterDeviceDto,
  ) {
    return this.pushes.register(
      user.id,
      body.token,
      body.platform,
      user.sessionId ?? null,
    );
  }

  /** Stop push notifications on this device (e.g. the user turned them off) */
  @Delete('devices')
  unregisterDevice(
    @CurrentUser('id') userId: string,
    @Body() body: UnregisterDeviceDto,
  ) {
    return this.pushes.unregister(userId, body.token);
  }

  /** My switches: pushes per category and optional emails (all on by default) */
  @Get('settings')
  settings(@CurrentUser('id') userId: string) {
    return this.settingsService.get(userId);
  }

  /** Turn pushes or optional emails of a category on or off */
  @Patch('settings')
  updateSettings(
    @CurrentUser('id') userId: string,
    @Body() body: UpdateNotificationSettingsDto,
  ) {
    return this.settingsService.update(userId, body);
  }

  @Get('me')
  async findMine(
    @CurrentUser('id') userId: string,
    @Query()
    query: ListNotificationsQuery,
    @RequestLocale() locale: Locale,
  ) {
    const page = await this.notificationService.findMine(userId, query);
    return {
      ...page,
      data: page.data.map((n) => localizeNotification(n, locale)),
    };
  }

  @Patch('read-all')
  markAllAsRead(@CurrentUser('id') userId: string) {
    return this.notificationService.markAllAsRead(userId);
  }

  @Patch(':id/read')
  markAsRead(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.notificationService.markAsRead(id, userId);
  }

  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.notificationService.delete(id, userId);
  }

  @Audit('notification.sent', {
    target: 'notification',
    targetId: 'response',
    body: ['userId', 'title'],
  })
  @Roles(Role.ADMIN)
  @Post()
  create(
    @Body()
    body: CreateNotificationDto,
  ) {
    return this.notificationService.create(body);
  }
}
