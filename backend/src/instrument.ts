/**
 * Error tracking. Imported first by main.ts so Sentry can instrument the
 * libraries loaded after it. Does nothing unless SENTRY_DSN is set.
 */
import 'dotenv/config';
import * as Sentry from '@sentry/nestjs';

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
    release: process.env.APP_VERSION || undefined,
    // Performance traces for a sample of requests (0 = errors only)
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0),
  });
}
