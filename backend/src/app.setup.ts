import { ClassSerializerInterceptor, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { TempFileCleanupInterceptor } from './common/interceptors/temp-file-cleanup.interceptor';
import { AppValidationPipe } from './common/validation/app-validation.pipe';
import { MetricsService } from './infra/metrics/metrics.service';
import { RealtimeAdapter } from './modules/realtime/realtime.adapter';

const parseTrustProxy = (value?: string): boolean | number | string => {
  if (!value || value === 'false') return false;
  if (value === 'true') return true;
  return /^\d+$/.test(value) ? Number(value) : value;
};

/**
 * Global HTTP setup shared by main.ts and the e2e tests,
 * so tests exercise exactly what runs in production.
 */
export function configureApp<T extends INestApplication>(app: T): T {
  const config = app.get(ConfigService);

  app.useLogger(app.get(Logger));

  // Needed behind Nginx / a load balancer so rate limiting sees the real client IP.
  (app as unknown as NestExpressApplication).set(
    'trust proxy',
    parseTrustProxy(config.get<string>('TRUST_PROXY')),
  );

  app.use(app.get(MetricsService).httpMiddleware());
  app.use(helmet());
  app.use(cookieParser());
  app.use(compression());

  const origins = config.get<string>('CORS_ORIGINS', '*');
  app.enableCors({
    origin: origins === '*' ? true : origins.split(',').map((o) => o.trim()),
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
  });

  const prefix = config.get<string>('API_PREFIX', 'api/v1');
  app.setGlobalPrefix(prefix);

  app.useGlobalPipes(
    new AppValidationPipe({
      whitelist: true, // strip unknown properties...
      forbidNonWhitelisted: true, // ...and reject the request when there are some
      transform: true, // plain JSON -> DTO instances (defaults, @Type conversions)
    }),
  );

  app.useGlobalInterceptors(
    // Honours @Exclude() on entities (password, tokens, ...) as a second line of defence.
    new ClassSerializerInterceptor(app.get(Reflector)),
    new TempFileCleanupInterceptor(),
  );

  if (config.get<boolean>('SWAGGER_ENABLED', true)) {
    SwaggerModule.setup('docs', app, buildOpenApiDocument(app), {
      jsonDocumentUrl: 'docs/json',
      swaggerOptions: { persistAuthorization: true },
    });
  }

  // Socket.IO: same CORS as the API, Redis adapter when REDIS_URL is set
  app.useWebSocketAdapter(
    new RealtimeAdapter(app, {
      corsOrigins: origins,
      redisUrl: config.get<string>('REDIS_URL') || undefined,
    }),
  );

  app.enableShutdownHooks();
  return app;
}

/** The OpenAPI description of the API (Swagger UI, Postman collection). */
export function buildOpenApiDocument(app: INestApplication) {
  const config = app.get(ConfigService);
  return SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle(config.get<string>('APP_NAME', 'Online Learning Platform'))
      .setDescription(
        'REST API. Authenticate with `POST /auth/login`, then click **Authorize** and paste the `accessToken`. Real-time events: Socket.IO namespace `/realtime` (see README).',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .addSecurityRequirements('bearer')
      .build(),
  );
}
