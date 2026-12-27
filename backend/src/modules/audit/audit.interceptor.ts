import { IDEMPOTENT_REPLAY } from '../../infra/idempotency/idempotency.interceptor';
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { mergeMap } from 'rxjs';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { AUDIT_KEY, AuditMetadata } from './audit.decorator';
import { AuditService } from './audit.service';

/** Writes an audit entry after a successful call of an @Audit() route. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const meta = this.reflector.get<AuditMetadata | undefined>(
      AUDIT_KEY,
      context.getHandler(),
    );
    if (!meta || context.getType() !== 'http') return next.handle();

    const req = context
      .switchToHttp()
      .getRequest<Request & { id?: string | number; user?: AuthUser }>();
    if (meta.adminOnly && req.user?.role !== Role.ADMIN) return next.handle();

    return next.handle().pipe(
      mergeMap(async (result: unknown) => {
        // A replayed idempotent request didn't do anything the second time.
        if ((req as unknown as Record<symbol, boolean>)[IDEMPOTENT_REPLAY]) {
          return result;
        }
        const targetId =
          meta.targetId === 'response'
            ? (result as { id?: unknown } | null)?.id
            : meta.targetId === 'actor'
              ? req.user?.id
              : req.params?.[meta.targetId ?? 'id'];
        const body = (req.body ?? {}) as Record<string, unknown>;
        const picked = (meta.body ?? [])
          .filter((key) => body[key] !== undefined)
          .map((key) => [key, body[key]]);

        await this.audit.record({
          actor: req.user ?? null,
          action: meta.action,
          targetType: meta.target,
          targetId:
            typeof targetId === 'string' || typeof targetId === 'number'
              ? String(targetId)
              : null,
          metadata: picked.length ? Object.fromEntries(picked) : null,
          ip: req.ip ?? null,
          requestId: req.id === undefined ? null : String(req.id),
        });
        return result;
      }),
    );
  }
}
