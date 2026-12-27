# Online Learning Platform — API

REST + real-time API for an online course marketplace. Instructors build courses (sections, video / article / quiz / assignment lessons, attachments), run live sessions on Zoom or Jitsi, review students' assignments, post announcements to their students, follow their courses in analytics, and get paid their share of every sale. Students discover courses from a curated home screen, keep a cart on every device, buy courses one by one, in bundles, through a subscription or as a gift for someone else (Paymob or Stripe), ask for refunds, learn lesson by lesson, keep private notes pinned to moments of a video, take quizzes, hand in assignments, join live classes, ask questions and earn verifiable PDF certificates. Anyone can promote courses as an affiliate for a commission. Admins review courses, moderate reported content, manage plans and feature flags, and process payouts. The API speaks English and Arabic; notifications, order updates, live sessions and course Q&A arrive over Socket.IO and as push notifications on phones (Firebase), and every screen of the web and mobile apps gets its data in one call.

**Stack:** NestJS 11 · TypeORM · PostgreSQL · Redis + BullMQ · Socket.IO · Firebase Cloud Messaging · JWT (per-device sessions, rotating refresh tokens, httpOnly cookie) · TOTP 2FA · class-validator · Swagger · Pino · Cloudinary / S3 · Paymob · Stripe · Zoom API · Jitsi · PDFKit · Nodemailer · Sentry · Prometheus + Grafana · Nginx · Docker · GitHub Actions

| Documentation | |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System, modules, request and payment flows, SOLID and design patterns |
| [docs/ER.md](docs/ER.md) | Database schema (Mermaid ER diagram, generated) |
| [docs/openapi.json](docs/openapi.json) · `/docs` | API reference (OpenAPI 3, generated; Swagger UI when running) |
| [docs/postman/](docs/postman/) | Postman collection + environment (generated) |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each phase, including breaking changes |
| [docs/GO_LIVE.md](docs/GO_LIVE.md) | Checklist before real users: every outside service tried once with sandbox accounts |
| [docs/LOAD_TEST.md](docs/LOAD_TEST.md) | How to load-test the API, results, and what the test found |

---

## Getting started

### Requirements
- Node.js 20+
- PostgreSQL 14+
- Redis 6.2+ — optional in development, recommended in production (background jobs, cache, shared rate limits, Socket.IO across instances)

### Setup

```bash
npm install
npm run env:init              # creates .env from .env.example with generated secrets (works on Windows too)
                              # then set DB_PASSWORD (and DB_USERNAME / DB_NAME) in .env to your PostgreSQL login
createdb lms                  # or create the database from pgAdmin
npm run migration:run         # creates the schema (or set DB_RUN_MIGRATIONS=true)
npm run seed:admin            # creates the first admin from ADMIN_EMAIL / ADMIN_PASSWORD
npm run seed:demo             # optional: demo categories, instructors, students, courses
npm run start:dev
```

- API: `http://localhost:3000/api/v1`
- **Interactive docs (Swagger): `http://localhost:3000/docs`** · OpenAPI JSON: `/docs/json`
- Real-time: `http://localhost:3000/realtime` (Socket.IO namespace)
- Health check: `GET /api/v1/health` · Metrics: `GET /api/v1/metrics`

The demo seeder goes through the real services (stats, certificates, notifications behave like in the app) and is idempotent. It prints the accounts: `admin@demo.lms.local`, `sara@demo.lms.local` (instructor), `mona@demo.lms.local` (student), password `Passw0rd!` or `DEMO_PASSWORD`. In production it refuses to run without `--force`, and a forced run requires a `DEMO_PASSWORD` of 12+ characters (the demo accounts include an admin).

Development defaults need no external accounts:
- **Email:** with `SMTP_HOST` empty, emails are logged instead of sent.
- **Payments:** `PAYMENT_PROVIDER=fake` gives every order a local "pay" link that completes it (`GET /payments/fake/:orderId/complete?result=success|failure`). The fake gateway is refused in production.
- **Uploads:** Cloudinary keys (or S3, see [File storage](#file-storage)) are needed only to upload files; without them uploads answer `503`.
- **Redis:** with `REDIS_URL` empty, everything runs in one process: jobs inline, cache and rate limits in memory, Socket.IO on this instance.

### With Docker

```bash
npm run env:init              # .env with generated secrets; SMTP_HOST is required in production mode
docker compose up --build     # Postgres + Redis + API, migrations run on start
docker compose exec api node dist/database/seeds/create-admin.js
docker compose exec -e DEMO_PASSWORD='<12+ chars>' api node dist/database/seeds/demo.js --force   # demo data (optional)
```

Set `NODE_ENV=development` in `.env` to run the container without SMTP or Paymob. The API port is published on `127.0.0.1` only (`API_BIND=0.0.0.0` to expose it); in front of the internet, Nginx is the entry point.

Optional profiles (combine several with more `--profile` flags):

| Profile | Adds |
| --- | --- |
| `proxy` | Nginx on `:80` (`NGINX_PORT`) in front of the API — set `TRUST_PROXY=1` |
| `monitoring` | Prometheus on `:9090` and Grafana on `:3001` with the "LMS API" dashboard (`GRAFANA_ADMIN_PASSWORD`) |
| `s3` | MinIO (S3-compatible) on `:9000`, console `:9001`, bucket created — set `STORAGE_DRIVER=s3` |

```bash
docker compose --profile proxy --profile monitoring up -d
```

### Scripts

| Script | What it does |
| --- | --- |
| `npm run env:init` | Create `.env` from `.env.example` and fill the empty secrets (safe to run again) |
| `npm run start:dev` | Start with watch mode |
| `npm run build` / `npm run start:prod` | Production build / run |
| `npm run migration:generate -- src/database/migrations/<Name>` | Generate a migration from entity changes |
| `npm run migration:run` / `migration:revert` / `migration:show` | Apply / roll back / list migrations |
| `npm run seed:admin` | Create or promote the first admin |
| `npm run seed:demo` | Demo data (refuses to run in production without `--force`) |
| `npm run migration:run:prod` / `seed:admin:prod` / `seed:demo:prod` | Same, from the compiled `dist/` (servers, Docker) |
| `npm test` / `npm run test:cov` | Unit tests / with coverage |
| `npm run test:integration` | Integration tests (see [Testing](#testing)) |
| `npm run test:e2e` | End-to-end tests against a real Postgres (`createdb lms_test` first) |
| `npm run docs:generate` | Regenerate `docs/openapi.json`, the Postman collection and `docs/ER.md` |
| `npm run load-test` | Load test of the most used endpoints against a running API (see [docs/LOAD_TEST.md](docs/LOAD_TEST.md)) |
| `npm run lint` | ESLint + Prettier |

> The schema is **never** auto-synchronised (`synchronize: false`). Every entity change needs a migration. CI fails if entities and migrations drift apart, and if the generated docs are out of date.

---

## Payments

`PAYMENT_PROVIDER` is one provider or a comma separated list: `paymob`, `stripe` (and `fake` outside production). The first one is the default; buyers can choose another at checkout with `{ provider }`, and `GET /payments/providers` tells the frontend what to offer. Every provider goes through the same order flow: prices in piasters, a per-user lock, a pending order, a hosted payment page, then a **signed webhook** that is verified before anything else, matched to the order by a signed id, and checked for amount and currency. Processing is idempotent, so provider retries are safe.

### Paymob

1. In the Paymob dashboard (Settings → Account Info / API Keys), copy the **Secret key**, **Public key** and **HMAC secret**, plus the **integration ids** of the payment methods you enabled (card, wallets…).
2. Set in `.env`:
   ```
   PAYMENT_PROVIDER=paymob
   PAYMOB_SECRET_KEY=...        PAYMOB_PUBLIC_KEY=...
   PAYMOB_HMAC_SECRET=...       PAYMOB_INTEGRATION_IDS=123456,123457
   PAYMOB_API_KEY=...           # optional: confirms dashboard refunds automatically
   APP_URL=https://api.your-domain.com      # public URL Paymob can reach
   FRONTEND_URL=https://your-domain.com     # buyers return to /checkout/result?orderId=
   ```
3. The **transaction processed callback** is sent per intention to `APP_URL/api/v1/payments/paymob/webhook`, so there is nothing to configure in the dashboard.

How it works:
1. `POST /orders/checkout` creates a Paymob *Intention* and returns `checkoutUrl` (Unified Checkout).
2. After payment, Paymob calls the webhook. It is verified with HMAC-SHA512 before anything else.
3. The order is matched by the **signed** Paymob order id, never by the unsigned reference.
4. The amount and currency are checked, and a transaction can pay only one order.
5. Access is then granted.

### Stripe

1. In the Stripe dashboard, copy the **secret key** and add a webhook endpoint `APP_URL/api/v1/payments/stripe/webhook` with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` and `charge.refunded`. Copy its **signing secret**.
2. Set in `.env`:
   ```
   PAYMENT_PROVIDER=stripe          # or paymob,stripe
   STRIPE_SECRET_KEY=sk_live_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   ```
3. Your Stripe account must support the course currency (EGP by default). Amounts use each currency's minor unit (cents, or whole units for zero-decimal currencies such as JPY or XOF). Three-decimal currencies (KWD, BHD, JOD, OMR, TND) are refused for Stripe at checkout (`400`) rather than risk a wrong amount.

`POST /orders/checkout { provider: "stripe" }` opens a **Stripe Checkout** session (expires after an hour, the order id as `client_reference_id`) and returns its URL; buyers come back to `FRONTEND_URL/checkout/result?orderId=`. The webhook body is verified with `stripe.webhooks.constructEvent` on the raw bytes. Delayed payment methods complete through `async_payment_succeeded`; failed or expired sessions fail the order.

### Refunds
- `POST /orders/:id/refund { reason? }` (admin) refunds the full amount **through the order's provider** (Paymob refund API on the paying transaction, or a Stripe refund of the payment intent), removes course access and emails the buyer. Two admins clicking at once can't refund twice (per-order lock, shared with the webhooks).
- If the provider accepts the refund but hasn't settled it (`pending`), the order stays paid with the refund id recorded and the response says `refundPending: true`. The provider's confirmation completes it — or record it later with `manual: true`.
- Refunded **from the provider's dashboard**:
  - Stripe: `charge.refunded` (signed) refunds the order when the whole amount was refunded; a partial refund leaves the order as is and alerts the admins.
  - Paymob: `is_voided` is covered by the HMAC and refunds the order at once. `is_refunded` is signed but the refunded *amount* isn't, so it is never trusted: with `PAYMOB_API_KEY` set the API asks Paymob (transaction inquiry) and applies full refunds automatically; otherwise (or for partial refunds) the admins get an **"Order needs attention"** notification.
- Money returned outside the provider (bank transfer…), or an order from a gateway that is no longer configured: `POST /orders/:id/refund { "manual": true, "reason": "…" }` only records it.
- Access a buyer paid for in **another** order is kept. Paying twice for the same course (e.g. an old payment page left open) is accepted and flagged to the admins as a duplicate to refund.
- A refunded course the buyer had through their **subscription** before buying it goes back to the subscription (paused if it ended), with its progress, instead of disappearing.

### Refund requests

Buyers ask in the app; admins decide (flag `refund_requests`).

- `GET /orders/:id` carries `refund { canRequest, blockedBy, deadline, request }` for the "Request a refund" button. `blockedBy` is a code the apps put in their own words: `unavailable`, `not_paid`, `free`, `refund_in_progress`, `window_over` (after `REFUND_REQUEST_DAYS`, default 14, at most `EARNINGS_HOLD_DAYS`, so instructors are never paid before it ends), `already_requested`, `declined` (one decline per order), `course_completed` (a course of the order was completed and certified), `gift_redeemed`.
- `POST /orders/:id/refund-request { reason, details? }` (`reason`: `not_as_described`, `technical_problem`, `bought_by_mistake`, `quality`, `other`); `GET /refund-requests/me`; `POST /refund-requests/:id/cancel` while it waits. Admins are notified; `GET /orders/me` shows `refundRequestStatus`.
- Admins: `GET /admin/refund-requests?status=pending` (oldest first, with the buyer, the order and how far they got in each course, `certificateIssued`), `POST /admin/refund-requests/:id/approve { note?, manual? }` runs the normal refund above, `POST …/reject { note }` declines (the buyer is notified and emailed the note). Both audited. The request is claimed before the money moves, so a decline or a cancel can't cross an approval; a failed refund puts it back in the queue. A refund made any other way (admin, provider dashboard) closes the waiting request.

> Paymob only refunds after settlement and charges its fees on refunds; the API answers `502` with the provider's reason when a refund is refused. If a refund call times out, check the provider dashboard before retrying. Test a refund in the sandbox / test mode before going live.

---

### Receipts

`GET /orders/:id/receipt` (the buyer or an admin) downloads the PDF receipt of a paid or refunded order: A4, in the request language (`?lang=` / `Accept-Language`; Arabic receipts are laid out right-to-left), with the items, bundle and subscription lines, coupon, total, payment method and transaction, the buyer, and a "refunded" mark with its date. Dates are in `?tz=` (an IANA zone such as `Africa/Cairo`, default UTC). `RECEIPT_ISSUER` prints the seller's details (company, address, tax number…, lines separated by `|`). Unpaid orders answer `409`. Buyers never see admin notes about their orders.

## Earnings & payouts

Every sale feeds an **earnings ledger** per earner — instructors and affiliates alike:

| Event | Ledger row | Payable |
| --- | --- | --- |
| A course is sold | `sale` for the instructor: price paid (after coupons and bundle discounts) − the affiliate commission, if any − `PLATFORM_FEE_PERCENT` | after `EARNINGS_HOLD_DAYS` (refund window, default 14) |
| A referred course is sold | `affiliate` for the affiliate: the commission (no platform fee) | same hold |
| That sale is refunded | `refund` / `affiliate_refund`: the same amounts, negative | with the sale while it's on hold, otherwise at once |
| A subscription period ends | `subscription` per instructor whose included courses the subscriber used (see [Bundles & subscriptions](#bundles--subscriptions)) | same hold, from the payment |
| That period is refunded | `subscription_refund`: negative | at once |

- Balances per currency (`GET /earnings/me`, for **anyone with earnings**, affiliates included): **pending** (on hold), **available**, **in payout**, **paid out**, plus gross sales, refunds, platform fees and affiliate commissions. `GET /earnings/me/entries` lists the rows.
- The ledger is idempotent (one row per order item and type) and **reconciled hourly** from the orders table, so a missed event never loses money — and paid orders from before this version are backfilled.
- **Payout details** (`PUT /payouts/account`): bank transfer (IBAN with check-digit validation, or account number + bank), InstaPay (address or mobile) or mobile wallet (01xxxxxxxxx). Changing the destination **emails the instructor**, is audited (without the account number) and **blocks payout requests for `PAYOUT_ACCOUNT_COOLDOWN_HOURS`** (default 24), so a stolen session can't redirect the money at once.
- **Payouts:** `POST /payouts` requests the whole available balance (at least `PAYOUT_MINIMUM`, one open request per currency, safe against double submits). Then:
  1. `POST /admin/payouts/:id/start` — the admin takes it: refunds that arrived since the request (of sales, commissions and subscription shares) are deducted, the amount is frozen, and the instructor can no longer cancel. If nothing is left to pay, the payout is rejected automatically.
  2. The admin sends exactly that amount by bank/InstaPay/wallet.
  3. `POST /admin/payouts/:id/pay { reference }` records it. Instructors are notified (live) and emailed.
  `reject { reason }` (from requested or processing) puts the earnings back in the available balance; instructors can cancel a request nobody has started. Nobody can process their own payout, and payouts of suspended instructors wait.
- A refund after a payout is deducted from the next one (the available balance can go negative). A sale whose refund is still pending at the provider stays **on hold**.
- Existing platform? Set `EARNINGS_LEDGER_SINCE` to the date instructors were last settled by hand, so older orders don't become payable again.

## Bundles & subscriptions

**Bundles** (flag `bundles`): an instructor groups 2–20 of their own paid courses (admins: any courses) at a price lower than their total (`POST /bundles { title, courseIds, price, isPublished }`).
- `GET /bundles` lists published bundles whose courses are all on sale; `GET /bundles/:idOrSlug` shows the list price and the savings, and for a logged-in viewer `viewer.price`: courses they already own are left out and the bundle price shrinks in proportion.
- Checkout takes `bundleIds` next to `courseIds`. The bundle price is split across its courses in proportion to the prices they had **when the bundle was saved** (to the piaster; changing a course price later can't move money between the instructors of a bundle — saving the bundle again takes the new prices), so every course is still one order item: refunds, instructor earnings and access work exactly as for single courses. Coupons apply on top.
- A bundle is off sale (`404`) while one of its courses is unpublished, in another currency, or while the courses cost less separately than the bundle (prices changed after bundling).

**Subscriptions** (flag `subscriptions`): admins sell plans (`POST /admin/subscription-plans { name, interval: month|year, price, currency }`); instructors choose which courses are included (`includedInSubscription` on the course; `GET /courses?includedInSubscription=true`).
- `POST /subscriptions/checkout { planId, provider? }` goes through the normal order flow with **any** payment provider. Each paid order adds a **prepaid period** that starts when the previous one ends (periods stack). There is no automatic card renewal: a reminder (in-app + email) goes out 3 days before the end, and the subscriber renews with a new checkout.
- Subscribers enroll in included courses with `POST /enrollments` (free for them). Access **pauses** when no period covers "now" (lessons answer `403`, the course page shows `viewer.subscriptionExpired`) and **comes back** with the progress intact on renewal. Buying a course they took through the subscription makes it theirs for good.
- `GET /subscriptions/me`: active or not, until when, current plan, periods.
- **Instructors are paid from subscriptions:** every lesson a subscriber works on (watched, completed, approved) is recorded against the period running at that moment. When a period ends, `SUBSCRIPTION_INSTRUCTOR_SHARE_PERCENT` (default 50) of what was paid is shared between those courses' instructors by the number of lessons, in one transaction (all rows or none, never twice); nothing is paid for a period without activity or paid before `EARNINGS_LEDGER_SINCE`. Refunding a subscription order ends the period and takes the shares back.
- **Missed events are caught up hourly:** a paid plan order without its period gets it, and a refunded order's period is ended (and its shares taken back).
- A plan's price, interval and currency are frozen as soon as someone orders it (even unpaid): create a new plan (and deactivate the old one) to change them.

## Gifts

Buy courses for someone else (flag `gifts`): `POST /orders/checkout { courseIds, gift: { recipientEmail, recipientName?, message? } }` (single courses, not bundles; `POST /orders/quote { …, asGift: true }` prices it). What the buyer already owns doesn't matter.

- **Paying** emails the recipient a code (16 characters, only its hash is stored) and a link to `FRONTEND_URL/gifts/redeem?code=…`, in their language if they have an account (else the buyer's). The buyer gets the receipt, not the courses.
- **Redeeming:** `POST /gifts/preview { code }` (🔓) shows who it's from, the message and the courses; `POST /gifts/redeem { code }` gives the signed-in account (any email) the gift's courses it doesn't have yet. Courses it already owns are skipped, and a gift with nothing new stays unredeemed (it can go to someone else). The buyer can't redeem their own gift. The buyer is notified.
- **Buyer:** `GET /gifts/sent`; `POST /gifts/:id/resend { recipientEmail?, recipientName? }` emails a new code (the old one stops working), up to 5 times — also a gift whose first email never went out.
- **Refunds:** a refund revokes the code, or takes back from the redeemer what the gift gave them (courses they already had stay, and courses they had through their subscription go back to it). Redeeming and refunding share the order's lock; a gift can't be redeemed while a refund is pending or asked for. Once redeemed, refund requests go to support (`gift_redeemed`), and admins refund the order directly if they agree.

## Affiliate program

Any user can promote courses for a commission (flag `affiliates`):

1. `POST /affiliates/me { code? }` joins the program with a chosen code (4–20 letters/digits) or a random one; `GET /affiliates/me` returns the code, the links (`FRONTEND_URL/?ref=CODE`, any course or bundle page with `?ref=CODE`), the commission rate and the stats.
2. The frontend calls `POST /affiliates/clicks { code, courseId? }` (🔓) when someone arrives with `?ref=`: the visit is counted (visitors are only kept as a hash, one count per 30 minutes) and the code confirmed. The frontend keeps the code for `AFFILIATE_ATTRIBUTION_DAYS` (default 30) and sends it as `affiliateCode` with `POST /orders/checkout`.
3. Each referred course pays `AFFILIATE_COMMISSION_PERCENT` (default 10) of its price after discounts — or the affiliate's own rate set by an admin. The commission comes **off the top**: the instructor and the platform share what is left. It goes through the earnings ledger (held for the refund window, reversed on refund) and is withdrawn with the normal payouts.

Rules: no commission on your own purchases or on courses you teach; none on subscriptions or free items; suspended (`PATCH /admin/affiliates/:userId { isActive: false }`) or deleted affiliates earn nothing, and payouts containing a suspended affiliate's commissions wait until an admin reactivates them or rejects the payout; an unknown or ineligible code is ignored rather than blocking the purchase; buyers never see the affiliate or the commission. The code comes from the buyer, so self-referral through a second account can't be ruled out: commissions wait out the refund window like sales, and admins can suspend an affiliate and hold what they earned. Affiliates see their clicks, orders, conversion rate and commissions (`GET /affiliates/me`) and an anonymous list of referred purchases (`GET /affiliates/me/referrals`). Admins list affiliates with their figures at `GET /admin/affiliates`.

## Reports & moderation

- Any user can report a **course, review, question, answer or user** (`POST /reports { targetType, targetId, reason, details? }`): once per item, never their own content, never a course that isn't public. Admins get one alert per reported item.
- `GET /admin/reports` is the queue, with a preview of each item (who wrote it, first words, status).
- `POST /admin/reports/:id/resolve { action, note? }` closes every open report on the item:
  - `dismiss`: no violation.
  - `remove_content`: deletes the review / question / answer, or **takes the course down**: out of the catalog, enrolled students keep access, and the owner can't restore or resubmit it — only an admin `restore` brings it back.
  - `suspend_user`: suspends the author **as recorded when the report was made** (deleting the content doesn't help), or the reported user, with `note` as the reason.
  Reporters are thanked in-app either way. After a dismissal, the same user can't report the same item again for a week.
- **Suspension** (`POST /users/:id/suspend { reason }`, `/unsuspend`): every session ends immediately (including open WebSocket connections), logging in (password or Google/GitHub) and refreshing are refused, and the user is emailed the reason. Admins can't be suspended (change their role first).

## Deleting & recovering (soft delete)

Users and courses are **soft deleted**: they vanish from the app at once but stay in the database, so orders, earnings, reviews and the audit trail keep their history and an admin can undo a mistake.

- **Accounts:** users close their own account with `DELETE /users/me { password }` (the password is required when the account has one; admins can't close their own account). Admins delete with `DELETE /users/:id`. Every session ends at once, and the **email is free** for a new registration (partial unique index on active users). Admins list deleted accounts with `GET /users?deleted=true` and bring one back with `POST /users/:id/recover` — refused (`409`) if someone registered with that email since.
- **Courses:** `DELETE /courses/:id` (owners only while nobody is enrolled; admins always). The course leaves the catalog, pages, "my learning" and every cache immediately; files are kept. Admins list them at `GET /admin/deleted-courses` and restore with `POST /admin/deleted-courses/:id/recover`. A daily job **purges** courses deleted more than `COURSE_PURGE_DAYS` ago (default 30) for good, with their videos and attachments; order items and certificates keep their snapshot.
- **Orders keep following the money:** a refund removes access even while the course is deleted, and a payment that completes after its course was deleted still enrolls the buyer (usable once the course is recovered) and alerts the admins to recover it or refund.
- **Deleted instructors:** their published courses are archived (enrolled students keep access, nothing more is sold) and courses waiting for review go back to draft. After a recovery the instructor restores them.

## Background jobs & email

Anything that shouldn't slow a request down runs as a job (`JobsService`):

| Setup | Behaviour |
| --- | --- |
| `REDIS_URL` set (production) | Jobs are stored in Redis and processed by a **BullMQ** worker with retries and exponential backoff (emails: 8 tries over ~40 min). Recurring jobs run on one instance only. Rate-limit counters are shared by every instance. |
| No Redis (development, tests) | Jobs run inline; failures are logged. |
| Redis down at runtime | Jobs fall back to inline, rate limits to memory, Socket.IO to the local instance, and the cache is skipped (reads go to the database) — requests keep working. |

- **Email queue:** verification, password reset, 2FA turned on/off, **purchase receipt**, **refund notice**, **certificate ready** (with the PDF link), **course approved / needs changes**, payouts, payout details changed, suspensions, subscription ending, live session starting — gifts, email change codes and warnings, declined refund requests, each in the recipient's language (English or Arabic, right-to-left). Certificate ready, course approved / needs changes, subscription ending and live session starting can be turned off by the user (see [Notification settings](#notification-settings)); the others are always sent.
- **Notifications queue:** in-app notifications are stored by the `notifications.deliver` job (batches of 500 recipients, 3 tries) and pushed live to connected users, so notifying every student of a course never slows the request down.
- **Recurring:** unpaid pending orders are closed after 24 h (a late payment still completes them); earnings reconciled hourly; subscription periods that ended are shared between instructors hourly and renewal reminders sent every 6 h; "live session starting soon" reminders every 5 minutes; expired idempotency keys deleted hourly; abandoned direct video uploads deleted hourly; soft-deleted courses purged daily; old affiliate clicks purged daily; expired sessions forgotten every 6 h; lesson videos whose HLS notification never came checked every 10 minutes.
- **Push queue:** every in-app notification is also pushed to its recipient's phones (see [Push notifications](#push-notifications)) by the `notifications.push` job (one try: a retry could notify twice).
- **Scaling:** run more API instances with the same `REDIS_URL`. To separate web and worker processes, set `JOBS_WORKER_ENABLED=false` / `JOBS_SCHEDULER_ENABLED=false` on the web instances.
- `GET /health` includes Redis when it is configured. A Redis outage shows as `degraded` without failing the probe (the app keeps working without it), so load balancers don't restart every instance at once.
- Emails can contain reset codes and activation links, so their jobs are deleted from Redis once sent (failed ones after an hour).

## Real-time

A Socket.IO namespace at `/realtime`, authenticated with the same access token as the REST API:

```js
import { io } from 'socket.io-client';

const socket = io('https://api.your-domain.com/realtime', {
  auth: { token: accessToken },
  transports: ['websocket'],
});
socket.on('ready', ({ userId, unreadNotifications }) => {});
socket.on('notification:new', ({ notification, unreadCount }) => {});
socket.on('order:updated', ({ orderId, status, courseIds }) => {});   // paid / refunded

// Course room: live Q&A and new lessons (enrolled students, the owner, admins)
const res = await socket.emitWithAck('course:join', { courseId });  // { ok, error? }
socket.on('question:new', (q) => {});
socket.on('answer:new', (a) => {});
socket.on('lesson:new', ({ courseId, lessonId, title }) => {});
socket.on('live:updated', ({ action, sessionId, startsAt, status }) => {}); // scheduled / rescheduled / cancelled / recording
socket.on('live:starting', ({ sessionId, title, startsAt }) => {});
socket.on('announcement:new', ({ courseId, announcementId, title }) => {});
socket.emit('course:leave', { courseId });

// The server closes the connection when the token expires (after
// 'session:expired') or the user's sessions end: reconnect with a fresh token.
socket.on('disconnect', async (reason) => {
  if (reason === 'io server disconnect') {
    socket.auth = { token: await refreshAccessToken() };
    socket.connect();
  }
});
```

| Event | To | When |
| --- | --- | --- |
| `ready` | the user | connected: `{ userId, unreadNotifications }` |
| `notification:new` | the user | every in-app notification, with the new unread count |
| `order:updated` | the buyer | order paid or refunded (webhooks included) |
| `payout:updated` | the instructor | payout paid or rejected |
| `question:new` · `answer:new` · `lesson:new` | the course room | new Q&A thread, answer, or lesson |
| `live:updated` · `live:starting` | the course room | a live session was scheduled, moved, cancelled or got its recording · starts within the hour |
| `announcement:new` | the course room | the instructor posted an announcement |
| `assignment:submitted` | the instructor | a student handed in an assignment |
| `assignment:reviewed` | the student | their submission was approved or sent back |
| `session:expired` | the connection | its access token expired; the connection closes next |

- The token is verified at connection time (signature, expiry, confirmed, not suspended, not logged out). A connection is closed when its token expires, **at once on every instance** when the user's sessions end (logout everywhere, password change or reset, suspension, deletion, role change), and when its own device is signed out (logout on that device, or from the list of devices). Students leave a course room automatically when their enrollment ends (unenrolled, refunded).
- With `REDIS_URL`, the **Redis adapter** delivers events to clients connected to any instance. During a Redis outage events still reach clients on the same instance.
- Behind a proxy, `/socket.io/` needs the WebSocket upgrade headers (the provided Nginx config has them). With several API replicas, use the `websocket` transport, or keep the polling fallback on one replica with sticky sessions (the Nginx config pins `/socket.io/` by client IP). CORS follows `CORS_ORIGINS`.

## Push notifications

Every in-app notification is also sent to the recipient's phones and browsers through **Firebase Cloud Messaging** (HTTP v1 API), in their language, with its deep link.

- **Setup:** a Firebase service account — `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` (all three or none; `\n` escapes accepted in one-line `.env` values). Without them nothing is pushed; devices can still register.
- **Devices:** the app sends its FCM token at every start, `POST /notifications/devices { token, platform: ios|android|web }` → `{ registered, pushEnabled }`. A token follows whoever signs in on the device; an account keeps its 10 most recent devices. The token belongs to the signed-in session: logging out of that device (or every device) stops its pushes, and `DELETE /notifications/devices { token }` stops them without logging out. Tokens FCM reports as gone (uninstalled app, another Firebase project) are forgotten.
- **Payload:** `notification { title, body }`, the iOS badge (unread count) and `data { notificationId, type, … }` — the same `data` as the in-app notification (`GET /notifications/me`), so both open the same screen:

  | `type` | Other keys | Opens |
  | --- | --- | --- |
  | `course` | `courseId` | a course (enrolled, approved, new student…) |
  | `lesson` | `lessonId`, `courseId` | a new lesson |
  | `question` | `questionId`, `courseId` | a Q&A thread |
  | `order` | `orderId` | an order (paid, refunded) |
  | `certificate` | `certificateId` | a certificate |
  | `live_session` | `liveSessionId`, `courseId` | a live session (scheduled, moved, cancelled, starting, recording) |
  | `assignment_submission` | `submissionId`, `lessonId`, `courseId` | a submission (handed in, reviewed) |
  | `announcement` | `announcementId`, `courseId` | the course's announcements |
  | `review_reply` | `reviewId`, `courseId` | the instructor answered my review |
  | `payout` · `earnings` | `payoutId` · — | payouts and earnings |
  | `subscription` · `affiliate` | — | the subscription or affiliate screen |
  | `course_review` · `course_reviews` | `courseId` | the admin review queue · a course's reviews |
  | `report` · `admin_report` · `admin_order` · `admin_payout` · `admin_refund_request` | `reportId` / `orderId` / `payoutId` / `refundRequestId` | moderation and admin screens |

### Notification settings

Users choose which pushes and optional emails they get: `GET /notifications/settings` → `{ push: { courses, purchases, earnings, admin }, email: { courses, purchases } }` (everything on by default); `PATCH /notifications/settings` with only the switches to change, e.g. `{ "push": { "courses": false } }`.

| Switch | Covers |
| --- | --- |
| `push.courses` | Courses I learn or teach: enrollments, new lessons, Q&A, live sessions, assignments, certificates, announcements, reviews and replies (`type` `course`, `lesson`, `question`, `live_session`, `assignment_submission`, `certificate`, `announcement`, `course_reviews`, `review_reply`) |
| `push.purchases` | Orders and subscription reminders (`order`, `subscription`) |
| `push.earnings` | Payouts, earnings, referral commissions (`payout`, `earnings`, `affiliate`) |
| `push.admin` | Admins: orders, refund requests, payouts and reports to handle, courses to review (`admin_order`, `admin_refund_request`, `admin_payout`, `admin_report`, `course_review`) |
| `email.courses` | Live session reminders, certificate ready, course approved / needs changes |
| `email.purchases` | Subscription ending soon |

- The in-app inbox (`GET /notifications/me`) and the socket always receive everything; the switches only stop pushes to phones and those emails.
- Always sent, whatever the settings: activation, password reset, 2FA changes, email change codes and warnings, purchase receipts, refunds, declined refund requests, gifts, payouts, payout details changed, suspension emails, and pushes of messages an admin writes by hand or about the outcome of the user's reports (`report`).

## Caching & images

- **Read-through cache** (`CacheService`) for the anonymous, most-read endpoints: the home screen (`GET /home`, per language), the catalog (`GET /courses`), course pages (`GET /courses/:idOrSlug`) and their related courses, categories and instructor profiles. Stored in Redis (shared by instances) or memory, `CACHE_TTL_SECONDS` (default 60; categories 1 h).
- **Invalidation is by version**, not by TTL: any change to courses, sections, lessons, reviews, categories or quiz questions — through the services or raw SQL counters — and to instructors' public data (name, bio, role, deletion) bumps the namespace version **after the transaction commits**, so the next read is fresh on every instance. Per-user fields (`viewer`) are never cached: a signed-in student's course page reuses the cached public page and adds what depends on them (enrollment, wishlist, unlocked lessons); owners and admins, and pages the public can't see, are computed in full.
- During a Redis outage the cache is skipped; an invalidation made during the outage can be lost, so entries written just before it may be served until `CACHE_TTL_SECONDS` runs out.
- `CACHE_ENABLED=false` turns it off. Cache hits, misses and errors are in the metrics.
- **Images (Cloudinary):** uploads are capped at 2000 px and re-encoded at automatic quality. Course responses include `thumbnailVariants { small 320×180, medium 640×360, large 1280×720 }`: Cloudinary URLs with `f_auto,q_auto` (WebP/AVIF when the browser supports it) and smart cropping, for `srcset`. With the S3 driver images are stored as uploaded and `thumbnailVariants` is `null` (put an image CDN in front of the bucket for resizing).
- **Profile pictures:** `POST /users/me/avatar` (multipart `image`: jpg, png or webp, up to `MAX_IMAGE_SIZE_MB`) replaces the picture and deletes the old file; `DELETE /users/me/avatar` removes it. Wherever a user appears (Q&A, reviews, instructors, students, admin lists) they carry `avatar` and `avatarVariants { small 64, medium 160, large 400 }` — square, face-centred crops (Cloudinary; `null` with S3).

## File storage

### Images & documents: Cloudinary or S3

`STORAGE_DRIVER=cloudinary` (default) or `s3` — AWS S3 or any S3-compatible store (Cloudflare R2, MinIO, DigitalOcean Spaces):

```
STORAGE_DRIVER=s3
S3_BUCKET=lms              S3_REGION=eu-central-1
S3_ACCESS_KEY_ID=...       S3_SECRET_ACCESS_KEY=...
S3_ENDPOINT=               # non-AWS: https://<account>.r2.cloudflarestorage.com, http://minio:9000
S3_PUBLIC_URL=             # CDN / custom domain in front of the bucket
S3_PUBLIC_ENDPOINT=        # host browsers use for signed links, if not S3_ENDPOINT
S3_FORCE_PATH_STYLE=false  # true for MinIO
```

- Thumbnails and general uploads (`POST /uploads`) get a public URL: make `<CLOUDINARY_ROOT_FOLDER>/images/` and `/documents/` publicly readable (the `s3` compose profile does it for MinIO).
- **MinIO with docker compose:** the API reaches it as `minio`, browsers as `localhost`, so set `S3_ENDPOINT=http://minio:9000`, `S3_PUBLIC_ENDPOINT=http://localhost:9000`, `S3_PUBLIC_URL=http://localhost:9000/<bucket>` and `S3_FORCE_PATH_STYLE=true` (signed links are bound to the host they were signed for).
- Download links carry the original file name, Arabic included (`filename*`, RFC 5987).
- **Lesson attachments stay private:** they are only reachable through 15-minute signed links, generated per request for students allowed to see the lesson.
- Videos always use Cloudinary (HLS, signed playback). Files are deleted from the right store when lessons, attachments or courses are removed.

### Video uploads

Two ways to give a lesson its video:

1. **Direct upload (recommended, large files):** the video goes from the browser straight to Cloudinary and never passes through the API.
   1. `POST /lessons/:id/video/upload-url` → `{ uploadUrl, fields, publicId, maxBytes, expiresAt }`.
   2. The browser POSTs `multipart/form-data` to `uploadUrl` with every entry of `fields` plus `file` (for files over 100 MB use chunked upload: the Cloudinary upload widget or SDK does it with the same signed fields).
   3. `PUT /lessons/:id/video { publicId }`: the API checks the file really exists in Cloudinary, belongs to this lesson and respects `MAX_VIDEO_SIZE_MB`, then attaches it and deletes the previous video.

   The public id, `overwrite: false` and the allowed video formats are part of the signature, which expires after an hour: an upload can only land where the server decided, and can't be swapped after it was checked. Direct uploads nobody attached are deleted after two hours (hourly job).
2. **Through the API:** `video` in the multipart `POST /sections/:id/lessons` / `PATCH /lessons/:id`. Simple, fine for small files; big uploads through a proxy tend to time out.

Either way videos are *authenticated* Cloudinary assets with an HLS rendition, played through signed URLs.

**HLS status:** Cloudinary prepares the HLS rendition in the background. Lessons carry `hlsStatus` (`processing` → `ready`, or `failed`); while it isn't ready `hlsUrl` is `null` and players use the MP4 `videoUrl`. Cloudinary reports the result to `POST /uploads/cloudinary/notifications` (`<APP_URL>/api/v1/…`, signed with the API secret and checked, 2 hours validity); when `APP_URL` can't be reached from the internet (local development), a job asks Cloudinary every 10 minutes instead, and marks videos that vanished or are still not ready after a day as failed.

---

## Monitoring

- **Errors — Sentry:** set `SENTRY_DSN` (and `SENTRY_ENVIRONMENT`, `SENTRY_TRACES_SAMPLE_RATE` for performance traces). Unexpected errors (5xx, WebSocket handlers, crashes) are reported with the request id, route and user id; expected 4xx are not. The release is `APP_VERSION`, set by the Docker build.
- **Metrics — Prometheus:** `GET /api/v1/metrics` (Prometheus text format). Set `METRICS_TOKEN` to require `Authorization: Bearer <token>` (then uncomment `authorization` in `ops/monitoring/prometheus.yml`). The Nginx config blocks it at the edge, but anything that reaches the API directly bypasses Nginx: set the token whenever the API port is reachable from outside. Metrics are labelled by **route pattern** (`/api/v1/courses/:idOrSlug`), never raw URLs:

  | Metric | |
  | --- | --- |
  | `lms_http_request_duration_seconds{method,route,status}` | latency histogram (rate, errors, percentiles) |
  | `lms_orders_paid_total{provider,currency}` · `lms_revenue_total{currency}` · `lms_orders_refunded_total{provider,currency}` | business |
  | `lms_payouts_total{status,currency}` | payouts paid / rejected |
  | `lms_jobs{state}` | queue depth: waiting, active, delayed, failed |
  | `lms_jobs_failed_total{job}` | jobs that failed for good (all retries used) |
  | `lms_cache_operations{result}` | cache hits / misses / errors |
  | `lms_process_*`, `lms_nodejs_*` | CPU, memory, event loop lag, GC |

- **Dashboard & alerts:** `docker compose --profile monitoring up` starts Prometheus (scraping the API, rules in `ops/monitoring/alerts.yml`: `ApiDown`, `HighErrorRate`, `SlowRequests`, `FailedJobsPiling` on jobs that used all their retries) and Grafana with the provisioned **"LMS API"** dashboard: requests/s, latency p50/p95/p99, 5xx ratio, slowest routes, jobs, cache hit ratio, orders and revenue, event loop lag, memory.
- **Health:** `GET /api/v1/health` checks the database, the JS heap (`HEALTH_MAX_HEAP_MB`, default 1024; `0` turns it off) and Redis (as `degraded` only). **Logs:** structured JSON with the request id on every line.

## Deployment

- **Image:** multi-stage `Dockerfile` (production dependencies only, non-root user, health check, `APP_VERSION` label). Migrations run on start with `DB_RUN_MIGRATIONS=true`; `SIGTERM` shuts down gracefully.
- **Nginx** (`ops/nginx/`): reverse proxy with rate limits (auth endpoints stricter, webhooks never limited), streaming uploads up to 550 MB, WebSocket upgrade and per-client stickiness for `/socket.io/`, `/api/v1/metrics` blocked, and a commented HTTPS server block for your certificates (security headers come from the API's helmet, once). Set `TRUST_PROXY=1` behind it.
- **CI** (`.github/workflows/ci.yml`, every push and PR): lint, build, unit tests with coverage, integration tests (Postgres, Redis, S3 via moto), e2e tests, migration drift check, generated docs up to date, `npm audit` of production dependencies, Docker build.
- **CD** (`.github/workflows/cd.yml`, pushes to `main` and `v*.*.*` tags): builds and publishes the image to **GitHub Container Registry** (`ghcr.io/<owner>/<repo>`, tagged with the branch, the short commit sha, and for `v1.2.3` tags `1.2.3`, `1.2` and `latest`). Optional deploy over SSH: set the repository variable `DEPLOY_ENABLED=true` and the secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` (`DEPLOY_PATH`, default `~/lms`); the server pulls this exact build (`IMAGE=ghcr.io/<owner>/<repo>:<short sha>`) and recreates the API container with `docker compose up -d` (a short restart, not zero-downtime).
- **Several replicas:** set `COMPOSE_FILE=docker-compose.yml:ops/compose.scale.yml`, `COMPOSE_PROFILES=proxy` and `API_REPLICAS=3` in the server's `.env`, so every `docker compose` command (CD deploys included) keeps them. The override stops publishing the API port (replicas can't share it). Nginx re-resolves the replicas at runtime, balances REST calls and pins Socket.IO clients. Prometheus discovers every replica, and Redis shares jobs, cache, rate limits and real-time events.

**Production checklist:** `NODE_ENV=production` · long random JWT secrets · `SMTP_*` · a real `PAYMENT_PROVIDER` and its keys · `APP_URL` / `FRONTEND_URL` / `CORS_ORIGINS` · `REDIS_URL` · `TRUST_PROXY` behind Nginx or a load balancer · `SWAGGER_ENABLED=false` (default in production) · `METRICS_TOKEN` · `SENTRY_DSN` · HTTPS · Postgres backups · no demo data (or a strong `DEMO_PASSWORD`). The full step-by-step list, with a sandbox test of every outside service, is [docs/GO_LIVE.md](docs/GO_LIVE.md).

---

## Security model

- **Every route requires a valid access token** unless explicitly marked `@Public()`. WebSocket connections use the same token and checks.
- **Roles:** `student` (default), `instructor`, `admin`. Public registration can only create students or instructors; admins come from `seed:admin` or another admin.
- **Ownership is enforced server-side.** The acting user always comes from the token, never from the body (`studentId` / `teacherId` in a body are rejected).
- **Secrets at rest:** passwords are bcrypt. Activation tokens, reset codes and refresh tokens are stored as SHA-256 hashes and never returned.
- **Sessions:** one per signed-in device (see [Signed-in devices](#signed-in-devices)).
  - Access tokens last 15 minutes.
  - Refresh tokens rotate on every use; reusing an old one signs that device out (a second tab presenting it within 30 seconds just gets a `401`).
  - Logging out ends that device's tokens, live connection and pushes at once. Logging out everywhere, password change or reset, 2FA changes, role change, suspension and account deletion end every session.
- **Two-factor authentication** (TOTP) with recovery codes, required for the roles in `TWO_FACTOR_REQUIRED_ROLES` (admins in production) — see below.
- **Refresh cookie:** web apps can keep the refresh token in an httpOnly cookie that only refreshes from the app's own origins.
- **Password reset:** a 6-digit emailed code, valid 10 minutes, burned after 5 wrong attempts. Accounts created with Google or GitHub set their first password this way too (never from a session alone).
- **Email change:** `POST /auth/change-email { newEmail, password, code? }` (the 2FA code when it's on) sends a 6-digit code to the new address (15 minutes, 5 tries); `POST /auth/change-email/confirm { code }` switches the login email, warns the old address (with the new one masked), cancels any pending reset code and ends the other sessions (this client gets fresh tokens). `GET` / `DELETE /auth/change-email` show or drop the pending change. For people who lost their old mailbox, an admin sets the new address with `PATCH /users/:id/email { email, reason }` (audited, never on an admin account): every session ends and both addresses are told.
- **Your data:** `GET /users/me/export` downloads everything kept about you as JSON (profile, devices, learning, notes, reviews and Q&A, orders and gifts, refund requests, earnings and payouts with the account number masked, notifications), without secrets or other people's details; 3 an hour, audited.
- **Paid content:** locked lessons never leak content, video URLs or resources. Videos are uploaded as Cloudinary *authenticated* assets and served through signed URLs generated per request, only for allowed viewers; S3 attachments likewise through short-lived signed links. Course rooms (live Q&A) admit participants only.
- **Quizzes:** the answer key is never sent to students before they pass. Quiz lessons can only be completed by passing; assignment lessons once the instructor approves the work.
- **Private files and links:** assignment files are stored privately (Cloudinary authenticated delivery or private S3) and only ever given as signed links to their student and the course's instructor. Live session join links (Zoom's embed the passcode) are handed out only to participants, from 15 minutes before the start.
- **Retries:** money and creation routes accept an `Idempotency-Key` (see below).
- **Payments:**
  - Webhooks are verified (Paymob HMAC, Stripe signature on the raw body) before anything is read, and matched by signed ids; amounts and currencies are checked.
  - Checkouts of the same user are serialised with a Postgres advisory lock.
  - Free (100% coupon) orders reserve the coupon atomically.
  - A transaction id is unique across orders.
- **Suspended accounts** lose every session at once and can't log in again until an admin lifts the suspension.
- **Rate limiting:** 100 requests/min per IP globally; 3–5/min on auth endpoints; 10/min on quiz attempts. Counters live in Redis when configured, so the limits hold across instances. The Nginx config adds per-IP limits at the edge.
- **Audit log:** sensitive actions are recorded with the actor, target, selected fields, IP and request id — role changes, user deletion and recovery, accounts closed by their owner, course approval/rejection, admin archive/restore/delete/recover, refunds (`order.refund_issued`, and `order.refunded_by_provider` for provider-side refunds), payouts and payout details, report resolutions, suspensions, coupons, categories, manual notifications, admin moderation of reviews and Q&A. Only successful calls are recorded. `GET /admin/audit-logs` (🛡️) filters by action (or prefix like `order.`), actor, target and date.
- **Also:** `helmet` headers, configurable CORS and `TRUST_PROXY`, DB errors mapped to proper 4xx codes, and metrics behind a token.

### Two-factor authentication & the refresh cookie

- **Turning it on:** `POST /auth/2fa/setup { password }` returns a secret and an `otpauth://` URI / QR code for any authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…). `POST /auth/2fa/enable { code, password }` checks a first code, turns 2FA on and returns **10 single-use recovery codes** (shown once) plus fresh tokens; other sessions end and the user is emailed. The password is required so a stolen access token can't lock the owner out; accounts created with Google or GitHub set one first through `POST /auth/forgot-password` (the emailed code proves they own the address).
- **Logging in:** `POST /auth/login` answers `{ twoFactorRequired: true, challengeToken }` instead of tokens; `POST /auth/2fa/verify { challengeToken, code }` (a 6-digit code or a recovery code) completes it. Google/GitHub logins go through the same step. A code works once (replays are refused). At most 5 codes are checked — even when sent in parallel — before the step locks for 15 minutes; a correct code resets the count.
- **Managing it:** `POST /auth/2fa/recovery-codes { code }` issues new recovery codes; `POST /auth/2fa/disable { password, code }` turns it off (refused for roles that require it). Lost the phone and the recovery codes? An admin runs `POST /auth/2fa/reset/:userId` (never on their own account; audited): 2FA goes off, every session ends, and the user is emailed. Secrets are encrypted at rest with `TWO_FACTOR_ENCRYPTION_KEY` (AES-256-GCM).
- **Required roles:** users of a role listed in `TWO_FACTOR_REQUIRED_ROLES` (default in production: `admin`) get `403 { code: "TWO_FACTOR_SETUP_REQUIRED" }` from every route except the 2FA setup ones (and their profile and logout) until they turn it on, and their WebSocket connections are refused with the same code; their token responses carry `twoFactorSetupRequired: true`.
- **Refresh cookie:** every response that issues tokens also sets `lms_refresh`, an httpOnly cookie (path `/api/v1/auth`, `REFRESH_COOKIE_SAMESITE`, secure in production). With the header `X-Auth-Mode: cookie`, the body leaves `refreshToken` out, so JavaScript never sees it; a refresh made with the cookie never returns it in the body either. `POST /auth/refresh` without a body token uses the cookie, but only from an origin in `CORS_ORIGINS`, `FRONTEND_URL` or `APP_URL` (never through `*`), and requests from other sites never receive the cookie (no login CSRF). `POST /auth/logout` clears it and ends that device's session — with the cookie alone when the access token has already expired. Mobile apps keep using the body token.

### Signed-in devices

Every login (password, Google, GitHub, 2FA step) opens a **session** for that device with its own refresh token, so the phone app and the web app stay signed in side by side. Token responses carry `sessionId`.

- `GET /auth/sessions` lists them, most recently used first: `deviceName` (from the `X-Device-Name` header the apps send, e.g. "Pixel 8"), `userAgent`, `ip`, `createdAt`, `lastUsedAt`, and `current` for the caller's own.
- `POST /auth/logout` signs out this device only; `POST /auth/logout-all` every device; `DELETE /auth/sessions/:id` one device from the list ("sign out that lost phone").
- An account keeps its 20 most recently used sessions. Sessions from before this version keep working (their refresh token is found by its hash, then moved to the new format).

### Idempotency keys

Checkout (courses and subscriptions), refunds, payout requests and processing, coupons, enrollments, quiz attempts, reviews, reports, Q&A and live sessions accept an `Idempotency-Key` header (8–255 visible characters, e.g. a UUID). A retry with the same key — after a timeout or a dropped connection — gets the first response back (`Idempotent-Replayed: true`) instead of running again. Keys are per user and kept 24 hours; the same key with a different body answers `422`, and `409` while the first request is still running. A request that failed frees its key. A key left "processing" by a crashed request can be used again after 10 minutes (the money routes guard themselves against running twice); if a request succeeded but its response couldn't be stored, retries get `409` instead of running it again. Without the header nothing changes.

---

## Course lifecycle

```
draft ──submit──▶ pending_review ──approve──▶ published ──archive──▶ archived
  ▲                     │                          ▲                    │
  └──── (edit) ◀── rejected ◀──reject──┘            └──────restore───────┘

any state ──delete──▶ deleted (soft) ──recover (admin)──▶ previous state
                         └── after COURSE_PURGE_DAYS ──▶ purged
```

- **draft / rejected:** visible to the owner and admins only, fully editable.
- **pending_review:** locked for the owner, so the reviewed version is what gets published.
  - Submitting checks for a description, a category and at least one lesson.
  - Every video lesson needs a video, every article needs content, every quiz needs questions, and every assignment needs instructions.
  - `GET /courses/:id/publishing-checklist` shows every rule before submitting: `{ ready, canSubmit, items: [{ key, ok, message, lessonId? }] }`, in the reader's language.
- **Sale price:** `compareAtPrice` (optional, above `price`) is the usual price the apps strike through; checkout always charges `price`. Raising the price to it or above ends the sale.
- **published:** in the catalog. Lessons open to enrolled students; free previews are open to everyone.
- **archived:** out of the catalog, still available to students already enrolled.
- **taken down** (moderation): out of the catalog, enrolled students keep access, only an admin can restore it.
- **deleted:** see [Deleting & recovering](#deleting--recovering-soft-delete).
- **Addressing:** courses work by id or slug (`nestjs-in-depth-3f9a1c`); Arabic titles keep Arabic slugs.
- **Stats:** each course stores `ratingAverage`, `ratingCount`, `studentsCount`, `lessonsCount` and `totalDurationSeconds`, recomputed from the source tables by event listeners.
- **Completion:** reaching 100% completes the enrollment and **issues a certificate automatically**.

## Live sessions

Instructors schedule live classes on their courses (flag `live_sessions`): `POST /courses/:courseId/live-sessions { title, description?, startsAt, durationMinutes, provider?, joinUrl? }`.

| Provider | Meeting | Setup |
| --- | --- | --- |
| `zoom` (default when configured) | Created through the Zoom API; reschedules and renames are synced, cancelling deletes it | A Server-to-Server OAuth app: `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET` (`ZOOM_USER_ID` hosts) |
| `jitsi` (default otherwise) | A Jitsi room with an unguessable name | `JITSI_BASE_URL` (public meet.jit.si by default; there the first person signs in to start the room — self-host Jitsi or use 8x8 JaaS to avoid it) |
| `link` | Any meeting link the instructor pastes (Google Meet, Teams, a personal Zoom room) | nothing |

- **Join link:** never listed. Participants (enrolled students, subscribers while subscribed) get it from `POST /live-sessions/:id/join` from **15 minutes before the start until the end**; the instructor any time before the end, with the host link (a fresh Zoom start link). Every student join is recorded; `GET /live-sessions/:id/attendance` lists who came and the attendance rate (students enrolled today who joined). When a deleted course is purged, its Zoom meetings are deleted too.
- **Schedule:** `GET /courses/:courseId/live-sessions?when=upcoming|past` (anyone who can see the course; recordings only for participants), `GET /live-sessions/mine` (my upcoming sessions across courses; `includeCancelled=true` shows cancelled ones too), `GET /live-sessions/:id`. Calendars pass `from` and `to` (at most 62 days apart) instead of `when`. Each session has a `status` (scheduled / live / ended / cancelled) and `canJoin`.
- **Changes:** `PATCH /live-sessions/:id` edits, reschedules or switches provider (the old Zoom meeting is deleted), and after the end only the title, description and `recordingUrl`; `POST /live-sessions/:id/cancel`. Students are notified of new, moved and cancelled sessions and of recordings.
- **Reminder:** an hour before, students and the instructor get an in-app notification, an email in their language and a `live:starting` event in the course room.

## Assignments

A lesson of type `assignment` (flag `assignments`) holds instructions in `content` and can have attachments like any lesson.

- **Handing in:** `POST /lessons/:lessonId/submissions` (multipart: `text`, `link` (https), `file` — PDF, images, ZIP, Office or text, up to `MAX_SUBMISSION_SIZE_MB`). Files are stored **privately** and served through signed links that expire after 15 minutes (fetch the submission again for a new one). One version waits for review at a time (`409` otherwise); `DELETE /assignments/submissions/:id` withdraws it (and its file). `GET /lessons/:lessonId/submissions/mine` shows my versions, the status and whether I can hand in a new one.
- **Reviewing:** `GET /assignments/submissions?status=submitted` is the instructor's queue across their courses (oldest first; admins see all; `studentId`, `courseId`, `lessonId` filters). Opening a submission also returns the student's `otherVersions` of that assignment. `POST /assignments/submissions/:id/review { status: passed|needs_revision, score?, feedback? }` — `passed` completes the lesson (and the course, and its certificate, if it was the last one); `needs_revision` requires feedback and lets the student hand in a new version.
- The lesson itself (`GET /lessons/:id`) shows students their status and instructors the number of submissions waiting. Assignment lessons can't be marked complete by hand — except for students the `assignments` feature is off for, who couldn't hand anything in. An approval doesn't count as the student's own activity ("continue learning", activity figures). Students and instructors are notified at each step (in-app and over the socket).

## Notes & announcements

- **Personal notes** (the "Notes" tab of the lesson player): enrolled students — and the course's instructor or an admin — write private notes on a lesson, `POST /lessons/:lessonId/notes { body, positionSeconds? }` (up to 2,000 characters, 200 notes per lesson). On video lessons `positionSeconds` pins the note to a moment of the video (the apps jump there when it's tapped); on other lessons it is ignored. `GET /lessons/:lessonId/notes` lists mine in the order of the video, `GET /courses/:courseId/notes?search=` every note of mine in the course in curriculum order with its lesson `{ id, title, type }`, and `PATCH` / `DELETE /notes/:id` edit them. Nobody else sees them, not even the instructor, and they stay readable after the course can't be opened any more.
- **Announcements:** the course's instructor (or an admin) writes to every student at once, `POST /courses/:courseId/announcements { title, body }`, on a published or archived course, at most 3 per course in 24 hours (`429`; deleted ones still count). Students who can open the course (not suspended; subscribers while their subscription runs) get an in-app notification and a push (`type: announcement`, see [Notification settings](#notification-settings)), and the course room an `announcement:new` event. `GET /courses/:courseId/announcements` (newest first, with the author) is open to the course's students — subscribers whose subscription ended included — its instructor and admins. `PATCH` / `DELETE /announcements/:id` edit or remove one without notifying again.

## Home screen & discovery

- **`GET /home`** (🔓, cached per language) is the home screen in one call: `banners`, `featured` courses, `popular`, `newest`, `topRated` and `categories` (with published courses, most first).
- **Banners** (admins): `POST /admin/banners { title, subtitle?, imageUrl, linkType, linkTarget?, locale?, position?, isActive?, startsAt?, endsAt? }`, `PATCH` / `DELETE /admin/banners/:id`. `linkType`: `none`, `course`, `bundle`, `category` (their id in `linkTarget`, checked when saved), `subscription`, or `url` (https). `locale` shows a banner to readers of one language only; `startsAt` / `endsAt` schedule it.
- **Featured courses** (admins): `PUT /admin/featured-courses { courseIds }` (published, in order, up to 20). `GET /admin/home` shows every banner and the featured list, with `shown: false` for courses unpublished since. Changes appear at once (the cache is invalidated); scheduled banners within `CACHE_TTL_SECONDS`.
- **Promo video:** `PATCH /courses/:id { promoLessonId }` picks a free-preview video lesson of the course; the course page then carries `promo { lessonId, title, durationSeconds }` (played through `GET /lessons/:id`, open to everyone), or `null` once the lesson stops being a free preview.
- **Related courses:** `GET /courses/:idOrSlug/related?limit=` — courses taken by at least 3 of its recent students (`relatedBecause: bought_together`), then popular ones of its category (`same_category`); signed in, without the viewer's own courses.
- **Replies to reviews:** the course's instructor answers a review publicly with `PUT /reviews/:id/reply { body }` (again to edit it; the reviewer is notified the first time) and removes it with `DELETE` (admins too, audited). Reviews carry `instructorReply` and `instructorReplyAt`; `GET /reviews/course/:courseId?unreplied=true` lists those waiting for an answer.

## Cart

The cart lives on the server, so the phone and the web show the same one.

- `GET /cart` → `{ items: [{ id, kind: course|bundle, course|bundle, available, problem }], count, checkout: { courseIds, bundleIds }, quote, quoteError }`. `problem` is `unavailable`, `own_course`, `free`, `owned` or `bundles_off`; `checkout` holds the ids that can be bought, to send to `POST /orders/checkout`; `quote` prices them (like `POST /orders/quote`) and `quoteError` says, in the reader's language, why they can't be priced together (e.g. mixed currencies).
- `POST /cart/items { courseId }` or `{ bundleId }` (idempotent; up to 20 courses and 5 bundles), `DELETE /cart/items/:id`, `DELETE /cart`, and `POST /cart/merge { courseIds, bundleIds }` for what a visitor put in the cart before logging in (what can't be added is skipped and counted).
- Bought courses and bundles leave the cart by themselves.

## App settings

`GET /app/config` (🔓) gives the apps what they need at start: `support { email, whatsapp, phone, url }`, `legal { termsUrl, privacyUrl, refundPolicyUrl }`, `refunds { requestDays }` and `mobile { minVersion { ios, android }, storeUrl { ios, android } }` — an app older than `minVersion` asks the user to update. All from the environment (`SUPPORT_*`, `TERMS_URL`, `PRIVACY_URL`, `REFUND_POLICY_URL`, `MIN_APP_VERSION_*`, `*_STORE_URL`); empty settings are `null`.

## Instructor analytics

Flag `instructor_analytics`; course instructor or admin. Figures are aggregated in SQL and cached for 5 minutes (`?refresh=true` recomputes them for everyone; 30 requests a minute).

- `GET /analytics/overview` — every course of mine: students, active in the last 7 days, completion rate, average progress, rating, sales and revenue of the last 30 days, submissions waiting for review, upcoming live sessions, **unanswered questions** (open, no instructor answer yet: `GET /courses/:courseId/questions?unanswered=true` lists them), and totals (admins: `?instructorId=`).
- `GET /analytics/courses/:courseId` — one course in depth:
  - **Students:** enrolled (via subscription), new, active, completion rate, average progress, average days to complete.
  - **Funnel:** enrolled → started → 25% → 50% → 75% → completed, with rates.
  - **Lessons** in curriculum order: started, completed, completion rate, video watch position, and **where students stopped** (unfinished students whose last lesson it was, inactive for 14 days).
  - **Quizzes:** attempts, pass rate, average score and attempts, and the **hardest questions** first.
  - **Assignments:** submissions, waiting, passed, revisions requested, average score and review time.
  - **Live sessions:** held, upcoming, average attendance and per-session attendance rate.
  - **12-month trend:** enrollments, completions, sales, revenue and ledger earnings; **reviews** with the star distribution.

## Languages (English / Arabic)

Every message the API writes for people is available in **English and Arabic**: errors (including validation messages, with field names kept as they are), success messages, in-app notifications and emails (right-to-left layout).

- The language of a request: `?lang=ar|en`, else the `Accept-Language` header, else the user's saved `locale` (`PATCH /users/me { locale }`, also accepted at registration), else English. Responses carry `Content-Language`.
- Notifications are stored in English and translated when read, so a user who switches language sees their whole history in the new one; live pushes and emails use the recipient's saved language.
- Data stays as it was written (course titles, reviews…). Error bodies keep a stable `code` where the frontend needs to react (e.g. `TWO_FACTOR_SETUP_REQUIRED`).
- Adding a message: write the English text in the code and its Arabic translation in `src/common/i18n/catalog.ar.ts`; a unit test fails when any message in the code has no translation.

## Feature flags

Bundles, subscriptions, live sessions, assignments, affiliates, instructor analytics, gifts and refund requests can be turned on and off **without a deploy** (all on by default).

- `GET /feature-flags` (🔓) tells the frontend what is on for the caller.
- `PUT /admin/feature-flags/:key { enabled, rolloutPercent?, roles?, userIds?, note? }` (🛡️, audited): on or off for everyone, for some roles, for a stable percentage of users, or for named testers (allowed even while off for others). `DELETE` goes back to the default. Changes apply on every instance at once (cached, invalidated on change).
- A feature that is off answers `404` on its routes, stops its reminders (live sessions, subscription renewals) and ignores its inputs elsewhere (an affiliate code at checkout, subscription enrollments). What was already paid keeps working: subscribers keep their access until their period ends, and earnings keep flowing to instructors and affiliates.

## Conventions

- **Validation:** `class-validator` DTOs + a global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`). Unknown fields are rejected (except `?lang=`, accepted everywhere), strings are trimmed, emails lowercased, and query/multipart values converted. Errors are JSON even on file endpoints (PDFs).
- **Errors** always have the same shape:
  ```json
  { "statusCode": 400, "error": "Bad Request", "message": ["email must be an email"],
    "path": "/api/v1/auth/register", "timestamp": "2026-09-24T10:00:00.000Z", "requestId": "..." }
  ```
- **Request id:** every response carries `X-Request-Id`, which also appears in every log line, error body and Sentry event.
- **Logs:** structured JSON (`nestjs-pino`), pretty in development; `Authorization` and cookies are redacted.
- **Lists:** `{ data, meta: { page, limit, total, totalPages } }` with `?page=&limit=` (max 100), plus filters, `sort` and full-text `search` where it makes sense.
- **Money:** `numeric(10,2)` in the DB, integer piasters in calculations, JSON numbers in responses.
- **Domain events** (`@nestjs/event-emitter`) connect modules: stats, notifications, certificates, earnings, real-time pushes, cache invalidation, wishlist clean-up.

---

## API overview

Base path `/api/v1`. 🔓 public · 👤 logged in · 🎓 instructor/admin · 🛡️ admin. The full, typed reference is in Swagger (`/docs`), [docs/openapi.json](docs/openapi.json) and the [Postman collection](docs/postman/) (its login request stores the tokens for the others).

### Auth & users
| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| POST | `/auth/register` | 🔓 | `{ userName, email, password, role?: student\|instructor }` |
| PATCH | `/auth/activate/:token` | 🔓 | From the email link |
| POST | `/auth/resend-activation` · `/auth/forgot-password` | 🔓 | `{ email }` |
| POST | `/auth/login` · `/auth/refresh` | 🔓 | → `{ accessToken, refreshToken, user }`, or a 2FA challenge; refresh also from the httpOnly cookie |
| POST | `/auth/2fa/verify` | 🔓 | `{ challengeToken, code }` second login step (code or recovery code) |
| POST | `/auth/2fa/setup` · `/2fa/enable` · `/2fa/disable` · `/2fa/recovery-codes` | 👤 | `{ password }`, `{ code, password }`, `{ password, code }`, `{ code }` |
| POST | `/auth/2fa/reset/:userId` | 🛡️ | Turn off someone else's 2FA (lost device) |
| POST | `/auth/google` · `/auth/github` | 🔓 | `{ idToken }` / `{ accessToken }`, `role?: student\|instructor` for a new account |
| PATCH | `/auth/reset-password` | 🔓 | `{ email, code, newPassword, confirmPassword }` |
| PATCH | `/auth/change-password` | 👤 | `currentPassword` required (Google / GitHub accounts set a first password with forgot-password); returns new tokens |
| GET / POST / DELETE | `/auth/change-email` · POST `/auth/change-email/confirm` | 👤 | Pending change · `{ newEmail, password, code? }` · drop it · `{ code }` (new tokens) |
| POST | `/auth/logout` · `/auth/logout-all` | 👤 | This device (or with the refresh cookie alone; clears it) · every device |
| GET / DELETE | `/auth/sessions` · `/auth/sessions/:id` | 👤 | Signed-in devices (`current`) · sign one out |
| GET / PATCH | `/users/me` | 👤 | `userName, phone, bio, locale (en\|ar)` |
| POST / DELETE | `/users/me/avatar` | 👤 | Profile picture (multipart `image`) |
| DELETE | `/users/me` | 👤 | Close my account `{ password }` |
| GET | `/users/me/export` | 👤 | Everything kept about me (JSON download) |
| PATCH | `/users/:id/email` | 🛡️ | `{ email, reason }` for someone who lost their mailbox |
| GET / PATCH / DELETE | `/users`, `/users/:id`, `/users/:id/role` | 🛡️ | `?role=&search=&suspended=&deleted=`; `/users/:id` opens deleted accounts too |
| POST | `/users/:id/suspend` · `/users/:id/unsuspend` | 🛡️ | `{ reason }` |
| POST | `/users/:id/recover` | 🛡️ | Restore a deleted account |

### Catalog
| Method | Path | Access | Notes |
| --- | --- | --- | --- |
| GET | `/categories` · `/categories/:id` | 🔓 | With `coursesCount` (admins: `totalCoursesCount`); writes 🛡️ |
| GET | `/courses` | 🔓 | `search` (full-text, prefix, Arabic-aware), `categoryId, teacherId, level, language, price=free\|paid, minRating, sort=relevance\|newest\|popular\|rating\|price_asc\|price_desc`; admins: `status`, `sort=submitted` (review queue, waiting longest first) |
| GET | `/courses/:idOrSlug` | 🔓 | Details, `thumbnailVariants`, `promo`, curriculum outline, `viewer { canManage, enrolled, progressPercent, inWishlist }` |
| GET | `/home` | 🔓 | Home screen: banners, featured, popular, newest, top rated, categories |
| GET | `/courses/:idOrSlug/related` | 🔓 | Bought together, then same category (`limit`) |
| GET | `/app/config` | 🔓 | Support contacts, legal links, refund window, minimum app versions |
| GET | `/instructors/:id` | 🔓 | Public profile: bio, stats, published courses |
| GET | `/bundles` · `/bundles/:idOrSlug` | 🔓 | Published bundles, list price, savings, `viewer.price` |
| GET | `/subscriptions/plans` | 🔓 | Plans on sale (`GET /courses?includedInSubscription=true` for the courses) |
| GET | `/feature-flags` | 🔓 | What is on for the caller |

### Authoring (🎓 course owner)
| Method | Path | Notes |
| --- | --- | --- |
| POST / PATCH / DELETE | `/courses`, `/courses/:id` | Draft by default; `promoLessonId` on update; owners can't delete a course with students (archive it); delete is soft |
| GET | `/courses/mine?status=` | Own courses |
| GET | `/courses/:id/publishing-checklist` | Every rule before submitting, with the lesson to fix |
| POST | `/courses/:id/submit` · `archive` · `restore` | Lifecycle (422 lists what's missing); a taken-down course is admin-only |
| POST | `/courses/:id/approve` · `reject { reason }` | 🛡️ review queue |
| GET / POST | `/admin/deleted-courses` · `/admin/deleted-courses/:id/recover` | 🛡️ soft-deleted courses (instructor, `purgeAt`) |
| POST | `/courses/:courseId/sections` · PATCH/DELETE `/sections/:id` | |
| PUT | `/courses/:courseId/curriculum/order` | `{ sections: [{ id, lessonIds[] }] }` |
| POST | `/sections/:sectionId/lessons` | multipart: `title, type=video\|article\|quiz\|assignment, content, isFreePreview, order, video` |
| PATCH / DELETE | `/lessons/:id` | New `video` replaces the old one; `removeVideo`; `sectionId` moves |
| POST | `/lessons/:id/video/upload-url` | Signed direct-to-Cloudinary upload (see [Video uploads](#video-uploads)) |
| PUT | `/lessons/:id/video` | `{ publicId, originalName? }` attach the uploaded video |
| POST / DELETE | `/lessons/:id/resources[/:resourceId]` | PDF/image attachments |
| POST | `/uploads` | Image or PDF → public URL (thumbnails) |
| GET / PUT | `/lessons/:id/quiz` | Quiz with answers / replace `{ passingScore, questions: [{ prompt, options[], correct[], explanation }] }` |
| POST / GET / PATCH / DELETE | `/coupons[/:id]` | Percentage or fixed; one course, or without `courseId` all of my courses (admins: site-wide) |
| GET / POST / PATCH / DELETE | `/bundles/mine` · `/bundles[/:id]` | My bundles `{ title, courseIds, price, isPublished }` |
| GET / POST | `/courses/:courseId/live-sessions` | Schedule `{ title, startsAt, durationMinutes, provider?, joinUrl? }` |
| GET | `/live-sessions/providers` | Providers available here and the default |
| PATCH | `/live-sessions/:id` · POST `/live-sessions/:id/cancel` | Edit / reschedule / recording · cancel |
| GET | `/live-sessions/:id/attendance` | Who joined, attendance rate |
| GET | `/assignments/submissions` | Review queue `?status=submitted&courseId=&lessonId=&studentId=` |
| POST | `/assignments/submissions/:id/review` | `{ status: passed\|needs_revision, score?, feedback? }` |
| POST | `/courses/:courseId/announcements` | `{ title, body }` to every student (3 a day) |
| PATCH / DELETE | `/announcements/:id` | Edit / remove (no new notification) |
| PUT / DELETE | `/reviews/:id/reply` | Answer a review of my course `{ body }` |
| GET | `/analytics/overview` · `/analytics/courses/:courseId` | Analytics (see [Instructor analytics](#instructor-analytics)) |
| GET | `/dashboard/instructor` | Courses, students, rating, revenue (gross, affiliate commissions, net, subscription earnings), per-course table, 12-month trends, earnings balance |
| GET | `/earnings/me` · `/earnings/me/entries` | Balances (pending / available / in payout / paid out, gross sales, refunds, fees, subscription shares, commissions) and the ledger — any earner (👤) |
| GET / PUT | `/payouts/account` | Payout details: `bank_transfer` \| `instapay` \| `mobile_wallet` |
| POST / GET | `/payouts` · `/payouts/me` | Request the available balance `{ currency? }` / my payouts |
| POST | `/payouts/:id/cancel` | While still requested |

### Learning (👤)
| Method | Path | Notes |
| --- | --- | --- |
| GET | `/courses/:courseId/curriculum` | 🔓 outline with `locked` flags |
| GET | `/lessons/:id` | Free preview / enrolled / owner: content, signed `videoUrl` + `hlsUrl` (once `hlsStatus` is ready), resources (signed links), quiz (no answers), navigation, own progress |
| POST | `/enrollments` `{ courseId }` | Free courses (paid → `402`, use checkout) |
| GET / DELETE | `/enrollments/me` · `/enrollments/:id` | "My learning" (`?status=in_progress\|completed`) with progress, `lastLesson`, `certificate`, `accessPaused` / unenroll |
| PUT | `/lessons/:id/progress` `{ positionSeconds }` | Continue watching |
| POST / DELETE | `/lessons/:id/complete` | Quiz lessons: pass the quiz instead; assignments: approval |
| GET | `/courses/:courseId/progress` | Per-lesson state, best quiz results, latest assignment status |
| POST / GET | `/lessons/:id/quiz/attempts` | Graded; passing reveals answers and completes the lesson |
| POST | `/lessons/:lessonId/submissions` | Hand in an assignment (multipart `text`, `link`, `file`) |
| GET | `/lessons/:lessonId/submissions/mine` · `/assignments/submissions/:id` | My versions and status · one submission (signed file link) |
| DELETE | `/assignments/submissions/:id` | Withdraw a version waiting for review |
| GET | `/live-sessions/mine` · `/courses/:courseId/live-sessions` · `/live-sessions/:id` | My upcoming sessions · a course's schedule (`when=upcoming\|past`, or `from`/`to`; mine: `includeCancelled`) |
| POST | `/live-sessions/:id/join` | The meeting link, from 15 minutes before the start |
| GET / POST | `/courses/:courseId/questions` | Q&A (participants only); `lessonId, search, unresolved, unanswered` |
| GET / PATCH / DELETE | `/questions/:id` | |
| POST | `/questions/:id/answers` · `/answers/:id/accept` · PATCH / DELETE `/answers/:id` | Instructor answers are flagged; authors edit their answers |
| GET / POST | `/lessons/:lessonId/notes` | My private notes on a lesson · `{ body, positionSeconds? }` |
| GET | `/courses/:courseId/notes` | Every note of mine in the course, curriculum order, `search` |
| PATCH / DELETE | `/notes/:id` | Edit / delete my note |
| GET | `/courses/:courseId/announcements` | The instructor's announcements, newest first |
| POST / GET / PATCH / DELETE | `/reviews…` | Enrolled students, once per course; `/reviews/course/:courseId` has the star `distribution`, `mine`, the instructor's replies and `unreplied=true` |
| GET | `/certificates/me` · `/certificates/:id/pdf` | Own certificates |
| GET | `/certificates/verify/:code` · `/verify/:code/pdf` | 🔓 public verification |
| GET / PATCH / DELETE | `/notifications/me`, `/:id/read`, `/read-all`, `/:id` | Also pushed live (see [Real-time](#real-time)) and to phones; `data` is the deep link |
| POST / DELETE | `/notifications/devices` | Register / remove this device's FCM token (see [Push notifications](#push-notifications)) |
| GET / PATCH | `/notifications/settings` | Pushes and optional emails on/off (see [Notification settings](#notification-settings)) |
| POST | `/notifications` | 🛡️ manual notification `{ userId, title, message }` |
| POST / GET | `/reports` · `/reports/me` | Report a course, review, question, answer or user |

### Buying (👤)
| Method | Path | Notes |
| --- | --- | --- |
| GET / POST / DELETE | `/wishlist[/:courseId]` | Removed automatically once enrolled |
| GET / DELETE | `/cart` · POST `/cart/items` · DELETE `/cart/items/:id` · POST `/cart/merge` | The cart on every device (see [Cart](#cart)) |
| GET | `/payments/providers` | 🔓 `{ providers: [...], default }` |
| POST | `/orders/quote` | `{ courseIds?, bundleIds?, couponCode? }` → items, bundles, subtotal, discount, total |
| POST | `/orders/checkout` | Same + `provider?`, `phone?`, `affiliateCode?`, `gift?` → `{ order, checkoutUrl }` (100% coupon: paid at once) |
| GET / POST | `/gifts/sent` · `/gifts/:id/resend` · `/gifts/preview` 🔓 · `/gifts/redeem` | Gifts (see [Gifts](#gifts)) |
| POST | `/subscriptions/checkout` · GET `/subscriptions/me` | `{ planId, provider?, phone? }` buy a period · my subscription |
| GET | `/affiliates/program` | 🔓 commission rate, attribution window, hold period, payout minimum |
| POST / GET | `/affiliates/me` · `/affiliates/me/referrals` | Join (`{ code? }`), my links and stats · referred purchases |
| POST | `/affiliates/clicks` | 🔓 `{ code, courseId? }` count a visit through a referral link |
| GET | `/orders/me` · `/orders/:id` | With `refundRequestStatus` · `refund` and `gift` |
| POST | `/orders/:id/refund-request` · GET `/refund-requests/me` · POST `/refund-requests/:id/cancel` | Ask for a refund (see [Refund requests](#refund-requests)) |
| GET | `/orders/:id/receipt` | PDF receipt of a paid or refunded order (`?tz=`, `?lang=`) |
| POST | `/orders/:id/cancel` | Pending orders only |
| GET | `/orders` | 🛡️ all orders with the buyer; `status, userId, provider, needsAttention, refundPending, search` (reference, email, name) |
| POST | `/orders/:id/attention/resolve` | 🛡️ `{ note? }` an order flagged for attention was dealt with |
| POST | `/orders/:id/refund` | 🛡️ `{ reason?, manual? }` — refunds through the order's provider unless `manual` |
| GET / POST | `/admin/refund-requests[/:id]` · `/:id/approve` · `/:id/reject` | 🛡️ queue with the buyer's progress · `{ note?, manual? }` · `{ note }` |
| GET / PUT / POST / PATCH / DELETE | `/admin/home` · `/admin/featured-courses` · `/admin/banners[/:id]` | 🛡️ home screen: banners and featured courses |
| POST | `/payments/paymob/webhook` · `/payments/stripe/webhook` | 🔓 provider callbacks (HMAC / signature verified) |
| POST | `/uploads/cloudinary/notifications` | 🔓 Cloudinary video notifications (signature verified) |
| GET | `/dashboard/admin` | 🛡️ users, courses, enrollments, orders, revenue (platform fees from the ledger, affiliate commissions, subscriptions and instructors' shares), top courses, trends, refund requests and orders waiting |
| GET | `/admin/audit-logs` | 🛡️ `action, actorId, targetType, targetId, from, to` |
| GET | `/admin/payouts` · `/admin/payouts/:id` | 🛡️ queue (oldest first), destination, covered earnings, `sources`, `blockedReason` |
| POST | `/admin/payouts/:id/start` · `/pay` · `/reject` | 🛡️ take it (amount frozen) · `{ reference, note? }` · `{ reason }` |
| GET / POST / PATCH | `/admin/subscription-plans[/:id]` | 🛡️ plans `{ name, interval, price, currency, isActive }` with `activeSubscribers`, `totalSubscribers`, `sold` |
| GET / PATCH | `/admin/affiliates[/:userId]` | 🛡️ affiliates with figures · `{ isActive, commissionPercent, note }` |
| GET / PUT / DELETE | `/admin/feature-flags[/:key]` | 🛡️ `{ enabled, rolloutPercent, roles, userIds, note }`; testers named in `users` |
| GET | `/admin/reports` · `/admin/reports/items` | 🛡️ `status, targetType, targetId` with item previews · one row per reported item (count, reasons, owner; `sort=most_reported`) |
| POST | `/admin/reports/:id/resolve` | 🛡️ `{ action: dismiss\|remove_content\|suspend_user, note? }` |
| GET | `/health` · `/metrics` | 🔓 health · Prometheus (`METRICS_TOKEN`) |

---

## Testing

| Suite | Command | Needs |
| --- | --- | --- |
| **Unit** (services, pricing, IBAN, signatures, image URLs, slugs, search…) | `npm test` / `npm run test:cov` | nothing |
| **Integration** (BullMQ jobs, Redis cache across instances, Socket.IO Redis adapter across instances and during an outage, S3 driver, every migration up and down with no drift) | `npm run test:integration` | Postgres; `TEST_REDIS_URL=redis://localhost:6379/14` and `TEST_S3_ENDPOINT=http://localhost:5055` (e.g. `moto_server -p 5055` or MinIO) enable those parts |
| **E2E** (the whole API over HTTP and WebSocket: auth and 2FA, learning, commerce with Paymob/Stripe webhooks, bundles and subscriptions, idempotency, marketplace, affiliates, moderation, soft delete, cache, real-time, metrics, Arabic, live sessions, assignments, analytics, device sessions, push notifications and their settings, receipts, notes, announcements, email change, refund requests, cart, home and discovery, gifts, data export, the data behind every screen) | `npm run test:e2e` | Postgres (`createdb lms_test`); `TEST_APP_REDIS_URL` runs the app itself on Redis |
| **Load** (requests per second and latency of the most used endpoints) | `npm run load-test` | A running API on a database with realistic volumes — see [docs/LOAD_TEST.md](docs/LOAD_TEST.md) |

External providers (Cloudinary, Paymob, Stripe, Zoom and Firebase API calls, SMTP) are replaced by test doubles at their boundary; webhook signatures, JWT assertions and TOTP codes are real. Before real users, try each of them once with sandbox accounts: [docs/GO_LIVE.md](docs/GO_LIVE.md).

## Project structure

```
src/
  main.ts · instrument.ts (Sentry) · app.module.ts · app.setup.ts (pipes, filters, docs, adapters)
  common/            decorators, guards, exception filter, interceptors, events, pagination,
                     search, slug, money, ownership helpers, validation transformers,
                     i18n/ (locale, Arabic catalog, translator), crypto/ (SecretBox),
                     pdf/ (Arabic-aware PDF text: certificates, receipts)
  config/            env validation (Joi), TypeORM and logger options
  database/          data-source (CLI), migrations, seeds (admin, demo)
  infra/             technical services, global
    redis/           shared client, rate-limit storage
    jobs/            JobsService (BullMQ / inline), recurring jobs
    cache/           CacheService, invalidation subscriber
    mail/            templates, queued delivery
    metrics/         Prometheus registry, HTTP middleware, /metrics
    health/          /health
    idempotency/     Idempotency-Key interceptor and store
  modules/           business features, one folder each:
    auth             login, tokens, refresh cookie, OAuth, two-factor (TOTP), AccessTokenService
    users            profiles, roles, suspension, soft delete
    categories · courses (catalog, lifecycle, stats) · lessons (curriculum, progress)
    quizzes · enrollments (access rules) · reviews · discussions (Q&A)
    commerce         pricing, coupons, orders, payments (Paymob / Stripe / fake), refund requests,
                     cart, gifts, wishlist
    bundles · subscriptions (plans, prepaid periods, instructor shares)
    affiliates       referral codes, clicks, commissions
    payouts          earnings ledger, payout details, payout requests
    certificates     issuing, verification, PDF rendering (Arabic-aware)
    notifications    in-app (queued, pushed live), push (FCM), settings, email listeners
    notes · announcements   private lesson notes · instructor announcements
    home             home screen: banners, featured courses
    app-config       GET /app/config
    realtime         Socket.IO gateway, Redis adapter, event → socket listener
    moderation       reports, moderation actions
    live-sessions    scheduling, meeting providers (Zoom / Jitsi / link), attendance, reminders
    assignments      submissions, review queue
    analytics        instructor analytics
    feature-flags    registry, rollout rules, admin API, route guard
    audit · dashboard · uploads (Cloudinary / S3, image variants)
  scripts/           generate-docs (OpenAPI, Postman, ER diagram)
test/                e2e suites + shared harness; integration/ (Redis, S3, migrations)
docs/                architecture, ER diagram, OpenAPI, Postman (generated), go-live, load test
ops/                 nginx/, monitoring/ (Prometheus, alerts, Grafana), load/ (load test)
.github/workflows/   ci.yml, cd.yml
Dockerfile · docker-compose.yml
```

Each feature folder has the same shape: `<feature>.module.ts`, `*.controller.ts` (HTTP), `*.service.ts` (business rules), `*.listener.ts` (reactions to domain events), `entities/`, `dto/`. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
