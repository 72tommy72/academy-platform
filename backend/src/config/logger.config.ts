import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { IncomingMessage, ServerResponse } from 'http';
import { Params } from 'nestjs-pino';

/** pino-pretty is a dev dependency: never assume it exists (e.g. in the Docker image). */
const hasPrettyPrinter = () => {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
};

/**
 * Structured JSON logs (pretty-printed in development).
 * Every request gets an id (taken from `X-Request-Id` or generated) that is
 * echoed back in the response header and in error bodies, so a user-reported
 * error can be traced in the logs.
 */
export const buildLoggerOptions = (config: ConfigService): Params => {
  const env = config.get<string>('NODE_ENV', 'development');
  const level =
    config.get<string>('LOG_LEVEL') ||
    (env === 'test' ? 'silent' : env === 'production' ? 'info' : 'debug');

  return {
    pinoHttp: {
      level,
      genReqId: (req: IncomingMessage, res: ServerResponse) => {
        const incoming = req.headers['x-request-id'];
        const id =
          typeof incoming === 'string' && /^[\w-]{1,100}$/.test(incoming)
            ? incoming
            : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'res.headers["set-cookie"]',
        ],
        censor: '[redacted]',
      },
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500
          ? 'error'
          : res.statusCode >= 400
            ? 'warn'
            : 'info',
      autoLogging: {
        ignore: (req) => req.url?.includes('/health') ?? false,
      },
      transport:
        env === 'development' && hasPrettyPrinter()
          ? {
              target: 'pino-pretty',
              options: { singleLine: true, translateTime: 'SYS:HH:MM:ss' },
            }
          : undefined,
    },
  };
};
