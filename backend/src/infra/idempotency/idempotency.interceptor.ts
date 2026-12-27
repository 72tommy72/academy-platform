import {
  applyDecorators,
  BadRequestException,
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  UnprocessableEntityException,
  UseInterceptors,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { instanceToPlain } from 'class-transformer';
import { createHash } from 'crypto';
import { Request, Response } from 'express';
import {
  catchError,
  from,
  map,
  mergeMap,
  Observable,
  of,
  throwError,
} from 'rxjs';
import { LessThan, QueryFailedError, Repository } from 'typeorm';
import { IdempotencyKey } from './idempotency-key.entity';

export const IDEMPOTENCY_HEADER = 'idempotency-key';
const TTL_MS = 24 * 3600_000;
/**
 * A key still "processing" after this long belongs to a request that died
 * (process crash) before finishing: it can be claimed again. The routes that
 * move money guard themselves as well (one open order per cart, per-order
 * refund lock, one open payout per currency), so running such a request again
 * can't charge or pay twice.
 */
const STALE_MS = 10 * 60_000;
const KEY_PATTERN = /^[\x21-\x7e]{8,255}$/;

/** Set on a request whose response is a replay (the audit log skips it). */
export const IDEMPOTENT_REPLAY = Symbol('idempotentReplay');

/**
 * Safe retries for routes that create things or move money. A client that
 * sends `Idempotency-Key: <unique value>` can retry after a timeout or a
 * dropped connection: the first request runs, and every retry with the same
 * key gets the same response back (header `Idempotent-Replayed: true`)
 * without running it again.
 *
 * - Keys are scoped to the user and kept 24 hours.
 * - The same key with a different body -> 422; while the first request is
 *   still running -> 409.
 * - A failed request frees its key, so it can be retried with the same one.
 * - Without the header the route behaves as before.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = new Logger(IdempotencyInterceptor.name);

  constructor(
    @InjectRepository(IdempotencyKey)
    private readonly keys: Repository<IdempotencyKey>,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: { id: string } }>();
    const res = http.getResponse<Response>();
    const header = req.headers[IDEMPOTENCY_HEADER];
    const key = Array.isArray(header) ? header[0] : header;
    if (!key || !req.user) return next.handle();
    if (!KEY_PATTERN.test(key)) {
      throw new BadRequestException(
        'Idempotency-Key must be 8-255 visible characters (e.g. a UUID)',
      );
    }

    const endpoint = `${req.method} ${req.originalUrl.split('?')[0]}`.slice(
      0,
      300,
    );
    const requestHash = createHash('sha256')
      .update(JSON.stringify([endpoint, req.body ?? null]))
      .digest('hex');

    const claimed = await this.claim(req.user.id, key, endpoint, requestHash);
    if (claimed.replay) {
      res.setHeader('Idempotent-Replayed', 'true');
      (req as unknown as Record<symbol, boolean>)[IDEMPOTENT_REPLAY] = true;
      return of(claimed.replay.responseBody);
    }

    const id = claimed.id;
    return next.handle().pipe(
      // Only a failed request frees its key...
      catchError((error: unknown) =>
        from(this.keys.delete(id)).pipe(
          mergeMap(() => throwError(() => error)),
        ),
      ),
      // ...a request that succeeded keeps it, even if storing its response
      // fails: a retry must never run it a second time.
      mergeMap((value) =>
        from(this.complete(id, value)).pipe(map(() => value)),
      ),
    );
  }

  /**
   * Stores the response to replay (a few tries). If it can't be stored, the
   * key is marked "ran": retries are refused instead of running again.
   */
  private async complete(id: string, value: unknown) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await this.keys.update(id, {
          status: 'completed',
          // Serialised like the HTTP response (@Exclude'd fields never stored)
          responseBody: instanceToPlain(value) ?? null,
        });
        return;
      } catch (error) {
        this.logger.error(
          `Could not store the response of idempotency key ${id}: ${(error as Error).message}`,
        );
        await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
      }
    }
    await this.keys
      .update(id, { status: 'ran', responseBody: () => 'NULL' })
      .catch(() => undefined);
  }

  /** Records the key, or returns the finished request it already belongs to. */
  private async claim(
    userId: string,
    key: string,
    endpoint: string,
    requestHash: string,
  ): Promise<
    | { id: string; replay?: undefined }
    | { id?: undefined; replay: IdempotencyKey }
  > {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const row = await this.keys.save(
          this.keys.create({
            userId,
            key,
            endpoint,
            requestHash,
            status: 'processing',
            expiresAt: new Date(Date.now() + TTL_MS),
          }),
        );
        return { id: row.id };
      } catch (error) {
        const duplicate =
          error instanceof QueryFailedError &&
          (error as QueryFailedError & { driverError?: { code?: string } })
            .driverError?.code === '23505';
        if (!duplicate) throw error;
      }

      const existing = await this.keys.findOne({ where: { userId, key } });
      if (!existing) continue; // freed meanwhile: claim again
      if (existing.expiresAt < new Date()) {
        await this.keys.delete({
          id: existing.id,
          expiresAt: LessThan(new Date()),
        });
        continue;
      }
      if (existing.requestHash !== requestHash) {
        throw new UnprocessableEntityException(
          'This Idempotency-Key was already used for a different request',
        );
      }
      if (existing.status === 'ran') {
        throw new ConflictException(
          'This request already succeeded, but its response is no longer available',
        );
      }
      if (
        existing.status === 'processing' &&
        existing.createdAt.getTime() < Date.now() - STALE_MS
      ) {
        // Its request died: take the key over.
        await this.keys.delete({ id: existing.id, status: 'processing' });
        continue;
      }
      if (existing.status !== 'completed') {
        throw new ConflictException(
          'A request with this Idempotency-Key is still being processed',
        );
      }
      return { replay: existing };
    }
    throw new ConflictException(
      'A request with this Idempotency-Key is still being processed',
    );
  }
}

/** Accepts an `Idempotency-Key` header on this route (see IdempotencyInterceptor). */
export const Idempotent = () =>
  applyDecorators(
    UseInterceptors(IdempotencyInterceptor),
    ApiHeader({
      name: 'Idempotency-Key',
      required: false,
      description:
        'Unique value (e.g. a UUID) that makes retries safe: the same key returns the first response instead of running the request again (24 h).',
    }),
  );
