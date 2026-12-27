# Architecture

A **modular monolith** on NestJS: one deployable API, split into feature modules that talk through services they export and **domain events**, never through each other's tables. Everything that can be swapped (payment providers, file storage, job queue, cache store) sits behind an interface.

Database schema: [ER.md](ER.md) · API reference: [openapi.json](openapi.json) (also `/docs` when running) · Postman: [postman/](postman/)

## System

```mermaid
flowchart LR
  subgraph Clients
    web[Web / mobile app]
  end

  subgraph Edge
    nginx[Nginx<br/>TLS, rate limits, WebSocket upgrade]
  end

  subgraph API["API instances (scale horizontally)"]
    http[REST /api/v1]
    ws[Socket.IO /realtime]
    worker[BullMQ worker<br/>+ recurring jobs]
  end

  pg[(PostgreSQL<br/>data, full-text search)]
  redis[(Redis<br/>jobs, cache, rate limits,<br/>Socket.IO fan-out)]

  subgraph External
    cloud[Cloudinary<br/>videos, HLS, images]
    s3[S3 / R2 / MinIO<br/>images, documents]
    paymob[Paymob]
    stripe[Stripe]
    zoom[Zoom API<br/>live meetings]
    smtp[SMTP]
  end

  subgraph Ops
    sentry[Sentry]
    prom[Prometheus] --> grafana[Grafana]
  end

  web -->|HTTPS| nginx --> http
  web <-->|WSS| nginx <--> ws
  web -->|direct video upload<br/>signed params| cloud
  http --> pg
  http --> redis
  worker --> redis
  worker --> smtp
  ws <--> redis
  http --> cloud
  http --> s3
  http -->|checkout, refunds| paymob
  http -->|checkout, refunds| stripe
  http -->|create / sync meetings| zoom
  paymob -->|signed webhook| nginx
  stripe -->|signed webhook| nginx
  http -.errors.-> sentry
  prom -->|scrape /metrics| http
```

Without Redis the same code runs as a single process: jobs run inline, the cache and rate limits live in memory, Socket.IO works on one instance.

## Modules

```mermaid
flowchart TB
  subgraph infra["infra/ (technical services, global)"]
    redis[redis] --- jobs[jobs] --- cache[cache] --- mail[mail] --- metrics[metrics] --- health[health] --- idempotency[idempotency]
  end

  subgraph features["modules/ (business features)"]
    auth --> users
    courses --> categories
    courses --> lessons
    lessons --> quizzes
    courses --> enrollments
    commerce --> enrollments
    commerce --> payouts
    certificates
    discussions --> enrollments
    reviews --> enrollments
    moderation --> courses & reviews & discussions & users
    notifications
    realtime --> auth & enrollments & notifications
    dashboard --> payouts
    bundles --> courses
    commerce --> bundles & affiliates
    subscriptions --> commerce & payouts
    liveSessions[live-sessions] --> enrollments
    assignments --> lessons & uploads
    analytics --> enrollments
    notes --> enrollments
    announcements --> enrollments & notifications & realtime
    home --> courses & categories
    appConfig[app-config]
    featureFlags[feature-flags]
    audit
    uploads
  end

  features -.uses.-> infra
  commerce -. "order.paid / order.refunded" .-> payouts
  commerce -. events .-> notifications
  enrollments -. "enrollment.created" .-> courses
  lessons -. "course.completed" .-> certificates
  commerce -. "order.paid / order.refunded" .-> subscriptions & affiliates
  auth -. "sessions.revoked / session.ended" .-> realtime & notifications
```

Cross-cutting pieces are global and applied declaratively: `@RequireFeature(key)` (feature flags, a guard after authentication and roles), `@Idempotent()` (an interceptor with its own table), the i18n interceptor and exception filter (every outgoing message is translated from the English text with `src/common/i18n/catalog.ar.ts`), and the 2FA guard (roles that must use two-factor authentication).

Arrows are imports of exported services; dotted arrows are domain events (`src/common/events.ts`).

**Sessions:** every sign-in opens an `auth_sessions` row (one per device) whose id travels in the access and refresh tokens (`sid`). The JWT strategy and the WebSocket gateway check it in the same query as the user, so ending a session (`session.ended`) or every session (`sessions.revoked`, with a `tokenVersion` bump) takes effect at once: sockets in the session's room disconnect, and its push devices go with it (foreign key).

**Notifications:** a notification is stored once (English, translated when read) by a job, pushed over Socket.IO, and queued for Firebase Cloud Messaging (`notifications.push`), which sends it to each device of the recipient in their language with the same deep-link `data` — unless the recipient turned that category off (`users.notificationSettings`; the inbox always keeps it). A module never reads another module's repository to change it — it calls that module's service or reacts to its events.

Each feature folder follows the same layout:

```
modules/<feature>/
  <feature>.module.ts        wiring
  <feature>.controller.ts    HTTP: routes, guards, DTOs in, entities out
  <feature>.service.ts       business rules (the only place that writes)
  *.listener.ts              reactions to domain events
  entities/                  TypeORM entities (the schema)
  dto/                       validated input (class-validator)
```

## A request

```mermaid
sequenceDiagram
  participant C as Client
  participant M as Middleware<br/>(request id, metrics, helmet, CORS)
  participant G as Guards<br/>(throttle → JWT → roles)
  participant P as ValidationPipe
  participant I as Interceptors<br/>(audit, serializer, temp files)
  participant S as Controller → Service
  participant E as EventEmitter
  participant L as Listeners
  participant Q as Job queue

  C->>M: POST /api/v1/orders/:id/refund
  M->>G: X-Request-Id, timer started
  G->>P: user = verified token + session state
  P->>I: body → RefundOrderDto (unknown fields rejected)
  I->>S: refund(id, admin, dto)
  S->>S: advisory lock, provider refund, flip status
  S->>E: emitAsync("order.refunded")
  E->>L: revoke access, ledger row, notify, email, push
  L->>Q: mail.send / notifications.deliver
  S-->>I: order
  I-->>C: JSON + audit row written
```

Errors from any step go through one exception filter: a consistent JSON body with the request id, 5xx sent to Sentry.

## Payments

```mermaid
sequenceDiagram
  participant B as Buyer
  participant API
  participant PSP as Paymob / Stripe
  B->>API: POST /orders/checkout {courseIds, coupon?, provider?}
  API->>API: price in piasters, lock per user, pending order
  API->>PSP: create hosted checkout
  API-->>B: checkoutUrl
  B->>PSP: pays
  PSP->>API: webhook (HMAC / signature verified first)
  API->>API: match signed order id, check amount & currency, markPaid (idempotent)
  API-->>B: order:updated (Socket.IO), receipt email
```

Refunds go the other way (`POST /orders/:id/refund` → provider API) or arrive as provider webhooks; both share a per-order lock. Earnings are an append-only ledger fed by these events and reconciled hourly.

Everything sold goes through this one flow, so refunds, receipts and the ledger work the same for all of it:

| Sold | Order items | Who is paid (ledger) |
| --- | --- | --- |
| A course | one item | instructor `sale` (− platform fee) |
| A bundle | one item per course, the bundle price split in proportion | instructor `sale` per course |
| A referred course (`affiliateCode`) | the item records the affiliate and the commission | affiliate `affiliate`; the instructor's `sale` is computed on the rest |
| A subscription period | one `subscription` item | when the period ends: instructor `subscription` rows, by the lessons the subscriber worked on |

## SOLID in this codebase

| Principle | Where |
| --- | --- |
| **Single responsibility** | Pricing (`commerce/pricing.service.ts`), orders (`orders.service.ts`), payment webhooks (`payments.service.ts`) and each gateway are separate classes. Stats are maintained by `courses/course-stats.service.ts`, not by the services that change data. |
| **Open/closed** | A new payment provider = a new `PaymentGateway` class registered in `commerce.module.ts`; orders and refunds don't change. A new meeting provider = a new `MeetingProvider`. New side effects of an event = a new listener (subscriptions and affiliates react to `order.paid` without the order code knowing them). |
| **Liskov substitution** | `PaymobGateway`, `StripeGateway` and `FakeGateway` are interchangeable behind `PaymentGateway`, and `ZoomProvider`, `JitsiProvider` and `LinkProvider` behind `MeetingProvider`; tests swap `UploadService` / `MailService` for subclasses that only override the provider calls. |
| **Interface segregation** | Optional capabilities stay optional: `fetchTransaction?` exists only on gateways that can look transactions up. |
| **Dependency inversion** | Services depend on injected abstractions (`PAYMENT_GATEWAYS`, `REDIS_CLIENT`, `JobsService`, `CacheService`), never on concrete SDKs or connection details. |

## Design patterns

| Pattern | Where |
| --- | --- |
| Strategy | Payment gateways; meeting providers (Zoom / Jitsi / link); storage driver (Cloudinary / S3); job driver (BullMQ / inline) |
| Registry | `PaymentGateways` (enabled providers by name); `MeetingProviders`; `FEATURES` (known feature flags and defaults) |
| Adapter | `RealtimeAdapter` (Socket.IO + Redis), `RateLimitStorage` (Redis throttler with memory fallback) |
| Observer / pub-sub | Domain events + `@OnEvent` listeners; Socket.IO rooms |
| Decorator | `@Audit()`, `@Roles()`, `@Public()`, `@CurrentUser()`, `@RequireFeature()`, `@Idempotent()` |
| Interceptor / chain of responsibility | Guards → pipes → interceptors → filter pipeline |
| Repository / unit of work | TypeORM repositories and `DataSource.transaction` |
| Template method | `UploadService` provider hooks (`pushToCloud`, `s3Put`, `fetchDerived`, ...) overridden in tests |
| Read-through cache | `CacheService.wrap()` with version-based invalidation |
| Outbox-like reconciliation | Earnings ledger rebuilt from orders hourly if an event was missed |
| Idempotency keys | `Idempotency-Key` header on creating routes (stored responses, per user); unique `(orderItemId, type)` ledger rows; unique provider transaction ids; conditional status flips ("claim" updates for reminders, reviews, cancellations) |
| Feature toggles | `FeatureFlagsService` with per-role, percentage and allow-list rollout, evaluated per request (guard) or per recipient (jobs) |
| Message catalog | English messages as keys, Arabic templates (`{0}` placeholders) or functions for enum words |

## Why not full "Clean Architecture" layers

Splitting every feature into domain / application / infrastructure layers with repository interfaces would roughly double the code for no practical gain at this size: TypeORM repositories already isolate persistence, and the parts that actually vary (providers, storage, queues) already sit behind interfaces. If a module grows complex enough to need a pure domain model, it can adopt those layers on its own without touching the others.
