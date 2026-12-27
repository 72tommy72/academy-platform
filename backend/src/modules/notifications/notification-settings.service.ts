import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { UpdateNotificationSettingsDto } from './dto/notification.dto';
import {
  EmailCategory,
  NotificationSettings,
  withDefaults,
} from './notification-settings';

/** Users' switches for pushes and optional emails (see notification-settings.ts). */
@Injectable()
export class NotificationSettingsService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async get(userId: string): Promise<NotificationSettings> {
    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, notificationSettings: true },
    });
    return withDefaults(user?.notificationSettings);
  }

  /**
   * Changes only the switches sent, merged in one statement so two changes
   * made at the same time (one toggle each) keep each other's.
   */
  async update(userId: string, dto: UpdateNotificationSettingsDto) {
    // Only the switches actually sent (DTO instances carry undefined keys).
    const sent = (values?: object) =>
      JSON.stringify(
        Object.fromEntries(
          Object.entries(values ?? {}).filter(
            ([, v]) => typeof v === 'boolean',
          ),
        ),
      );
    const result = await this.users
      .createQueryBuilder()
      .update(User)
      .set({
        notificationSettings: () =>
          `"notificationSettings" || jsonb_build_object(
             'push', COALESCE("notificationSettings" -> 'push', '{}'::jsonb) || CAST(:push AS jsonb),
             'email', COALESCE("notificationSettings" -> 'email', '{}'::jsonb) || CAST(:email AS jsonb))`,
      })
      .where('id = :userId', { userId })
      .setParameters({ push: sent(dto.push), email: sent(dto.email) })
      .returning('"notificationSettings"')
      .execute();
    const rows = result.raw as { notificationSettings: unknown }[];
    return withDefaults(rows[0]?.notificationSettings);
  }

  /** Whether a user wants an optional email of this category. Never throws. */
  async wantsEmail(userId: string, category: EmailCategory) {
    try {
      const user = await this.users.findOne({
        where: { id: userId },
        select: { id: true, notificationSettings: true },
      });
      return withDefaults(user?.notificationSettings).email[category];
    } catch {
      return true; // when in doubt, send
    }
  }
}
