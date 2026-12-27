import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { isAdmin } from 'src/common/ownership';
import {
  paginate,
  PaginationQueryDto,
  toSkipTake,
} from 'src/common/pagination';
import { CourseStatus } from '../courses/course.enums';
import { CourseAccessService } from '../enrollments/course-access.service';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { NotificationService } from '../notifications/notification.service';
import { RealtimeEvents, RealtimeService } from '../realtime/realtime.service';
import {
  CreateAnnouncementDto,
  UpdateAnnouncementDto,
} from './dto/announcement.dto';
import { Announcement } from './entities/announcement.entity';

/** Announcements one course can send in 24 hours (students' inboxes aren't a chat). */
const DAILY_LIMIT = 3;

/**
 * Instructors write to every student of their course at once: stored on the
 * course, sent as an in-app notification (and push), and live to the
 * course room.
 */
@Injectable()
export class AnnouncementsService {
  constructor(
    @InjectRepository(Announcement)
    private readonly announcements: Repository<Announcement>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    private readonly access: CourseAccessService,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeService,
  ) {}

  /** A course's announcements, newest first: its students, instructor and admins. */
  async list(courseId: string, user: AuthUser, query: PaginationQueryDto) {
    const access = await this.access.resolve(courseId, user);
    if (!access.hasFullAccess && !access.subscriptionExpired) {
      throw new ForbiddenException(
        'Enroll in this course to read its announcements',
      );
    }
    const { skip, take } = toSkipTake(query);
    const [data, total] = await this.withAuthor()
      .where('a.courseId = :courseId', { courseId })
      .orderBy('a.createdAt', 'DESC')
      .addOrderBy('a.id', 'DESC')
      // One author per row: plain OFFSET / LIMIT.
      .offset(skip)
      .limit(take)
      .getManyAndCount();
    return paginate(data, total, query);
  }

  async create(courseId: string, dto: CreateAnnouncementDto, user: AuthUser) {
    const access = await this.access.resolve(courseId, user);
    if (!access.canManage) {
      throw new ForbiddenException(
        'Only the course instructor can post announcements',
      );
    }
    if (
      access.course.status !== CourseStatus.PUBLISHED &&
      access.course.status !== CourseStatus.ARCHIVED
    ) {
      throw new ConflictException(
        'Announcements are for courses students can take (published or archived)',
      );
    }
    // One post at a time per course, so the daily limit holds under
    // concurrent requests; deleted announcements still count.
    const saved = await this.announcements.manager.transaction(async (em) => {
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `announcements:${courseId}`,
      ]);
      const recent = await em.count(Announcement, {
        where: {
          courseId,
          createdAt: MoreThan(new Date(Date.now() - 24 * 3600_000)),
        },
        withDeleted: true,
      });
      if (recent >= DAILY_LIMIT) {
        throw new HttpException(
          `A course can send up to ${DAILY_LIMIT} announcements a day`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      return em.save(
        em.create(Announcement, {
          courseId,
          authorId: user.id,
          title: dto.title,
          body: dto.body,
        }),
      );
    });
    await this.notifications.notifyMany(
      await this.audience(courseId, user.id),
      'New announcement',
      `"${saved.title}" was posted in "${access.course.title}".`,
      { type: 'announcement', announcementId: saved.id, courseId },
    );
    this.realtime.toCourse(courseId, RealtimeEvents.ANNOUNCEMENT_NEW, {
      courseId,
      announcementId: saved.id,
      title: saved.title,
    });
    return this.findOne(saved.id);
  }

  async update(id: string, dto: UpdateAnnouncementDto, user: AuthUser) {
    await this.forWrite(id, user);
    await this.announcements.update(id, {
      ...(dto.title !== undefined && { title: dto.title }),
      ...(dto.body !== undefined && { body: dto.body }),
    });
    return this.findOne(id);
  }

  async remove(id: string, user: AuthUser) {
    await this.forWrite(id, user);
    await this.announcements.softDelete(id);
    return { message: 'Announcement deleted', id };
  }

  /**
   * Students who can open the course now: not suspended or deleted, and
   * subscribers only while their subscription runs (like live sessions).
   */
  private async audience(courseId: string, authorId: string) {
    const rows = await this.enrollments.query<{ id: string }[]>(
      `SELECT u.id
         FROM enrollments e
         JOIN users u ON u.id = e."studentId"
        WHERE e."courseId" = $1 AND u.id <> $2
          AND u."deletedAt" IS NULL AND u."suspendedAt" IS NULL
          AND (NOT e."viaSubscription" OR EXISTS (
            SELECT 1 FROM subscription_periods p
             WHERE p."userId" = u.id AND p."refundedAt" IS NULL
               AND p."startsAt" <= now() AND p."endsAt" > now()))`,
      [courseId, authorId],
    );
    return rows.map((r) => r.id);
  }

  /** The course instructor (whoever wrote it) or an admin. */
  private async forWrite(id: string, user: AuthUser) {
    const announcement = await this.announcements.findOne({ where: { id } });
    if (!announcement) throw new NotFoundException('Announcement not found');
    if (!isAdmin(user)) {
      const access = await this.access
        .resolve(announcement.courseId, user)
        .catch(() => null);
      if (!access?.canManage) {
        throw new NotFoundException('Announcement not found');
      }
    }
    return announcement;
  }

  private findOne(id: string) {
    return this.withAuthor().where('a.id = :id', { id }).getOneOrFail();
  }

  private withAuthor() {
    return this.announcements
      .createQueryBuilder('a')
      .leftJoin('a.author', 'author')
      .addSelect(['author.id', 'author.userName', 'author.avatar']);
  }
}
