import Joi from 'joi';

/**
 * Validates every environment variable the app depends on.
 * The app refuses to start if something required is missing,
 * instead of failing later at runtime (e.g. signing a JWT with `undefined`).
 */
const USES_PAYMOB = Joi.string().pattern(/(^|,)paymob(,|$)/);
const USES_STRIPE = Joi.string().pattern(/(^|,)stripe(,|$)/);

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  API_PREFIX: Joi.string().default('api/v1'),
  CORS_ORIGINS: Joi.string().default('*'),
  FRONTEND_URL: Joi.string().uri().default('http://localhost:5173'),
  // Public base URL of this API (payment webhooks, links in PDFs)
  APP_URL: Joi.string().uri().default('http://localhost:3000'),
  APP_NAME: Joi.string().default('Online Learning Platform'),
  // Seller details printed on PDF receipts (company, address, tax number...), lines separated by "|"
  RECEIPT_ISSUER: Joi.string().allow('').default(''),
  // What the apps show and link to (GET /app/config); empty: not shown
  SUPPORT_EMAIL: Joi.string().email().allow('').default(''),
  SUPPORT_WHATSAPP: Joi.string()
    .pattern(/^\+?[0-9 ]{7,20}$/)
    .allow('')
    .default(''),
  SUPPORT_PHONE: Joi.string()
    .pattern(/^\+?[0-9 ]{7,20}$/)
    .allow('')
    .default(''),
  SUPPORT_URL: Joi.string().uri().allow('').default(''),
  TERMS_URL: Joi.string().uri().allow('').default(''),
  PRIVACY_URL: Joi.string().uri().allow('').default(''),
  REFUND_POLICY_URL: Joi.string().uri().allow('').default(''),
  // Oldest app versions still allowed (older ones must update), e.g. 1.4.0
  MIN_APP_VERSION_IOS: Joi.string()
    .pattern(/^\d+\.\d+\.\d+$/)
    .allow('')
    .default(''),
  MIN_APP_VERSION_ANDROID: Joi.string()
    .pattern(/^\d+\.\d+\.\d+$/)
    .allow('')
    .default(''),
  APP_STORE_URL: Joi.string().uri().allow('').default(''),
  PLAY_STORE_URL: Joi.string().uri().allow('').default(''),
  LOG_LEVEL: Joi.string()
    .valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent')
    .allow(''),
  // Docs at /docs — on by default except in production
  SWAGGER_ENABLED: Joi.boolean().when('NODE_ENV', {
    is: 'production',
    then: Joi.boolean().default(false),
    otherwise: Joi.boolean().default(true),
  }),
  // e.g. "1" behind one reverse proxy (Nginx), "loopback", or false
  TRUST_PROXY: Joi.string().default('false'),

  // Monitoring
  SENTRY_DSN: Joi.string().uri().allow('').default(''),
  SENTRY_ENVIRONMENT: Joi.string().allow('').default(''),
  SENTRY_TRACES_SAMPLE_RATE: Joi.number().min(0).max(1).default(0),
  METRICS_ENABLED: Joi.boolean().default(true),
  // Required as a Bearer token on GET /metrics when set
  METRICS_TOKEN: Joi.string().allow('').default(''),
  // GET /health fails above this JS heap size, in MB (0: not checked)
  HEALTH_MAX_HEAP_MB: Joi.number().integer().min(0).default(1024),

  // Database
  DB_HOST: Joi.string().default('localhost'),
  DB_PORT: Joi.number().port().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().allow('').required(),
  DB_NAME: Joi.string().required(),
  DB_SSL: Joi.boolean().default(false),
  DB_RUN_MIGRATIONS: Joi.boolean().default(false),
  DB_LOGGING: Joi.boolean().default(false),

  // JWT
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_EXPIRES_IN: Joi.string().default('15m'),
  // Must differ from JWT_ACCESS_SECRET
  JWT_REFRESH_SECRET: Joi.string()
    .min(32)
    .invalid(Joi.ref('JWT_ACCESS_SECRET'))
    .required(),
  JWT_REFRESH_EXPIRES_IN: Joi.string().default('7d'),

  BCRYPT_SALT_ROUNDS: Joi.number().integer().min(8).max(15).default(10),

  // Redis — background jobs (BullMQ) and rate-limit counters shared by all
  // instances. Optional: without it jobs run inline and limits are per process.
  REDIS_URL: Joi.string()
    .uri({ scheme: ['redis', 'rediss'] })
    .allow('')
    .default(''),
  // Read-through cache of public catalog data (Redis, or memory without it)
  CACHE_ENABLED: Joi.boolean().default(true),
  CACHE_TTL_SECONDS: Joi.number().integer().min(1).max(86_400).default(60),
  // Run the job worker / recurring jobs in this process (split API and worker when scaling)
  JOBS_WORKER_ENABLED: Joi.boolean().default(true),
  JOBS_SCHEDULER_ENABLED: Joi.boolean().default(true),

  // Rate limiting (per IP)
  THROTTLE_ENABLED: Joi.boolean().default(true),
  THROTTLE_TTL_MS: Joi.number().integer().default(60_000),
  THROTTLE_LIMIT: Joi.number().integer().default(100),

  // Mail — when SMTP_HOST is empty, emails are logged instead of sent (dev only)
  SMTP_HOST: Joi.string().allow('').default(''),
  SMTP_PORT: Joi.number().port().default(587),
  SMTP_SECURE: Joi.boolean().default(false),
  SMTP_USER: Joi.string().allow('').default(''),
  SMTP_PASS: Joi.string().allow('').default(''),
  MAIL_FROM: Joi.string().default('no-reply@example.com'),

  // Cloudinary
  CLOUDINARY_CLOUD_NAME: Joi.string().allow('').default(''),
  CLOUDINARY_API_KEY: Joi.string().allow('').default(''),
  CLOUDINARY_API_SECRET: Joi.string().allow('').default(''),
  CLOUDINARY_ROOT_FOLDER: Joi.string().default('online-learning-platform'),
  MAX_IMAGE_SIZE_MB: Joi.number().default(5),
  MAX_VIDEO_SIZE_MB: Joi.number().default(500),
  MAX_RESOURCE_SIZE_MB: Joi.number().default(20),
  // Files students hand in for assignments
  MAX_SUBMISSION_SIZE_MB: Joi.number().default(25),

  // Where images and documents are stored ("s3" = any S3-compatible storage:
  // AWS, Cloudflare R2, MinIO...). Lesson videos always use Cloudinary.
  STORAGE_DRIVER: Joi.string().valid('cloudinary', 's3').default('cloudinary'),
  S3_BUCKET: Joi.string().when('STORAGE_DRIVER', {
    is: 's3',
    then: Joi.required(),
    otherwise: Joi.allow('').optional(),
  }),
  S3_REGION: Joi.string().default('us-east-1'),
  S3_ENDPOINT: Joi.string().uri().allow('').default(''),
  S3_ACCESS_KEY_ID: Joi.string().when('STORAGE_DRIVER', {
    is: 's3',
    then: Joi.required(),
    otherwise: Joi.allow('').optional(),
  }),
  S3_SECRET_ACCESS_KEY: Joi.string().when('STORAGE_DRIVER', {
    is: 's3',
    then: Joi.required(),
    otherwise: Joi.allow('').optional(),
  }),
  // Public base URL of the bucket or its CDN (images); documents use signed links
  S3_PUBLIC_URL: Joi.string().uri().allow('').default(''),
  // Host browsers use for signed download links, when it differs from S3_ENDPOINT
  S3_PUBLIC_ENDPOINT: Joi.string().uri().allow('').default(''),
  S3_FORCE_PATH_STYLE: Joi.boolean().default(false),

  CLOUDINARY_VIDEO_DELIVERY: Joi.string()
    .valid('authenticated', 'upload')
    .default('authenticated'),

  // Payments
  // "fake" (a local pay link, for development) is refused in production
  // Comma separated, the first one is the default: "paymob", "paymob,stripe".
  // "fake" (a local pay link, for development) is refused in production.
  PAYMENT_PROVIDER: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.string()
      .pattern(/^(disabled|(paymob|stripe)(,(paymob|stripe))*)$/)
      .message(
        'PAYMENT_PROVIDER must be "disabled" or a list of: paymob, stripe',
      )
      .default('disabled'),
    otherwise: Joi.string()
      .pattern(/^(disabled|(paymob|stripe|fake)(,(paymob|stripe|fake))*)$/)
      .message(
        'PAYMENT_PROVIDER must be "disabled" or a list of: paymob, stripe, fake',
      )
      .default('fake'),
  }),
  PAYMOB_BASE_URL: Joi.string().uri().default('https://accept.paymob.com'),
  PAYMOB_SECRET_KEY: Joi.string().when('PAYMENT_PROVIDER', {
    is: USES_PAYMOB,
    then: Joi.required(),
    otherwise: Joi.allow('').optional(),
  }),
  PAYMOB_PUBLIC_KEY: Joi.string().when('PAYMENT_PROVIDER', {
    is: USES_PAYMOB,
    then: Joi.required(),
    otherwise: Joi.allow('').optional(),
  }),
  PAYMOB_HMAC_SECRET: Joi.string().when('PAYMENT_PROVIDER', {
    is: USES_PAYMOB,
    then: Joi.required(),
    otherwise: Joi.allow('').optional(),
  }),
  // Comma separated integration ids, e.g. "4569876,4569877" (card, wallet)
  PAYMOB_INTEGRATION_IDS: Joi.string()
    .pattern(/^\d+(,\d+)*$/)
    .when('PAYMENT_PROVIDER', {
      is: USES_PAYMOB,
      then: Joi.required(),
      otherwise: Joi.allow('').optional(),
    }),
  // Stripe (required when PAYMENT_PROVIDER includes stripe)
  STRIPE_SECRET_KEY: Joi.string().when('PAYMENT_PROVIDER', {
    is: USES_STRIPE,
    then: Joi.required(),
    otherwise: Joi.allow('').optional(),
  }),
  STRIPE_WEBHOOK_SECRET: Joi.string().when('PAYMENT_PROVIDER', {
    is: USES_STRIPE,
    then: Joi.required(),
    otherwise: Joi.allow('').optional(),
  }),
  // Optional legacy API key: lets the webhook confirm refunds made in the
  // Paymob dashboard (transaction inquiry). Without it an admin confirms them.
  PAYMOB_API_KEY: Joi.string().allow('').default(''),
  // Share of every sale kept by the platform (instructor dashboards show net revenue)
  PLATFORM_FEE_PERCENT: Joi.number().min(0).max(100).default(0),
  // Two-factor authentication
  // Encrypts TOTP secrets at rest (required in production; changing it
  // disables everyone's authenticator app setup)
  TWO_FACTOR_ENCRYPTION_KEY: Joi.string().when('NODE_ENV', {
    is: 'production',
    then: Joi.string().min(32).required(),
    otherwise: Joi.string().allow('').default(''),
  }),
  // Roles that must turn 2FA on before using the API (comma separated)
  TWO_FACTOR_REQUIRED_ROLES: Joi.string()
    .allow('')
    .pattern(
      /^\s*(|(student|instructor|admin)(\s*,\s*(student|instructor|admin))*)\s*$/,
    )
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.string().allow('').default('admin'),
      otherwise: Joi.string().allow('').default(''),
    }),
  // Name shown in authenticator apps (default: APP_NAME)
  TWO_FACTOR_ISSUER: Joi.string().allow('').optional(),
  // Refresh token as an httpOnly cookie (web apps)
  REFRESH_COOKIE_ENABLED: Joi.boolean().default(true),
  REFRESH_COOKIE_SAMESITE: Joi.string()
    .valid('lax', 'strict', 'none')
    .default('lax'),
  // Empty = the default (true in production), like the other optional settings
  REFRESH_COOKIE_SECURE: Joi.boolean().empty('').optional(),
  REFRESH_COOKIE_DOMAIN: Joi.string().allow('').default(''),
  // Share of each subscription period paid to the instructors of the
  // included courses the subscriber worked on (split by activity)
  SUBSCRIPTION_INSTRUCTOR_SHARE_PERCENT: Joi.number()
    .min(0)
    .max(100)
    .default(50),
  // Affiliate program: default commission on referred course sales (taken
  // before the instructor / platform split), how long the frontend keeps a
  // referral code, and how long clicks are kept for stats
  AFFILIATE_COMMISSION_PERCENT: Joi.number().min(0).max(90).default(10),
  AFFILIATE_ATTRIBUTION_DAYS: Joi.number()
    .integer()
    .min(1)
    .max(365)
    .default(30),
  AFFILIATE_CLICKS_RETENTION_DAYS: Joi.number()
    .integer()
    .min(7)
    .max(3650)
    .default(180),
  // Deleted courses can be recovered by an admin for this many days
  COURSE_PURGE_DAYS: Joi.number().integer().min(1).default(30),
  // Instructor earnings become payable after the refund window (days)
  EARNINGS_HOLD_DAYS: Joi.number().integer().min(0).max(365).default(14),
  /** Days after a payment during which buyers can ask for a refund (0: never) */
  // At most EARNINGS_HOLD_DAYS: instructors are never paid before it ends
  REFUND_REQUEST_DAYS: Joi.number()
    .integer()
    .min(0)
    .max(Joi.ref('EARNINGS_HOLD_DAYS'))
    .default(14),
  // Smallest payout an instructor can request (in the payout currency)
  PAYOUT_MINIMUM: Joi.number().min(0).default(100),
  // No payout request for this long after the payout destination changed
  PAYOUT_ACCOUNT_COOLDOWN_HOURS: Joi.number().min(0).max(720).default(24),
  // Only orders paid from this date enter the earnings ledger (existing
  // platforms: the date instructors were last settled by hand). Empty = all.
  EARNINGS_LEDGER_SINCE: Joi.date().iso().allow('').optional(),

  // Live sessions: Jitsi rooms (default provider without Zoom keys)
  JITSI_BASE_URL: Joi.string()
    .uri({ scheme: ['https'] })
    .default('https://meet.jit.si'),
  // Zoom Server-to-Server OAuth app (all three, or none)
  ZOOM_ACCOUNT_ID: Joi.string().allow('').default(''),
  ZOOM_CLIENT_ID: Joi.string().allow('').default(''),
  ZOOM_CLIENT_SECRET: Joi.string().allow('').default(''),
  // Host of the meetings: "me" (the app's creator), a user id or an email
  ZOOM_USER_ID: Joi.string().allow('').default('me'),

  // Push notifications: a Firebase service account (all three, or none)
  FCM_PROJECT_ID: Joi.string().allow('').default(''),
  FCM_CLIENT_EMAIL: Joi.string().allow('').default(''),
  // The PEM key; "\n" sequences are accepted (one-line .env values)
  FCM_PRIVATE_KEY: Joi.string().allow('').default(''),

  // OAuth
  GOOGLE_CLIENT_ID: Joi.string().allow('').default(''),

  // First admin, used by `npm run seed:admin`
  ADMIN_EMAIL: Joi.string().email().allow(''),
  ADMIN_PASSWORD: Joi.string().min(8).allow(''),
  ADMIN_NAME: Joi.string().allow(''),
}).custom((env, helpers) => {
  if (env.NODE_ENV === 'production' && !env.SMTP_HOST) {
    return helpers.message({ custom: 'SMTP_HOST is required in production' });
  }
  const zoomKeys = [
    env.ZOOM_ACCOUNT_ID,
    env.ZOOM_CLIENT_ID,
    env.ZOOM_CLIENT_SECRET,
  ].filter(Boolean).length;
  const fcmKeys = [
    env.FCM_PROJECT_ID,
    env.FCM_CLIENT_EMAIL,
    env.FCM_PRIVATE_KEY,
  ].filter(Boolean).length;
  if (fcmKeys > 0 && fcmKeys < 3) {
    return helpers.message({
      custom:
        'FCM_PROJECT_ID, FCM_CLIENT_EMAIL and FCM_PRIVATE_KEY must be set together',
    });
  }
  if (zoomKeys > 0 && zoomKeys < 3) {
    return helpers.message({
      custom:
        'ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID and ZOOM_CLIENT_SECRET must be set together',
    });
  }
  return env;
});
