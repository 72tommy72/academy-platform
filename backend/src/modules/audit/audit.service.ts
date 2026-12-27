import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { escapeLike, paginate, toSkipTake } from 'src/common/pagination';
import { AuditLog } from './entities/audit-log.entity';
import { ListAuditLogsQuery } from './dto/audit.dto';

export interface AuditEntry {
  actor: AuthUser | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown> | null;
  ip?: string | null;
  requestId?: string | null;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectRepository(AuditLog) private readonly logs: Repository<AuditLog>,
  ) {}

  /** Never throws: auditing must not undo an action that already happened. */
  async record(entry: AuditEntry) {
    try {
      await this.logs.save(
        this.logs.create({
          actorId: entry.actor?.id ?? null,
          actorEmail: entry.actor?.email ?? null,
          actorRole: entry.actor?.role ?? null,
          action: entry.action,
          targetType: entry.targetType,
          targetId: entry.targetId?.slice(0, 64) ?? null,
          metadata: entry.metadata ?? null,
          ip: entry.ip?.slice(0, 64) ?? null,
          requestId: entry.requestId?.slice(0, 100) ?? null,
        }),
      );
    } catch (error) {
      this.logger.error(
        { entry: { ...entry, actor: entry.actor?.id } },
        `Could not write audit entry: ${(error as Error).message}`,
      );
    }
  }

  async list(query: ListAuditLogsQuery) {
    const qb = this.logs
      .createQueryBuilder('log')
      .leftJoin('log.actor', 'actor')
      .addSelect(['actor.id', 'actor.userName', 'actor.email'])
      .orderBy('log.createdAt', 'DESC')
      .skip(toSkipTake(query).skip)
      .take(toSkipTake(query).take);

    if (query.action) {
      if (query.action.endsWith('.')) {
        qb.andWhere(`log.action LIKE :prefix ESCAPE '\\'`, {
          prefix: `${escapeLike(query.action)}%`,
        });
      } else {
        qb.andWhere('log.action = :action', { action: query.action });
      }
    }
    const { actorId, targetType, targetId, from, to } = query;
    if (actorId) qb.andWhere('log.actorId = :actorId', { actorId });
    if (targetType) qb.andWhere('log.targetType = :targetType', { targetType });
    if (targetId) qb.andWhere('log.targetId = :targetId', { targetId });
    if (from) qb.andWhere('log.createdAt >= :from', { from });
    if (to) qb.andWhere('log.createdAt <= :to', { to });

    const [data, total] = await qb.getManyAndCount();
    return paginate(data, total, query);
  }
}
