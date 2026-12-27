# Changelog

## Phase 11 — Account, refunds, cart, discovery, gifts

### Breaking changes
- **`PATCH /auth/change-password` requires `currentPassword`.** Accounts created with Google or GitHub that never had a password set their first one with `POST /auth/forgot-password` (the emailed code proves the account is theirs): a stolen session could otherwise add a password and keep a way in.
- `GET /orders/:id` adds `refund` and `gift`; `GET /orders/me` adds `refundRequestStatus`; course pages add `promo`; reviews carry `instructorReply`. Clients that validate response shapes strictly need updating.
- `REFUND_REQUEST_DAYS` (default 14) must not exceed `EARNINGS_HOLD_DAYS`; the app refuses to start otherwise.

### Account
- **Change email:** `POST /auth/change-email { newEmail, password, code? }` → a code to the new address → `POST /auth/change-email/confirm { code }`; the old address is warned, pending reset codes stop working, other sessions end. `GET` / `DELETE /auth/change-email`. Admins: `PATCH /users/:id/email { email, reason }` for lost mailboxes (audited; not on admin accounts).
- **My data:** `GET /users/me/export` (JSON, without secrets; 3 an hour, audited).

### Buying
- **Refund requests:** buyers ask within `REFUND_REQUEST_DAYS` of paying (`POST /orders/:id/refund-request`), with a `blockedBy` code on the order when they can't; admins approve (the normal refund) or decline with a note (emailed). Flag `refund_requests`.
- **Cart on the server:** `/cart` (same on every device, availability per item, priced like a quote, `merge` after login, bought items leave it).
- **Gifts:** checkout with `gift { recipientEmail, recipientName?, message? }`; the recipient gets a code and redeems it with any account (`/gifts/preview`, `/gifts/redeem`); `GET /gifts/sent`, resend with a new code; a refund revokes the code or takes back what the gift gave. Flag `gifts`.
- A refunded purchase of a course held through the subscription goes back to the subscription (with its progress) instead of disappearing.

### Discovery
- **`GET /home`:** banners and featured courses chosen by admins (`/admin/banners`, `PUT /admin/featured-courses`, `GET /admin/home`), popular, new and top-rated courses, categories; cached per language.
- **Promo video:** `promoLessonId` (a free-preview video lesson) → `promo` on the course page.
- **Related courses:** `GET /courses/:idOrSlug/related` (taken together by 3+ students, then the category's popular ones).
- **Instructor replies to reviews:** `PUT` / `DELETE /reviews/:id/reply`; `?unreplied=true`.

### Apps
- `GET /app/config`: support contacts, legal pages, refund window, oldest app versions allowed and store links.
- Admin dashboard: `refundRequestsPending`, `ordersNeedingAttention`.

### Operations
- `npm run env:init` creates `.env` from `.env.example` and generates the secrets (any OS). Fixed: an empty `REFRESH_COOKIE_SECURE` (as in `.env.example`) stopped the app from starting; a unit test now checks `.env.example` against the validation.
- New environment variables (all optional): `REFUND_REQUEST_DAYS`, `SUPPORT_EMAIL`, `SUPPORT_WHATSAPP`, `SUPPORT_PHONE`, `SUPPORT_URL`, `TERMS_URL`, `PRIVACY_URL`, `REFUND_POLICY_URL`, `MIN_APP_VERSION_IOS`, `MIN_APP_VERSION_ANDROID`, `APP_STORE_URL`, `PLAY_STORE_URL`.
- New feature flags: `gifts`, `refund_requests` (on by default).
- Migrations: `EmailChange`, `RefundRequests`, `CartAndReviewReplies`, `HomeAndPromo`, `Gifts`, `ReviewFixesPhase11`.

## Phase 10 — Notes, announcements, notification settings, ready for launch

No breaking changes: every new setting defaults to what the API did before.

### Learning
- **Personal lesson notes** (the "Notes" tab of the player): `GET` / `POST /lessons/:lessonId/notes { body, positionSeconds? }`, `GET /courses/:courseId/notes?search=` (curriculum order, with the lesson), `PATCH` / `DELETE /notes/:id`. Private to their author; video notes are pinned to a moment of the video; 200 per lesson; readable even after access to the course ends.
- **Course announcements:** `POST /courses/:courseId/announcements { title, body }` (course instructor or admin, published or archived courses, 3 per course a day, deleted ones included) notifies every student who can open the course in-app and by push (`type: announcement`) and sends `announcement:new` to the course room; `GET /courses/:courseId/announcements` for its students, instructor and admins; `PATCH` / `DELETE /announcements/:id`.

### Notifications
- **Settings:** `GET` / `PATCH /notifications/settings` — pushes by category (`courses`, `purchases`, `earnings`, `admin`) and optional emails (`courses`: live session reminders, certificate ready, course approved / needs changes; `purchases`: subscription ending). All on by default. The inbox and the socket always get everything; security and money emails are always sent.

### Performance (found by the new load test)
- The notification inbox is indexed by `(userId, createdAt)`: with 20,000 notifications, 151 → 239 req/s.
- "My learning" pages with `OFFSET` / `LIMIT` instead of TypeORM's extra `DISTINCT` query: 124 → 141 req/s.
- A signed-in student's course page reuses the cached public page and adds only what depends on them (enrollment, wishlist, unlocked lessons): 200 → 288 req/s. Owners, admins and pages the public can't see are still computed in full.

### Operations
- **Load test:** `npm run load-test` (autocannon) with `ops/load/bulk-data.sql` for realistic volumes; method and results in [docs/LOAD_TEST.md](docs/LOAD_TEST.md).
- **Go-live checklist:** [docs/GO_LIVE.md](docs/GO_LIVE.md) — server, SMTP, Paymob, Stripe, Cloudinary, Firebase, Zoom, Google / GitHub and monitoring, each tried once with sandbox accounts before real users.
- Migrations: `LessonNotes`, `CourseAnnouncements`, `NotificationSettings`, `InboxIndex`, `AnnouncementSoftDelete`. No new environment variables.

## Phase 9 — Backend complete for the apps

Everything the web and mobile screens need, each screen in one call, plus the fixes found on the way.

### Breaking changes
- **`POST /auth/logout` signs out this device only.** `POST /auth/logout-all` signs out every device (the old behaviour). Tokens issued before the upgrade (no session id inside) still log out everywhere.
- **Instructors creating a coupon without `courseId`** now get a coupon for **all of their courses** (`teacherId` set) instead of `400`. A fixed amount needs all their courses in one currency.
- **`hlsUrl` is `null` while `hlsStatus` is `processing`** (videos uploaded from now on): play `videoUrl` (MP4) until Cloudinary has prepared the HLS rendition.
- Direct video upload `fields` include `notification_url` (part of the signature): post every field exactly as given.
- `JWT_REFRESH_SECRET` must differ from `JWT_ACCESS_SECRET` (the app refuses to start otherwise).
- The `DeviceSessions` migration drops `users.refreshTokenHash` after copying it into `auth_sessions`: stop instances of the previous version before migrating (a rolling deploy would sign their users out), and rolling the migration back signs everyone out.

### Accounts & devices
- **One session per signed-in device** (`auth_sessions`): the phone and the web app stay signed in side by side (signing in on one used to sign the other out within 15 minutes). `GET /auth/sessions` (device name from `X-Device-Name`, user agent, IP, last use, `current`), `DELETE /auth/sessions/:id`, `POST /auth/logout-all`. Ending a session stops its access and refresh tokens, its socket and its pushes at once. A replayed refresh token signs its own device out; the same token again within 30 s (a second tab, a retry) just gets `401`.
- **Profile pictures:** `POST` / `DELETE /users/me/avatar`; `avatar` and face-cropped `avatarVariants` wherever a user appears.
- **Push notifications** through Firebase Cloud Messaging (HTTP v1, service account `FCM_*`): every in-app notification also goes to the recipient's phones in their language, with its **deep-link `data`** (also on in-app notifications). `POST` / `DELETE /notifications/devices`; tokens FCM reports as gone are dropped.
- Google / GitHub sign-up takes `role: instructor` for a new account.

### Selling
- **PDF receipts:** `GET /orders/:id/receipt` in English or Arabic (right-to-left), dates in `?tz=`, seller details from `RECEIPT_ISSUER`, refunded orders marked.
- **Sale prices:** `compareAtPrice` on courses (the usual price, struck through by the apps).
- **Instructor coupons for all their courses** (see breaking changes); coupons listed per course include them.
- Earnings balances add `subscriptionShares` and `affiliateCommissionsOnSales`.
- `GET /affiliates/program` (public): commission rate, attribution window, hold period, payout minimum.

### Screens in one call
- Instructors: `GET /courses/:id/publishing-checklist` (every rule, with the lesson to fix); unanswered questions in the analytics overview and `?unanswered=` on course questions; reviewers see a student's other versions of an assignment (`?studentId=` filter).
- Students: "My learning" tabs `?status=in_progress|completed` with `lastLesson`, `certificate` and `accessPaused`; curriculum badges (best quiz result, latest assignment status) in course progress; reviews with the star `distribution` and `mine`; live sessions calendar (`from` / `to`, `includeCancelled`); authors edit their answers (`PATCH /answers/:id`).
- Admins: orders with their buyer, filters (`userId`, `provider`, `needsAttention`, `refundPending`) and search (reference, email, name); orders needing attention are recorded (`attentionReason`, `attentionAt`, several reasons kept, never shown to the buyer) and resolved (`POST /orders/:id/attention/resolve`, or by a refund), wrong-amount payments included; plans with subscribers and `sold`; categories with course counts; deleted courses with their instructor and `purgeAt`; deleted accounts open in `GET /users/:id`; feature flag testers by name; payouts with `sources` and `blockedReason`; moderation queue by item (`GET /admin/reports/items`); review queue `sort=submitted`.
- Lesson videos: `hlsStatus` from Cloudinary's signed notification (`POST /uploads/cloudinary/notifications`), with a periodic check when notifications can't arrive.

### Fixes
- Arabic names or titles with diacritics (e.g. "مُحمّد", "شكرًا") crashed certificate PDFs (a fontkit bug with the font's mark anchors): such text is drawn without the diacritics.
- `?lang=` was refused (`400`) on every endpoint with query parameters; it is accepted everywhere.
- Errors of PDF endpoints were sent as `application/pdf`; they are JSON.
- `GET /health` checks the heap against `HEALTH_MAX_HEAP_MB` (default 1024, `0` = off).
- Review fixes: FCM errors handled per code (no token re-minting on push setup errors, one OAuth request for concurrent sends); malformed Cloudinary signatures answer `401`; refresh tokens can never pass as access tokens; evicted and expired sessions close their sockets; stable paging on live sessions and reported items; the review average is rounded like the course rating.

### Operations
- New environment variables: `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`, `RECEIPT_ISSUER`, `HEALTH_MAX_HEAP_MB`.
- New jobs: `notifications.push`, `auth.purge-sessions` (6 h), `lessons.check-hls` (10 min).
- Migrations: `Avatars`, `PushNotifications`, `OrderAttention`, `DeviceSessions`, `SalesCouponsVideoStatus`, `ReviewFixesPhase9`.

## Phase 8 — Growth features

### Languages
- Every user-facing message is available in **English and Arabic**: errors (class-validator messages included, field names kept), success messages, in-app notifications and emails (right-to-left templates). The language comes from `?lang=`, `Accept-Language`, then the user's saved `locale` (`PATCH /users/me { locale }`, or at registration). Responses carry `Content-Language`.
- Notifications are stored in English and translated when read, so switching language translates the history; pushes and emails use the recipient's language.
- A unit test extracts every message from the code (TypeScript compiler API) and fails when one has no Arabic translation in `src/common/i18n/catalog.ar.ts`.

### Security
- **Two-factor authentication** (RFC 6238 TOTP, any authenticator app): setup with a QR code, 10 single-use recovery codes, a second login step for password and Google/GitHub logins, replay protection, 15-minute lock after 5 wrong codes, secrets encrypted with AES-256-GCM (`TWO_FACTOR_ENCRYPTION_KEY`). Roles in `TWO_FACTOR_REQUIRED_ROLES` (production default: `admin`) must turn it on before using the API (`403 TWO_FACTOR_SETUP_REQUIRED`).
- **httpOnly refresh cookie** (`lms_refresh`, scoped to `/api/v1/auth`): set on every token response; `X-Auth-Mode: cookie` keeps the refresh token out of the body; cookie refresh only from the app's own origins. Mobile apps keep the body token.
- **Idempotency keys** on checkout, refunds, payouts, coupons, enrollments, quiz attempts, reviews, reports, Q&A, subscription checkout and live sessions: a retry with the same `Idempotency-Key` replays the first response (`Idempotent-Replayed: true`); `422` for a different body, `409` while running; kept 24 h.

### Selling
- **Bundles** of an instructor's courses at a lower price, split across the courses into normal order items (refunds, earnings and access unchanged). Courses the buyer owns are left out and the price shrinks in proportion.
- **Subscriptions:** plans (monthly / yearly) paid through any provider as prepaid, stacking periods; instructors include courses; access pauses when the subscription ends and returns on renewal; renewal reminder 3 days before the end. Instructors are paid `SUBSCRIPTION_INSTRUCTOR_SHARE_PERCENT` of each finished period, shared by the lessons subscribers worked on.
- **Affiliate program:** referral codes and links, click stats, a commission per referred course (`AFFILIATE_COMMISSION_PERCENT` or a per-affiliate rate) taken before the instructor / platform split, held and reversed like sales, withdrawn with the normal payouts. No commission on one's own purchases or own courses, subscriptions or free items; suspended affiliates earn nothing.

### Teaching & learning
- **Live sessions** on Zoom (Server-to-Server OAuth, meetings kept in sync), automatic Jitsi rooms or a pasted link. The join link is only handed out to participants from 15 minutes before the start; attendance is recorded; students hear about new, moved and cancelled sessions and get a reminder an hour before (in-app, email, socket).
- **Assignment lessons:** students hand in text, a link or a private file; one version in review at a time; instructors approve (completing the lesson) or ask for changes with feedback; review queue across courses.
- **Instructor analytics:** per-course funnel, lesson-by-lesson completion and drop-off, quiz pass rates and hardest questions, assignment and live attendance figures, 12-month trend, reviews; overview of all courses. Cached 5 minutes.

### Operations
- **Feature flags** for bundles, subscriptions, live sessions, assignments, affiliates and analytics: on/off, per role, percentage rollout or named testers, changed at runtime by admins (audited, cached, invalidated everywhere). A feature that is off answers `404`.
- New recurring jobs: subscription reminders and instructor shares, live session reminders, idempotency key and affiliate click cleanup.
- New environment variables (see `.env.example`): `TWO_FACTOR_*`, `REFRESH_COOKIE_*`, `SUBSCRIPTION_INSTRUCTOR_SHARE_PERCENT`, `AFFILIATE_*`, `JITSI_BASE_URL`, `ZOOM_*`, `MAX_SUBMISSION_SIZE_MB`.
- Migrations: `FeatureFlags`, `UserLocale`, `TwoFactorAuth`, `IdempotencyKeys`, `BundlesAndSubscriptions`, `LiveSessions`, `Assignments`, `Affiliates`, `ReviewFixes`.

### Fixes from the independent review
Three reviewers (security, money, learning features) and a verification pass. Everything below has a test.
- **Security:** a crafted field name could block the event loop for minutes in Arabic (regex backtracking in the translator) — templates are now matched in linear time and long messages skipped. 2FA: parallel guesses could exceed the 5-code limit and the counter could overflow — attempts are now reserved atomically. 2FA setup and enable need the password (accounts without one set it first), so a stolen access token can't take over the account; admins can reset a lost 2FA. A cookie-authenticated refresh no longer returns the token in the body; other sites' requests never get the cookie (login CSRF); logout works with the cookie alone. Required-role 2FA is enforced on WebSockets. Idempotency keys stuck by a crash can be reused; a request that succeeded never runs twice.
- **Money:** bundles are split by the prices saved with the bundle (an instructor raising a price can't take a bigger share) and are off sale while they would cost more than their courses. Starting a payout deducts refunded commissions and subscription shares too; a suspended affiliate's payouts wait. Subscription shares come from lessons recorded per period as they happen, shared in one transaction; missed payment/refund events are reconciled hourly; plans are frozen once ordered; `EARNINGS_LEDGER_SINCE` applies to subscriptions. Dashboards count subscriptions correctly.
- **Learning:** courses with assignment lessons stay completable when the feature is off for the student or their instructor; an approval isn't the student's activity; analytics live figures cover every session and attendance rates stay within 100%; `?refresh=true` updates the cache; "my sessions" shows the instructor as host; cancel/edit races can't leak Zoom meetings; purged courses' Zoom meetings are deleted; private file links on Cloudinary expire after 15 minutes.
- **Tests:** e2e suites wait for queued jobs, so they pass the same with the app on Redis.

### Breaking changes
- **Deploy:** production now requires `TWO_FACTOR_ENCRYPTION_KEY` (32+ characters), and admins must set up 2FA on their next request (set `TWO_FACTOR_REQUIRED_ROLES=` to opt out).
- **Login** can answer `{ twoFactorRequired: true, challengeToken }` instead of tokens (users with 2FA); clients must call `POST /auth/2fa/verify`.
- **Arabic by default for Arabic browsers:** requests with `Accept-Language: ar` now get Arabic messages. Clients that compare error texts should use the `code` field where present, or send `?lang=en`.
- **Earnings:** `gross` on `sale` rows is now the price minus any affiliate commission; new ledger types `subscription`, `subscription_refund`, `affiliate`, `affiliate_refund`; `/earnings/me` and `/payouts` are open to every role (they were instructor-only).
- **Orders:** `POST /orders/quote|checkout` accept `bundleIds` (so `courseIds` is optional); quotes gain `bundles`; order items gain `kind`, `bundleId`, `planId`. The internal `OrderEvent` items gain `kind`, `bundleId`, `planId`, `affiliateId`, `affiliateCommission`.
- **Lessons:** new type `assignment`; the lesson payload gains `assignment`. Enrollments gain `viaSubscription`; the course `viewer` gains `viaSubscription` and `subscriptionExpired`.
- **Dashboards:** instructor and admin revenue rows gain `affiliateCommissions` (net and platform fee are computed after it).

## Phase 7 — Platform completeness

### Structure & architecture
- Consistent feature folders: `src/modules/<feature>/` (kebab-case, `entities/`, `dto/`, `*.listener.ts`) for business features and `src/infra/` for technical services (redis, jobs, cache, mail, metrics, health).
- `docs/ARCHITECTURE.md`: system and module diagrams, request and payment sequences, where each SOLID principle and design pattern is applied, and why the code doesn't use full "Clean Architecture" layers.

### Soft delete, seeders
- Users and courses are soft deleted (`deletedAt`); history (orders, earnings, reviews, audit) stays intact.
  - `DELETE /users/me { password }` closes one's own account. Admins list deleted users with `GET /users?deleted=true` and recover them with `POST /users/:id/recover`; recovery is refused if the email was taken since. A deleted account's email can be registered again (partial unique index).
  - Deleted courses: `GET /admin/deleted-courses`, `POST /admin/deleted-courses/:id/recover`. They are purged for good, with their files, after `COURSE_PURGE_DAYS` (daily job).
- `npm run seed:demo`: categories, instructors, students, published courses with quizzes, enrollments, progress and reviews, created through the real services. It is idempotent and refuses to run in production without `--force`.

### Performance
- Read-through cache (Redis or memory) for the public catalog, course pages, categories and instructor profiles. It is invalidated by version on any change, including raw-SQL counters, via a TypeORM subscriber. Configured with `CACHE_ENABLED` and `CACHE_TTL_SECONDS`.
- Images: uploads are capped at 2000 px with automatic quality. Courses expose `thumbnailVariants` (small, medium, large; `f_auto,q_auto`, smart crop).

### Real-time (Socket.IO)
- `/realtime` namespace authenticated with the access token.
  - A private room per user: `notification:new` with the unread count, `order:updated`, `payout:updated`.
  - Course rooms for participants: `question:new`, `answer:new`, `lesson:new`.
- Redis adapter: events reach clients on every instance. A Redis outage is logged and never crashes the process; events still reach local clients.
- Connections close when their access token expires (`session:expired`), and on every instance at once when the user's sessions end: logout, password change or reset, refresh-token reuse, suspension, deletion, role change. Students leave a course room when their enrollment ends.
- Notifications are queued (`notifications.deliver`, batches of 500, retries) and pushed live, including the ones admins send by hand.

### Payments
- **Stripe** Checkout gateway. Webhook signature verified on the raw body; handles `checkout.session.completed`, `async_payment_succeeded`, `async_payment_failed`, `checkout.session.expired` and `charge.refunded` (partial refunds are flagged). Refunds go through the Stripe API.
- **Several providers at once:** `PAYMENT_PROVIDER=paymob,stripe` (the first is the default). `POST /orders/checkout { provider }` lets the buyer choose; `GET /payments/providers` lists them. Refunds always use the order's own provider.

### Storage
- `STORAGE_DRIVER=s3`: images and documents in AWS S3 or any S3-compatible store (R2, MinIO, Spaces). Lesson attachments are private, served through 15-minute signed links. Videos stay on Cloudinary.

### Monitoring
- Sentry (`SENTRY_DSN`): unexpected errors from HTTP and WebSocket handlers with request id, route and user; release = `APP_VERSION`.
- Prometheus metrics at `/api/v1/metrics` (optional `METRICS_TOKEN`): HTTP latency by route pattern, orders, revenue, refunds, payouts, job queue depth, cache hits, process stats.
- Grafana dashboard and Prometheus alert rules in `ops/monitoring/` (compose profile `monitoring`).

### DevOps
- Nginx reverse proxy (`ops/nginx/`, compose profile `proxy`): edge rate limits, WebSocket upgrade, streaming uploads, `/metrics` blocked, HTTPS template.
- Compose profile `s3` (MinIO with the bucket and public prefixes). The API image is configurable with `IMAGE`.
- CD workflow: image published to GHCR on `main` and version tags, optional deploy over SSH.
- CI adds integration tests (Redis, S3 through moto), coverage, and a check that the generated docs are up to date.

### Documentation
- `npm run docs:generate` writes `docs/openapi.json`, a Postman collection and environment (the login request stores the tokens), and `docs/ER.md` (Mermaid ER diagram from the entities). The output is deterministic, so CI can diff it.

### Testing
- New integration suite (`npm run test:integration`): BullMQ jobs, the cache across instances, the Socket.IO Redis adapter across instances and during an outage, the S3 driver, and every migration up and down with an empty schema diff.
- New e2e suite `operations`: soft delete, cache invalidation, image variants, real-time (auth, rooms, live pushes, expiry, revocation), Stripe checkout, webhooks and refunds, metrics.

### Fixes from the independent review
- **Stripe amounts per currency:** zero-decimal currencies (JPY, KRW, XOF…) are sent in whole units (ISK and UGX ×100 without fractions), and three-decimal ones (KWD, BHD, JOD, OMR, TND) are refused for Stripe at checkout (`400`). Before this fix, a 1000 JPY course would have been charged ¥100,000. The webhook check sums the lines the same way. Refunds are full refunds computed by Stripe. Checkout pages expire after an hour (30 minutes is Stripe's minimum).
- **No more process crashes:** an error while a socket connects (for example a database blip) is handled, and so are failed Redis commands in the Socket.IO adapter (see "Real-time").
- **Soft-deleted courses and money:** refunds remove access even while the course is deleted. A payment completed after its course was deleted still enrolls the buyer and alerts the admins. Relations to a deleted course return `404` instead of `500`. Students can leave a deleted course.
- **Deleted instructors:** their published courses are archived and courses waiting for review go back to draft.
- **Notifications:** one statement stores a batch, so retries never duplicate rows, and deleted recipients are skipped. Unread counts take one query per batch instead of one per recipient. Live pushes never fail the job.
- **Cache:** invalidation waits for the transaction to commit. Instructor profile, role and deletion changes invalidate the catalog.
- **S3:** download links work for Arabic (non-Latin) file names (`filename*`, RFC 5987). A new `S3_PUBLIC_ENDPOINT` signs links for the host browsers use (MinIO behind Docker).
- **Demo seeder:** a forced or production run requires a `DEMO_PASSWORD` of 12+ characters.
- **Ops:**
  - The API port is published on `127.0.0.1` by default (`API_BIND`).
  - `ops/compose.scale.yml` runs several replicas behind Nginx; the replica count lives in `.env` (`COMPOSE_FILE`, `API_REPLICAS`), so deploys keep it. Nginx 1.28 re-resolves the replicas at runtime, so recreated containers need no reload. Socket.IO is pinned per client, and Prometheus discovers every replica.
  - The failed-jobs alert counts jobs that used all their retries (new `lms_jobs_failed_total{job}`), so it keeps firing during a long SMTP outage.
  - CD deploys the exact sha-tagged build, handles the default `DEPLOY_PATH` and lowercases image names.

### Breaking changes
- **Import paths:** every module moved (`src/modules/<feature>/…`, `src/infra/…`).
- `PAYMENT_GATEWAY` (single gateway) is replaced by the `PAYMENT_GATEWAYS` registry (`get(provider)`, `default`, `enabled`).
- Deleting a user or a course is now a soft delete. Code that expects the row to be gone must use `withDeleted` or the purge job. `UploadService.listLessonResources()` is now async (it signs S3 links).
- Migration `PlatformCompleteness` adds `users.deletedAt`, `courses.deletedAt`, the partial unique index on active users' emails (replacing the plain unique index), and `stripe` in `orders_provider_enum`.
- `AuthService` takes an `EventEmitter2` (emits `sessions.revoked`); `UsersService` takes `CacheService` and emits `user.deleted`.
- `PaymentGateway.refund(order)` refunds the whole order (the amount argument is gone); gateways may implement `supportsCurrency()`.
- The API port in `docker-compose.yml` binds to `127.0.0.1` unless `API_BIND` says otherwise.

## Phase 6 — Marketplace

### Earnings ledger
- Every sold course adds a `sale` row for its instructor: the price paid after coupons, minus `PLATFORM_FEE_PERCENT`, which is recorded on the row. It becomes payable after `EARNINGS_HOLD_DAYS` (the refund window, default 14).
- A refund adds the matching negative `refund` row. If the sale is still on hold, both rows stay pending together; otherwise the amount is deducted right away, even after a payout.
- The ledger is idempotent (unique per order item and type), fed by the order events and reconciled hourly from the orders table. Paid orders from earlier versions are backfilled by the first reconcile run.
- `GET /earnings/me` returns balances per currency (pending, available, in payout, paid out, gross sales, refunds, platform fees). `GET /earnings/me/entries` returns the rows. The instructor dashboard now includes the balance.

### Payouts
- **Payout details** (`PUT /payouts/account`): bank transfer (IBAN or account number, plus the bank), InstaPay, or mobile wallet. Each method's format is validated, and every change is emailed to the instructor and audited without the account number.
- **Requests** (`POST /payouts`):
  - A request takes the whole available balance of one currency, at least `PAYOUT_MINIMUM`.
  - Only one open request is allowed per currency, enforced by a transaction, an advisory lock and a partial unique index.
  - The destination is frozen on the payout. Requests are refused for `PAYOUT_ACCOUNT_COOLDOWN_HOURS` after the destination changed.
  - Sales whose refund is pending at the provider stay on hold.
- **Admin:**
  - Queue (`GET /admin/payouts`, shows suspended instructors) and payout detail with the earnings it covers.
  - `start` takes the payout: refunds since the request are deducted, the amount is frozen, the instructor can no longer cancel; a payout with nothing left is rejected automatically.
  - `pay { reference }` (from processing only) notifies and emails the instructor.
  - `reject { reason }` releases the earnings, then notifies and emails the instructor.
  - All three are audited. Nobody can process their own payout; suspended instructors' payouts wait. Instructors can cancel a request nobody has started.
- `EARNINGS_LEDGER_SINCE` keeps orders settled before the ledger existed out of it.
- The admin dashboard shows the payouts to process.

### Reports & moderation
- `POST /reports`: report a course, review, question, answer or user. A user can report an item only once and never their own content, and drafts can't be reported. Admins get one alert per reported item.
- `GET /admin/reports`: the moderation queue, with a preview of each reported item.
- `POST /admin/reports/:id/resolve { action }` closes every open report on the item:
  - `dismiss`: no violation.
  - `remove_content`: deletes the review, question or answer, or takes the course down (`courses.takenDownAt`): out of the catalog, enrolled students keep access, and only an admin can restore it.
  - `suspend_user`: suspends the author recorded on the report, so deleting the content is no escape.
  Reports snapshot the author and an excerpt of the item. After a dismissal, re-reporting the same item is refused for a week. Reporters are thanked in-app. The admin dashboard shows the open reports.

### Account suspension
- `POST /users/:id/suspend { reason }` / `unsuspend` (admin, audited).
- A suspended account loses every session immediately, can't log in (password, Google or GitHub) or refresh tokens, and is emailed the reason.
- Admins can't be suspended. `GET /users?suspended=true` lists suspended accounts.

### Also
- In-process recurring jobs (no Redis) now run once shortly after start, like BullMQ schedulers.

### Breaking changes
- Migration `MarketplaceAndModeration` adds the `earnings`, `payouts`, `payout_accounts` and `reports` tables, `users.suspendedAt` / `suspensionReason`, and `courses.takenDownAt` / `takedownReason`.
- `OrderEvent` items carry `itemId`.

## Phase 5 — Production readiness

### Background jobs (Redis + BullMQ)
- New `JobsService` with two drivers. With `REDIS_URL`, jobs are stored in Redis and run by a BullMQ worker with retries and exponential backoff; recurring jobs run on one instance only. Without Redis, jobs run inline (development, tests).
- Resilient to Redis outages: enqueueing falls back to inline work instead of hanging, the app starts without Redis, and shutdown never waits more than a few seconds.
- `JOBS_WORKER_ENABLED` / `JOBS_SCHEDULER_ENABLED` let web and worker processes be split when scaling.
- **Rate limits in Redis:** throttling counters are shared by every API instance, with an in-memory fallback during an outage.
- `GET /health` reports Redis when it is configured; an outage shows as `degraded` without failing the probe. `docker-compose.yml` adds Redis (AOF persistence, `noeviction`); CI runs a Redis service.

### Transactional emails
- Emails are queued (with Redis the request never waits for SMTP) and retried for ~40 minutes on failure. Sent email jobs are removed from Redis at once (they can contain reset codes), and failed ones after an hour. SMTP has explicit timeouts.
- New emails: purchase **receipt** (items, discounts, coupon, total, payment method), **refund** notice, **certificate ready** with the PDF link, and **course approved / needs changes** for instructors (the reviewer's feedback is HTML-escaped).

### Refunds
- `POST /orders/:id/refund` now **refunds through Paymob's refund API** (the order's paying transaction) before removing access; `{ reason }` is stored on the order along with the provider's refund id.
- Refunds Paymob accepts but hasn't settled yet leave the order paid with `refundPending: true`; a second API refund is refused until it is confirmed.
- `{ "manual": true }` only records a refund made outside the API (or for an order from a gateway no longer configured).
- Callbacks for refunds and voids made in the **Paymob dashboard**:
  - A signed `is_voided` refunds the order.
  - `is_refunded` is confirmed with Paymob's transaction inquiry when `PAYMOB_API_KEY` is set, because the refunded amount isn't covered by the HMAC. Otherwise the admins are asked to check.
  - Partial refunds are left alone and flagged, and refund/void child transactions are ignored.
- Admin refunds and callbacks share a per-order lock, so they never interleave.
- Removing access skips courses the buyer paid for in another order, and it is retryable (`accessRevokedAt`).
- Duplicate payments for the same course are flagged to the admins ("Order needs attention").

### Direct video uploads
- `POST /lessons/:id/video/upload-url` returns signed Cloudinary parameters so the browser uploads straight to Cloudinary (authenticated delivery + HLS), and `PUT /lessons/:id/video { publicId }` attaches it after checking that it exists, belongs to this lesson and respects `MAX_VIDEO_SIZE_MB`. Large videos no longer go through the API.
- The signature covers `overwrite: false` and the allowed video formats. An hourly job deletes direct uploads that were never attached.

### Audit log
- `@Audit()` decorator + interceptor record successful sensitive actions (actor, role, target, selected body fields, IP, request id) in `audit_logs`. It covers role changes and user deletion, course review decisions and admin archive/restore/delete, refunds, coupons, categories, manual notifications, and admin moderation of reviews and Q&A.
- `GET /admin/audit-logs` filters by action or action prefix, actor, target and date range.

### Maintenance
- Pending orders not paid within 24 hours are closed every 15 minutes (a late payment still completes them).

### Breaking changes
- `POST /orders/:id/refund` now moves money through the payment provider by default. Send `{ "manual": true }` to keep the old behaviour (record only).
- `OrderEvent` payloads carry `subtotal`, `discount`, `couponCode`, `provider`, `paidAt` and each item's `price`.
- Migration `RefundsAndAudit` adds `orders.refundReason`, `orders.providerRefundId`, `orders.accessRevokedAt` (backfilled for refunded orders) and the `audit_logs` table.

## Phase 4 — Features

### Commerce
- **Pricing & checkout:** carts of one or more paid courses are priced in integer piasters (no floating-point drift). `POST /orders/quote` previews the price; `POST /orders/checkout` freezes it into an order.
- **Coupons:** percentage or fixed amount. Instructors create them for their own courses; admins can also create site-wide ones. Supports expiry, a redemption limit and one use per student. Fixed amounts are spread proportionally across the cart and never make the total negative. A 100% coupon completes the order with no payment.
- **Paymob (Egypt):**
  - Checkout uses the Intention API and Unified Checkout.
  - The webhook is verified with HMAC-SHA512 (constant time) and matched by the *signed* Paymob order id.
  - Amount and currency are checked, and a transaction id can pay only one order (unique index).
  - Fulfilment is idempotent and retryable: paying a cancelled order still grants access.
- **Pluggable gateways:** `PAYMENT_PROVIDER=paymob|fake|disabled`. The fake gateway gives development a working purchase flow and is refused in production.
- **Race safety:**
  - Checkouts of the same user are serialised with a Postgres advisory lock.
  - Superseded pending orders are cancelled automatically.
  - Coupon uses for free orders are reserved atomically.
  - Enrollment creation tolerates concurrent grants.
- **Order management:** order history, cancelling pending orders, admin refunds (which remove access), and sale/payment/refund notifications.
- **Wishlist:** idempotent; a course is removed automatically once the student enrolls; the course page shows `viewer.inWishlist`.

### Learning
- **Quizzes:** a new `quiz` lesson type with single and multiple-answer questions, a passing score and unlimited (rate-limited) attempts.
  - The answer key is never sent before the student passes.
  - Passing completes the lesson; quiz lessons can't be marked complete any other way.
  - Submitting a course for review requires every quiz to have questions.
- **Certificates:** issued automatically when a course is completed.
  - Each has a public verification code (`LMS-XXXX-XXXX`) and a JSON verification endpoint that exposes no private data.
  - The A4 PDF uses the embedded Amiri font. Arabic and mixed Arabic/English names and titles are laid out correctly: bidi runs, fontkit shaping, mirrored brackets.
- **Course Q&A:** questions per course or lesson, instructor answers flagged, accepted answers, resolved/unresolved filter, moderation by the instructor, and notifications both ways. Only participants can read and post.

### Discovery & insight
- **Full-text search:** a Postgres `tsvector` generated column with a GIN index, weighted title > subtitle > description.
  - Prefix matching, relevance sort, and Arabic normalisation (hamza forms, ة/ه, ى/ي, diacritics) in both SQL and TypeScript.
  - Input is sanitised, so odd queries can never break the SQL.
- **Dashboards:**
  - Instructor: courses by status, students, weighted rating, gross and net revenue after `PLATFORM_FEE_PERCENT`, a per-course table, 12-month enrollment and revenue trends, and recent enrollments.
  - Admin: users, courses and the review queue, enrollments, orders, revenue, top courses and trends.
- **Public instructor profile** at `GET /instructors/:id`.

### Media
- **Protected video delivery:** lesson videos are uploaded as Cloudinary *authenticated* assets with an HLS rendition prepared in the background. The API returns signed `videoUrl` (MP4) and `hlsUrl` (HLS) per request, only to allowed viewers, and never exposes the stored URL or public id. Existing videos keep working as `upload` assets.

### Quality
- Migration `CommerceAndEngagement` includes an `lms_normalize()` SQL function, the GIN index and portable generated-column metadata. It was tested up/down on a database containing existing data.
- **135 tests:** 86 e2e + 49 unit (pricing math, Paymob HMAC, search normalisation, DTOs, auth, slugs…).
- An independent security review of payments and access control was run before release, and every finding was fixed and covered by tests. The most severe: webhook replay against another order, quiz lessons being completable without passing, and coupon limit races.

### Breaking changes
- `GET /lessons/:id` now returns signed `videoUrl`/`hlsUrl` and no longer returns `publicId`.
- `POST /lessons/:id/complete` answers `400` for quiz lessons until the quiz is passed.
- Paid courses are bought through `POST /orders/checkout` (self-enrollment still answers `402`).

## Phase 3 — Learning scenario

- **Course lifecycle** `draft → pending_review → published / rejected → archived` with an admin review queue (`submit`, `approve`, `reject { reason }`, `archive`, `restore`). Submission is validated (description, category, at least one lesson, every video lesson has a video, every article has content) and answers 422 with the list of problems. Owners can't edit while a course is under review.
- **Richer course model:** slug (unique, Arabic-friendly, lookup by id or slug), subtitle, level, language, price + currency, requirements, outcomes, review note, submitted/published dates.
- **Catalog filters & sorting:** level, language, free/paid, minimum rating, `sort=newest|popular|rating|price_asc|price_desc`; admins can browse by status.
- **Curriculum:** sections → lessons, one-call re-ordering (lessons can move between sections), empty-section-only deletion, curriculum outline with per-viewer `locked` flags.
- **Lesson types:** `video` and `article` (reading time estimated automatically); downloadable **resources** (PDF/images) per lesson.
- **Lesson page:** previous/next navigation, viewer progress, "continue learning" tracking.
- **Per-lesson progress** (`lesson_progress`): completion + video position. Course percentage is computed on the server and recomputed when lessons are added/removed; reaching 100% completes the enrollment (sticky).
- **Denormalised stats** on courses (rating, students, lessons, total duration), recomputed idempotently from the source tables.
- **Domain events** (`@nestjs/event-emitter`) drive stats and notifications (admins on submission, instructor on approval/rejection/new student/new review, students on new lessons and course completion).
- Archived courses stay available to enrolled students; owners can't delete a course that has students (admins can); every stored file of a deleted lesson/course is removed from Cloudinary.
- Upload limits now come from config through a configurable `UploadInterceptor`; uploads record their `purpose`.
- **Migration** `CurriculumAndLifecycle` carries existing data over (published flag → status, lessons into a default section, old progress onto enrollments, slugs and stats for existing courses) and has a working `down`.
- Tests: e2e split into suites with a shared harness (fake mail + fake storage, real DB): **51 e2e + 34 unit tests**.

### Breaking changes
- `isPublished` is replaced by `status`; publishing goes through `submit` + admin `approve`.
- Lessons are created under a section: `POST /sections/:sectionId/lessons`. `GET /courses/:courseId/lessons` → `GET /courses/:courseId/curriculum`.
- `PUT /progress` and `/progress/*` are replaced by `PUT /lessons/:id/progress`, `POST|DELETE /lessons/:id/complete`, `GET /courses/:courseId/progress`.
- Paid courses (`price > 0`) can't be self-enrolled (`402`) until checkout ships in Phase 4.

## Phase 2 — Structure & tooling

- **Swagger / OpenAPI** at `/docs` (JSON at `/docs/json`), generated from the DTOs and route comments by the Nest CLI plugin; bearer auth with persisted token. Off by default in production.
- **Validation moved to `class-validator`** with a global `ValidationPipe` (whitelist + forbid unknown fields + transform). Joi is now only used for env validation. Shared helpers: `@Trim()`, `@NormalizeEmail()`, `@ToBoolean()`, `@Match()`, `PaginationQueryDto`.
- **Unified error format** from one global filter: `{ statusCode, error, message, path, timestamp, requestId }` for HTTP, validation, DB, throttling, malformed JSON and unexpected errors (stack traces logged, never returned).
- **Structured logging** with `nestjs-pino`: JSON in production, pretty in development, request id per request (`X-Request-Id`), secrets redacted, health checks not logged.
- **Health check** with `@nestjs/terminus`: `GET /api/v1/health` (database ping + heap).
- `compression`, configurable `TRUST_PROXY` (correct client IP for rate limiting behind Nginx).
- **Docker:** multi-stage `Dockerfile` (non-root, healthcheck, no dev dependencies) + `docker-compose.yml` (Postgres + API, migrations on start). `migration:run:prod` / `seed:admin:prod` scripts for compiled code.
- **CI (GitHub Actions):** lint, build, unit tests, e2e tests on Postgres, migration drift check, `npm audit`.
- **Unit tests** (23): auth service (hashing, enumeration, refresh reuse, reset attempts), ownership rules, DTO validation. E2E suite extended to 42 scenarios.

### Breaking changes
- Health check moved from `GET /` to `GET /api/v1/health`.
- Validation messages now come from class-validator (same `message: string[]` shape).

## Phase 1 — Security & stability

Goal: make the API actually work end-to-end and safe to expose. Verified with 37 e2e tests on PostgreSQL.

### Critical fixes
- **Auth and Users routes were not registered** (`AuthController` / `UsersController` missing from their modules) — every `/auth/*` and `/users/*` call returned 404. Both are now wired.
- **Token leak:** `refreshToken`, `resetToken` and `activationToken` were returned inside every course/review response through eager `teacher`/`student` relations. Sensitive columns are now `select: false` + `@Exclude()`, stored as SHA-256 hashes, and relations expose only `id`/`userName`(/`bio`).
- `register` returned the activation token and `forget-password` returned the reset token in the response (anyone could reset anyone's password). Both are now emailed only.
- Almost every write endpoint was public. A global `JwtAuthGuard` + `RolesGuard` now protect everything by default; public routes are opt-in with `@Public()`.
- `studentId` / `teacherId` were taken from the request body (impersonation / IDOR). The acting user now always comes from the token, with ownership checks on courses, lessons, enrollments, reviews, progress and notifications.
- `JwtStrategy` read `payload.sub` while tokens carried `id` — authenticated routes always returned 401.
- Hardcoded DB credentials and `synchronize: true` replaced by validated env config and migrations.
- Lesson uploads rejected every video type and were capped at 5 MB. Videos (mp4/webm/mov/mkv) up to `MAX_VIDEO_SIZE_MB` are now accepted, streamed to disk (not RAM) and uploaded with chunking.
- `UploadService` uploaded every file to Cloudinary twice. Now once; assets are deleted from Cloudinary when a lesson/course is deleted or a video is replaced.
- Notifications were saved with `userId = NULL` (the relation was ignored), so users never saw them.

### Auth
- New flows: `resend-activation`, `refresh` (rotation + reuse detection), `change-password`.
- Logout / password change / reset / role change invalidate all existing access tokens (`tokenVersion`).
- 6-digit reset code, 10-minute expiry, burned after 5 wrong attempts.
- Login no longer reveals whether an email exists; constant-time comparison for unknown users.
- Stronger password rule (8+ chars, letter + number). Public registration can't create admins.
- Google login requires `email_verified`; GitHub login requires a verified primary email. OAuth login on an unverified password account drops that password (pre-account-hijacking protection).
- Real email templates (no copied branding), dry-run mode when SMTP isn't configured.
- `npm run seed:admin` to create the first admin.

### API behaviour
- Global prefix `/api/v1`; health check at `GET /`.
- DB errors mapped to 400/404/409 instead of 500 (duplicate enrollment, invalid UUID, ...). `ParseUUIDPipe` on every `:id`.
- Joi pipe now returns the validated value (type conversion for multipart/query, trimming, lowercasing emails) and rejects unknown fields.
- Pagination on every list endpoint; search/filter on courses and users.
- Courses: drafts hidden from the public, `GET /courses/mine`, admin-only teacher reassignment.
- Lessons: full CRUD, auto ordering, course outline with `locked` flags, access limited to free previews / enrolled students / owner / admin.
- Enrollments: self-enroll only in published courses, not in your own course; instructor can list their course's students.
- Progress: upsert for enrolled students only; 100% marks the enrollment completed.
- Reviews: enrolled students only, one per course, integer 1–5, rating summary (average/count).
- Notifications: `me`, `read`, `read-all`, delete — own notifications only; auto-generated on enrollment and review.

### Infrastructure
- `helmet`, CORS, rate limiting (`@nestjs/throttler`, stricter on auth endpoints).
- Env validation for every variable; `.env.example`.
- TypeORM migrations (`src/database/migrations`) + CLI scripts.
- Removed unused dependencies (mongoose, passport-facebook/github2/local, multer-storage-cloudinary, randomstring, the deprecated `crypto` package, class-validator). Upgraded cloudinary and nodemailer. `npm audit`: 27 vulnerabilities → 0.
- ESLint config fixed (it wasn't linting TypeScript at all); code formatted with Prettier.
- e2e test suite (37 scenarios) running against a real database.

### Breaking changes for API clients
- All routes are under `/api/v1`.
- `POST /lessons` → `POST /courses/:courseId/lessons` (file field is `video`).
- `POST /upload` → `POST /uploads` (no `folder` field).
- `forget-password` → `forgot-password`; `reset-password` now takes `{ email, code, ... }`.
- `PATCH /users/update-user-password` → `PATCH /auth/change-password`; `GET /auth/profile` → `GET /users/me`; `PATCH /users/:id` → `PATCH /users/:id/role`.
- Enrollment/progress/review bodies no longer accept `studentId`.
- Progress: `PUT /progress` (upsert) replaces the old CRUD by id.
- Notifications: `GET /notifications/:userId` → `GET /notifications/me`; `PATCH /:id/mark-as-read` → `PATCH /:id/read`.
- Enrollments: `PATCH /enrollments/:id` removed (completion comes from progress).
- Role `user` → `student`; new role `instructor` (was `teacher`).
