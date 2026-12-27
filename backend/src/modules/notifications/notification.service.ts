import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { paginate, toSkipTake } from 'src/common/pagination';
import { JobsService } from 'src/infra/jobs/jobs.service';
import { RealtimeEvents, RealtimeService } from '../realtime/realtime.service';
import { User } from '../users/entities/user.entity';
import { Notification, NotificationData } from './entities/notification.entity';
import { localizeNotification } from './localize';
import { PushService } from './push.service';
import {
  CreateNotificationDto,
  ListNotificationsQuery,
} from './dto/notification.dto';

export const NOTIFY_JOB = 'notifications.deliver';
const NOTIFY_BATCH = 500;

interface NotificationJob {
  userIds: string[];
  title: string;
  message: string;
  data?: NotificationData | null;
}

@Injectable()
export class NotificationService implements OnModuleInit {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notifications: Repository<Notification>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jobs: JobsService,
    private readonly realtime: RealtimeService,
    private readonly pushes: PushService,
  ) {}

  onModuleInit() {
    this.jobs.define<NotificationJob>(NOTIFY_JOB, (job) => this.deliver(job), {
      attempts: 3,
      backoffMs: 5_000,
    });
  }

  /** Used by other modules (enrollment, reviews, ...). Never throws. */
  async notify(
    userId: string | null | undefined,
    title: string,
    message: string,
    data?: NotificationData,
  ) {
    if (!userId) return;
    await this.notifyMany([userId], title, message, data);
  }

  /**
   * Same message to many users (e.g. every enrolled student). Queued: a big
   * fan-out never slows the request down (with Redis), and each recipient
   * gets it live over the socket. Never throws.
   */
  async notifyMany(
    userIds: string[],
    title: string,
    message: string,
    data?: NotificationData,
  ) {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (!unique.length) return;
    // Large audiences are split so one job never inserts thousands of rows.
    for (let i = 0; i < unique.length; i += NOTIFY_BATCH) {
      try {
        await this.jobs.add<NotificationJob>(NOTIFY_JOB, {
          userIds: unique.slice(i, i + NOTIFY_BATCH),
          title,
          message,
          data: data ?? null,
        });
      } catch (error) {
        this.logger.warn(
          `Could not queue a notification: ${(error as Error).message}`,
        );
      }
    }
  }

  unreadCount(userId: string) {
    return this.notifications.count({ where: { userId, isRead: false } });
  }

  /** Job: stores the notifications and pushes them to connected clients. */
  private async deliver({ userIds, title, message, data }: NotificationJob) {
    // One statement: all or nothing, so a retry never duplicates rows.
    // Recipients deleted in the meantime are skipped.
    const rows = await this.notifications.query<Notification[]>(
      `INSERT INTO notifications ("userId", title, message, data)
       SELECT u.id, $2, $3, $4::jsonb FROM users u
       WHERE u.id = ANY($1::uuid[]) AND u."deletedAt" IS NULL
       RETURNING id, "userId", title, message, data, "isRead", "createdAt"`,
      [userIds, title, message, data ? JSON.stringify(data) : null],
    );
    await this.push(rows);
    // Phones and browsers (background job, never throws)
    await this.pushes.queue(rows.map((r) => r.id));
  }

  /**
   * Live push with each recipient's unread count (one query per batch).
   * Never throws: the rows are already stored, and a job retry would store
   * them twice.
   */
  private async push(rows: Notification[]) {
    if (!rows.length) return;
    try {
      const ids = [...new Set(rows.map((r) => r.userId))];
      const [counts, locales] = await Promise.all([
        this.unreadCounts(ids),
        this.localesOf(ids),
      ]);
      for (const row of rows) {
        this.realtime.toUser(row.userId, RealtimeEvents.NOTIFICATION, {
          notification: localizeNotification(
            row,
            locales.get(row.userId) ?? 'en',
          ),
          unreadCount: counts.get(row.userId) ?? 1,
        });
      }
    } catch (error) {
      this.logger.warn(
        `Notifications stored but not pushed live: ${(error as Error).message}`,
      );
    }
  }

  /** Saved language of each recipient (live pushes have no request). */
  private async localesOf(userIds: string[]) {
    const rows = await this.users.find({
      where: { id: In(userIds) },
      select: { id: true, locale: true },
    });
    return new Map(rows.map((u) => [u.id, u.locale]));
  }

  private async unreadCounts(userIds: string[]) {
    const rows = await this.notifications
      .createQueryBuilder('n')
      .select('n.userId', 'userId')
      .addSelect('COUNT(*)::int', 'count')
      .where('n.userId IN (:...ids)', { ids: [...new Set(userIds)] })
      .andWhere('n.isRead = false')
      .groupBy('n.userId')
      .getRawMany<{ userId: string; count: number }>();
    return new Map(rows.map((r) => [r.userId, Number(r.count)]));
  }

  /** Admin: manual notification (saved now, pushed live). */
  async create(dto: CreateNotificationDto) {
    if (!(await this.users.exists({ where: { id: dto.userId } }))) {
      throw new NotFoundException('User not found');
    }
    const saved = await this.notifications.save(this.notifications.create(dto));
    await this.push([saved]);
    await this.pushes.queue([saved.id]);
    return saved;
  }

  async findMine(userId: string, query: ListNotificationsQuery) {
    const where = { userId, ...(query.unreadOnly && { isRead: false }) };
    const [[data, total], unreadCount] = await Promise.all([
      this.notifications.findAndCount({
        where,
        order: { createdAt: 'DESC' },
        ...toSkipTake(query),
      }),
      this.notifications.count({ where: { userId, isRead: false } }),
    ]);
    return { ...paginate(data, total, query), unreadCount };
  }

  async markAsRead(id: string, userId: string) {
    const result = await this.notifications.update(
      { id, userId },
      { isRead: true },
    );
    if (!result.affected) throw new NotFoundException('Notification not found');
    return { message: 'Notification marked as read', id };
  }

  async markAllAsRead(userId: string) {
    const result = await this.notifications.update(
      { userId, isRead: false },
      { isRead: true },
    );
    return {
      message: 'All notifications marked as read',
      updated: result.affected ?? 0,
    };
  }

  async delete(id: string, userId: string) {
    const result = await this.notifications.delete({ id, userId });
    if (!result.affected) throw new NotFoundException('Notification not found');
    return { message: 'Notification deleted', id };
  }
}

export { localizeNotification };
