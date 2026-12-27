import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { I18nInterceptor } from './common/i18n/i18n.interceptor';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { envValidationSchema } from './config/env.validation';
import { buildLoggerOptions } from './config/logger.config';
import { buildTypeOrmOptions } from './config/typeorm.config';
import { AffiliatesModule } from './modules/affiliates/affiliates.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { HomeModule } from './modules/home/home.module';
import { AppConfigModule } from './modules/app-config/app-config.module';
import { AnnouncementsModule } from './modules/announcements/announcements.module';
import { AssignmentsModule } from './modules/assignments/assignments.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BundlesModule } from './modules/bundles/bundles.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { TwoFactorGuard } from './modules/auth/two-factor/two-factor.guard';
import { CertificatesModule } from './modules/certificates/certificates.module';
import { CommerceModule } from './modules/commerce/commerce.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { DiscussionsModule } from './modules/discussions/discussions.module';
import { QuizzesModule } from './modules/quizzes/quizzes.module';
import { CategoryModule } from './modules/categories/category.module';
import { CourseModule } from './modules/courses/course.module';
import { EnrollmentModule } from './modules/enrollments/enrollment.module';
import { FeatureFlagsModule } from './modules/feature-flags/feature-flags.module';
import { FeatureGuard } from './modules/feature-flags/require-feature.decorator';
import { HealthModule } from './infra/health/health.module';
import { LessonModule } from './modules/lessons/lesson.module';
import { LiveSessionsModule } from './modules/live-sessions/live-sessions.module';
import { CacheModule } from './infra/cache/cache.module';
import { IdempotencyModule } from './infra/idempotency/idempotency.module';
import { JobsModule } from './infra/jobs/jobs.module';
import { MetricsModule } from './infra/metrics/metrics.module';
import { MailModule } from './infra/mail/mail.module';
import { ModerationModule } from './modules/moderation/moderation.module';
import { NotesModule } from './modules/notes/notes.module';
import { NotificationModule } from './modules/notifications/notification.module';
import { PayoutsModule } from './modules/payouts/payouts.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { RateLimitStorage, RedisModule } from './infra/redis/redis.module';
import { ReviewModule } from './modules/reviews/review.module';
import { UploadModule } from './modules/uploads/upload.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: '.env',
      validationSchema: envValidationSchema,
      validationOptions: { allowUnknown: true, abortEarly: false },
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: buildLoggerOptions,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        buildTypeOrmOptions((key) => config.get<string>(key)?.toString()),
    }),
    RedisModule,
    CacheModule,
    MetricsModule,
    JobsModule,
    IdempotencyModule,
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, RateLimitStorage],
      useFactory: (config: ConfigService, storage: RateLimitStorage) => ({
        storage,
        throttlers: [
          {
            ttl: config.get<number>('THROTTLE_TTL_MS', 60_000),
            limit: config.get<number>('THROTTLE_LIMIT', 100),
          },
        ],
        skipIf: () => !config.get<boolean>('THROTTLE_ENABLED', true),
      }),
    }),
    EventEmitterModule.forRoot({ wildcard: false, ignoreErrors: false }),
    AuditModule,
    FeatureFlagsModule,
    HealthModule,
    MailModule,
    AuthModule,
    UsersModule,
    CategoryModule,
    CourseModule,
    LessonModule,
    EnrollmentModule,
    ReviewModule,
    NotificationModule,
    UploadModule,
    QuizzesModule,
    DiscussionsModule,
    NotesModule,
    AnnouncementsModule,
    AppConfigModule,
    HomeModule,
    CommerceModule,
    CertificatesModule,
    DashboardModule,
    PayoutsModule,
    RealtimeModule,
    ModerationModule,
    BundlesModule,
    SubscriptionsModule,
    LiveSessionsModule,
    AssignmentsModule,
    AffiliatesModule,
    AnalyticsModule,
  ],
  providers: [
    // Order matters: rate limit -> authenticate -> authorize -> feature on?
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useExisting: TwoFactorGuard },
    { provide: APP_GUARD, useExisting: FeatureGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: I18nInterceptor },
  ],
})
export class AppModule {}
