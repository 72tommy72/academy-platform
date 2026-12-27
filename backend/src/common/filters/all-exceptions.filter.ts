import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import * as Sentry from '@sentry/nestjs';
import { Request, Response } from 'express';
import { STATUS_CODES } from 'http';
import { EntityNotFoundError, QueryFailedError } from 'typeorm';
import { fromAcceptLanguage, isLocale, requestLocale } from '../i18n/locale';
import { translate, translateAll } from '../i18n/translator';

/** Shape of every error the API returns. */
export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
  /** Machine-readable reason, when there is one (e.g. TWO_FACTOR_SETUP_REQUIRED) */
  code?: string;
  path: string;
  timestamp: string;
  requestId?: string;
}

/** Postgres error codes that are the client's fault, not ours. */
const PG_ERRORS: Record<string, [HttpStatus, string]> = {
  '23505': [HttpStatus.CONFLICT, 'Resource already exists'],
  '23503': [HttpStatus.BAD_REQUEST, 'Related resource does not exist'],
  '22P02': [HttpStatus.BAD_REQUEST, 'Invalid identifier or value format'],
  '23502': [HttpStatus.BAD_REQUEST, 'A required field is missing'],
  '23514': [HttpStatus.BAD_REQUEST, 'Value violates a constraint'],
};

/**
 * Single place that turns any thrown error into a consistent JSON response.
 * Unexpected errors are logged with their stack and returned as a generic 500
 * (internal details never reach the client).
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() === 'ws') {
      // Socket.IO: report to the client that sent the message.
      const [statusCode, message] = this.resolve(exception);
      if (statusCode >= 500) this.report(exception, {});
      const client = host.switchToWs().getClient<{
        emit(event: string, data: unknown): void;
        handshake?: { headers?: Record<string, string | undefined> };
        data?: { user?: { locale?: string } };
      }>();
      const saved = client.data?.user?.locale;
      const locale =
        fromAcceptLanguage(client.handshake?.headers?.['accept-language']) ??
        (isLocale(saved) ? saved : 'en');
      client.emit('exception', {
        statusCode,
        message: translateAll(message, locale),
        ...(this.errorCode(exception) && { code: this.errorCode(exception) }),
      });
      return;
    }

    const ctx = host.switchToHttp();
    const req = ctx.getRequest<
      Request & { id?: string; user?: { id: string; locale?: string } }
    >();
    const res = ctx.getResponse<Response>();

    const [statusCode, message] = this.resolve(exception);

    if (statusCode >= 500) {
      this.logger.error(
        { err: exception, requestId: req.id, path: req.originalUrl },
        exception instanceof Error ? exception.message : 'Unhandled error',
      );
      this.report(exception, {
        requestId: req.id,
        userId: req.user?.id,
        route: `${req.method} ${req.route?.path ?? req.path}`,
      });
    }

    const locale = requestLocale(req);
    const errorName =
      this.errorName(exception) ?? STATUS_CODES[statusCode] ?? 'Error';
    const body: ApiErrorBody = {
      statusCode,
      error: translate(errorName, locale),
      message: translateAll(message, locale),
      ...(this.errorCode(exception) && { code: this.errorCode(exception) }),
      path: req.originalUrl,
      timestamp: new Date().toISOString(),
      requestId: req.id,
    };
    if (!res.headersSent) {
      res.setHeader('Content-Language', locale);
      res.vary('Accept-Language');
      // File endpoints (PDFs) declare their Content-Type before the handler
      // runs; their errors are JSON all the same.
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.status(statusCode).json(body);
  }

  private errorCode(exception: unknown): string | undefined {
    if (!(exception instanceof HttpException)) return undefined;
    const response = exception.getResponse();
    const code =
      typeof response === 'object' && response
        ? (response as { code?: unknown }).code
        : undefined;
    return typeof code === 'string' ? code : undefined;
  }

  /** A custom `error` set by the thrown exception ({ message, error }). */
  private errorName(exception: unknown): string | undefined {
    if (!(exception instanceof HttpException)) return undefined;
    const response = exception.getResponse();
    if (typeof response !== 'object' || !response) return undefined;
    const error = (response as { error?: unknown }).error;
    // Nest fills `error` with the status name; only keep a real custom one.
    return typeof error === 'string' &&
      error !== STATUS_CODES[exception.getStatus()]
      ? error
      : undefined;
  }

  /** Sends unexpected errors to Sentry (no-op without SENTRY_DSN). */
  private report(
    exception: unknown,
    context: { requestId?: string; userId?: string; route?: string },
  ) {
    Sentry.withScope((scope) => {
      if (context.requestId) scope.setTag('request_id', context.requestId);
      if (context.route) scope.setTag('route', context.route);
      if (context.userId) scope.setUser({ id: context.userId });
      Sentry.captureException(exception);
    });
  }

  private resolve(exception: unknown): [number, string | string[]] {
    if (exception instanceof ThrottlerException) {
      return [
        HttpStatus.TOO_MANY_REQUESTS,
        'Too many requests, please try again later',
      ];
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const message =
        typeof response === 'string'
          ? response
          : ((response as { message?: string | string[] }).message ??
            exception.message);
      return [status, message];
    }

    if (exception instanceof EntityNotFoundError) {
      return [HttpStatus.NOT_FOUND, 'Resource not found'];
    }

    if (exception instanceof QueryFailedError) {
      const code = (
        exception as QueryFailedError & { driverError?: { code?: string } }
      ).driverError?.code;
      const mapped = code ? PG_ERRORS[code] : undefined;
      if (mapped) return mapped;
    }

    // Body-parser errors (malformed JSON, payload too large) carry a status.
    const status = (exception as { status?: number })?.status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return [status, (exception as Error).message];
    }

    return [HttpStatus.INTERNAL_SERVER_ERROR, 'Internal server error'];
  }
}
