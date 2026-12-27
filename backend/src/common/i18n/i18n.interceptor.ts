import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { map } from 'rxjs';
import { Locale, requestLocale } from './locale';
import { translate } from './translator';

/**
 * Answers in the caller's language: sets Content-Language and translates the
 * `message` of plain response objects ({ message: 'Logged out successfully' }).
 * Entities are left alone: their text is user content. Errors are translated
 * by the exception filter.
 */
@Injectable()
export class I18nInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const locale = requestLocale(http.getRequest<Request>());
    const res = http.getResponse<Response>();
    if (!res.headersSent) {
      res.setHeader('Content-Language', locale);
      res.vary('Accept-Language');
    }
    return next.handle().pipe(map((value) => translateMessage(value, locale)));
  }
}

export function translateMessage<T>(value: T, locale: Locale): T {
  if (
    locale === 'en' ||
    !value ||
    typeof value !== 'object' ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    return value;
  }
  const message = (value as { message?: unknown }).message;
  return typeof message === 'string'
    ? { ...value, message: translate(message, locale) }
    : value;
}
