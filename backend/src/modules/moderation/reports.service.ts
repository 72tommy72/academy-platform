import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import {
  Events,
  ReportCreatedEvent,
  ReportResolvedEvent,
} from 'src/common/events';
import { paginate, toSkipTake } from 'src/common/pagination';
import { CourseStatus } from '../courses/course.enums';
import { CourseService } from '../courses/course.service';
import { Course } from '../courses/entities/course.entity';
import { Answer } from '../discussions/entities/answer.entity';
import { Question } from '../discussions/entities/question.entity';
import { DiscussionsService } from '../discussions/discussions.service';
import { Review } from '../reviews/entities/review.entity';
import { ReviewService } from '../reviews/review.service';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { Report } from './entities/report.entity';
import {
  ModerationAction,
  ReportStatus,
  ReportTarget,
} from './moderation.enums';
import {
  CreateReportDto,
  ListReportedItemsQuery,
  ListReportsQuery,
  ResolveReportDto,
} from './dto/report.dto';

/** A short, admin-facing description of a reported item. */
export interface ReportedItem {
  exists: boolean;
  ownerId: string | null;
  summary: string | null;
}

/** After a dismissal, the same user can't re-report the item for this long. */
const REREPORT_COOLDOWN_DAYS = 7;

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Report) private readonly reports: Repository<Report>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(Review) private readonly reviews: Repository<Review>,
    @InjectRepository(Question)
    private readonly questions: Repository<Question>,
    @InjectRepository(Answer) private readonly answers: Repository<Answer>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly courseService: CourseService,
    private readonly reviewService: ReviewService,
    private readonly discussions: DiscussionsService,
    private readonly usersService: UsersService,
    private readonly events: EventEmitter2,
  ) {}

  // ---------------------------------------------------------------------------
  // Reporters
  // ---------------------------------------------------------------------------

  async create(user: AuthUser, dto: CreateReportDto) {
    const [item] = await this.lookup(dto.targetType, [dto.targetId]);
    if (!item?.exists) throw new NotFoundException('Reported item not found');
    if (item.ownerId === user.id) {
      throw new BadRequestException('You cannot report your own content');
    }
    const target = {
      reporterId: user.id,
      targetType: dto.targetType,
      targetId: dto.targetId,
    };
    if (
      await this.reports.exists({
        where: { ...target, status: ReportStatus.OPEN },
      })
    ) {
      throw new ConflictException('You already reported this');
    }
    if (
      await this.reports.exists({
        where: {
          ...target,
          status: ReportStatus.DISMISSED,
          resolvedAt: MoreThan(
            new Date(Date.now() - REREPORT_COOLDOWN_DAYS * 86_400_000),
          ),
        },
      })
    ) {
      throw new ConflictException(
        'You reported this recently and the moderation team found no violation',
      );
    }

    const report = await this.reports.save(
      this.reports.create({
        ...target,
        // Snapshot: the author and content are known even if it's deleted later
        targetOwnerId: item.ownerId,
        targetSummary: item.summary?.slice(0, 200) ?? null,
        reason: dto.reason,
        details: dto.details || null,
      }),
    );
    const openReports = await this.reports.count({
      where: {
        targetType: dto.targetType,
        targetId: dto.targetId,
        status: ReportStatus.OPEN,
      },
    });
    await this.events.emitAsync(Events.REPORT_CREATED, {
      reportId: report.id,
      targetType: report.targetType,
      targetId: report.targetId,
      reason: report.reason,
      openReports,
    } satisfies ReportCreatedEvent);
    return report;
  }

  async findMine(user: AuthUser, query: ListReportsQuery) {
    const [data, total] = await this.reports.findAndCount({
      where: {
        reporterId: user.id,
        ...(query.status && { status: query.status }),
      },
      select: {
        id: true,
        targetType: true,
        targetId: true,
        reason: true,
        details: true,
        status: true,
        createdAt: true,
        resolvedAt: true,
      },
      order: { createdAt: 'DESC' },
      ...toSkipTake(query),
    });
    return paginate(data, total, query);
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  /** Reports with a preview of the reported item (oldest open first). */
  async findAll(query: ListReportsQuery) {
    const [rows, total] = await this.reports.findAndCount({
      where: {
        ...(query.status && { status: query.status }),
        ...(query.targetType && { targetType: query.targetType }),
        ...(query.targetId && { targetId: query.targetId }),
      },
      relations: { reporter: true },
      select: { reporter: { id: true, userName: true, email: true } },
      order: { createdAt: 'ASC' },
      ...toSkipTake(query),
    });

    const byType = new Map<ReportTarget, string[]>();
    for (const r of rows) {
      byType.set(r.targetType, [
        ...(byType.get(r.targetType) ?? []),
        r.targetId,
      ]);
    }
    const items = new Map<string, ReportedItem>();
    for (const [type, ids] of byType) {
      const found = await this.lookup(type, ids);
      ids.forEach((id, i) => items.set(`${type}:${id}`, found[i]));
    }
    const data = rows.map((r) => {
      const live = items.get(`${r.targetType}:${r.targetId}`);
      return {
        ...r,
        target: {
          exists: live?.exists ?? false,
          // Deleted meanwhile? Fall back to what was reported.
          ownerId: live?.ownerId ?? r.targetOwnerId,
          summary: live?.exists ? live.summary : r.targetSummary,
        },
      };
    });
    return paginate(data, total, query);
  }

  /**
   * Admin queue grouped by reported item: how many reports, for which
   * reasons, since when, the item as it is now and its owner. Resolve any
   * of its reports (`latestReportId`) to close them all.
   */
  async findItems(query: ListReportedItemsQuery) {
    const status = query.status ?? ReportStatus.OPEN;
    const params: unknown[] = [status];
    let where = 'status = $1';
    if (query.targetType) {
      params.push(query.targetType);
      where += ` AND "targetType" = $${params.length}`;
    }
    const { skip, take } = toSkipTake(query);
    const order =
      query.sort === 'most_reported'
        ? '"reportsCount" DESC, "firstReportedAt" ASC, "targetId" ASC'
        : '"firstReportedAt" ASC, "targetId" ASC';
    const [groups, [{ total }]] = await Promise.all([
      this.reports.query<
        {
          targetType: ReportTarget;
          targetId: string;
          reportsCount: number;
          reasons: string[];
          firstReportedAt: Date;
          lastReportedAt: Date;
          latestReportId: string;
          targetOwnerId: string | null;
          targetSummary: string | null;
        }[]
      >(
        `SELECT "targetType", "targetId", COUNT(*)::int AS "reportsCount",
                array_agg(DISTINCT reason::text) AS reasons,
                MIN("createdAt") AS "firstReportedAt",
                MAX("createdAt") AS "lastReportedAt",
                (array_agg(id ORDER BY "createdAt" DESC))[1] AS "latestReportId",
                (array_agg("targetOwnerId" ORDER BY "createdAt" DESC))[1] AS "targetOwnerId",
                (array_agg("targetSummary" ORDER BY "createdAt" DESC))[1] AS "targetSummary"
           FROM reports WHERE ${where}
          GROUP BY "targetType", "targetId"
          ORDER BY ${order}
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, take, skip],
      ),
      this.reports.query<{ total: number }[]>(
        `SELECT COUNT(*)::int AS total FROM (
           SELECT 1 FROM reports WHERE ${where} GROUP BY "targetType", "targetId"
         ) g`,
        params,
      ),
    ]);

    const byType = new Map<ReportTarget, string[]>();
    for (const g of groups) {
      byType.set(g.targetType, [
        ...(byType.get(g.targetType) ?? []),
        g.targetId,
      ]);
    }
    const items = new Map<string, ReportedItem>();
    for (const [type, ids] of byType) {
      const found = await this.lookup(type, ids);
      ids.forEach((id, i) => items.set(`${type}:${id}`, found[i]));
    }
    const ownerIds = [
      ...new Set(
        groups
          .map(
            (g) =>
              items.get(`${g.targetType}:${g.targetId}`)?.ownerId ??
              g.targetOwnerId,
          )
          .filter((id): id is string => !!id),
      ),
    ];
    const owners = ownerIds.length
      ? await this.users.find({
          where: { id: In(ownerIds) },
          withDeleted: true,
          select: {
            id: true,
            userName: true,
            avatar: true,
            suspendedAt: true,
            deletedAt: true,
          },
        })
      : [];
    const ownerById = new Map(owners.map((o) => [o.id, o]));

    const data = groups.map((g) => {
      const live = items.get(`${g.targetType}:${g.targetId}`);
      const ownerId = live?.ownerId ?? g.targetOwnerId;
      return {
        targetType: g.targetType,
        targetId: g.targetId,
        reportsCount: g.reportsCount,
        reasons: g.reasons,
        firstReportedAt: g.firstReportedAt,
        lastReportedAt: g.lastReportedAt,
        latestReportId: g.latestReportId,
        target: {
          exists: live?.exists ?? false,
          // Deleted meanwhile? Fall back to what was reported.
          summary: live?.exists ? live.summary : g.targetSummary,
          owner: (ownerId && ownerById.get(ownerId)) || null,
        },
      };
    });
    return paginate(data, total, query);
  }

  /**
   * Acts on a reported item and closes every open report about it.
   * Content already deleted by its author counts as removed.
   */
  async resolve(id: string, admin: AuthUser, dto: ResolveReportDto) {
    const report = await this.reports.findOne({ where: { id } });
    if (!report) throw new NotFoundException('Report not found');
    if (report.status !== ReportStatus.OPEN) {
      throw new ConflictException(`This report is already ${report.status}`);
    }

    if (dto.action === ModerationAction.REMOVE_CONTENT) {
      await this.removeContent(report, admin);
    } else if (dto.action === ModerationAction.SUSPEND_USER) {
      await this.suspendOwner(report, admin, dto.note);
    }

    const open = await this.reports.find({
      where: {
        targetType: report.targetType,
        targetId: report.targetId,
        status: ReportStatus.OPEN,
      },
      select: { id: true, reporterId: true },
    });
    await this.reports.update(
      { id: In(open.map((r) => r.id)), status: ReportStatus.OPEN },
      {
        status:
          dto.action === ModerationAction.DISMISS
            ? ReportStatus.DISMISSED
            : ReportStatus.RESOLVED,
        action: dto.action,
        resolution: dto.note || null,
        resolvedById: admin.id,
        resolvedAt: new Date(),
      },
    );
    await this.events.emitAsync(Events.REPORT_RESOLVED, {
      targetType: report.targetType,
      targetId: report.targetId,
      action: dto.action,
      reporterIds: open
        .map((r) => r.reporterId)
        .filter((r): r is string => !!r),
    } satisfies ReportResolvedEvent);

    return {
      ...(await this.reports.findOneOrFail({ where: { id } })),
      closedReports: open.length,
    };
  }

  // ---------------------------------------------------------------------------

  private async removeContent(report: Report, admin: AuthUser) {
    try {
      switch (report.targetType) {
        case ReportTarget.REVIEW:
          await this.reviewService.remove(report.targetId, admin);
          return;
        case ReportTarget.QUESTION:
          await this.discussions.remove(report.targetId, admin);
          return;
        case ReportTarget.ANSWER:
          await this.discussions.removeAnswer(report.targetId, admin);
          return;
        case ReportTarget.COURSE:
          // Out of the catalog and locked there until an admin restores it;
          // enrolled students keep their access.
          await this.courseService.takeDown(
            report.targetId,
            `Reported for ${report.reason}`,
          );
          return;
        case ReportTarget.USER:
          throw new BadRequestException(
            'Accounts are handled with "suspend_user"',
          );
      }
    } catch (error) {
      if (error instanceof NotFoundException) return; // already gone
      throw error;
    }
  }

  /** Suspends the author as recorded when the report was made (deleting the content doesn't help). */
  private async suspendOwner(
    report: Report,
    admin: AuthUser,
    note: string | undefined,
  ) {
    if (!report.targetOwnerId) {
      throw new ConflictException('The author of this item is unknown');
    }
    try {
      await this.usersService.suspend(admin.id, report.targetOwnerId, {
        reason: note || `Reported for ${report.reason}`,
      });
    } catch (error) {
      if (error instanceof ConflictException) return; // already suspended
      if (error instanceof NotFoundException) return; // account deleted
      throw error;
    }
  }

  /** Existence, owner and a short preview of reported items (same order as `ids`). */
  private async lookup(
    type: ReportTarget,
    ids: string[],
  ): Promise<ReportedItem[]> {
    const missing: ReportedItem = {
      exists: false,
      ownerId: null,
      summary: null,
    };
    const clip = (text: string | null | undefined) =>
      text ? (text.length > 140 ? `${text.slice(0, 137)}...` : text) : null;
    let found: Map<string, ReportedItem>;

    switch (type) {
      case ReportTarget.COURSE: {
        const rows = await this.courses.find({
          where: { id: In(ids) },
          select: { id: true, title: true, status: true, teacherId: true },
        });
        found = new Map(
          rows
            // Only what everyone can see can be reported (no existence leak)
            .filter((c) => c.status === CourseStatus.PUBLISHED)
            .map((c) => [
              c.id,
              {
                exists: true,
                ownerId: c.teacherId,
                summary: `${c.title} (${c.status})`,
              },
            ]),
        );
        break;
      }
      case ReportTarget.REVIEW: {
        const rows = await this.reviews.find({
          where: { id: In(ids) },
          select: { id: true, rating: true, comment: true, studentId: true },
        });
        found = new Map(
          rows.map((r) => [
            r.id,
            {
              exists: true,
              ownerId: r.studentId,
              summary: `${r.rating}★ ${clip(r.comment) ?? ''}`.trim(),
            },
          ]),
        );
        break;
      }
      case ReportTarget.QUESTION: {
        const rows = await this.questions.find({
          where: { id: In(ids) },
          select: { id: true, title: true, authorId: true },
        });
        found = new Map(
          rows.map((q) => [
            q.id,
            { exists: true, ownerId: q.authorId, summary: clip(q.title) },
          ]),
        );
        break;
      }
      case ReportTarget.ANSWER: {
        const rows = await this.answers.find({
          where: { id: In(ids) },
          select: { id: true, body: true, authorId: true },
        });
        found = new Map(
          rows.map((a) => [
            a.id,
            { exists: true, ownerId: a.authorId, summary: clip(a.body) },
          ]),
        );
        break;
      }
      case ReportTarget.USER: {
        const rows = await this.users.find({
          where: { id: In(ids) },
          select: { id: true, userName: true, suspendedAt: true },
        });
        found = new Map(
          rows.map((u) => [
            u.id,
            {
              exists: true,
              ownerId: u.id,
              summary: `${u.userName}${u.suspendedAt ? ' (suspended)' : ''}`,
            },
          ]),
        );
        break;
      }
    }
    return ids.map((id) => found.get(id) ?? missing);
  }
}
