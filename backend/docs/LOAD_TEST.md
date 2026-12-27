# Load test

`ops/load/load-test.mjs` hits the most used endpoints with [autocannon](https://github.com/mcollina/autocannon) and prints requests per second and latency percentiles per scenario.

## Running it

1. A throwaway database with demo data and realistic volumes:
   ```bash
   createdb lms_load
   DB_NAME=lms_load npm run migration:run
   DB_NAME=lms_load npm run seed:demo
   psql -d lms_load -f ops/load/bulk-data.sql   # 20k students, 2k courses, ~80k enrollments, 20k notifications
   ```
2. The API, built, on that database, without the per-IP rate limit (one load generator would get `429`):
   ```bash
   npm run build
   DB_NAME=lms_load THROTTLE_ENABLED=false LOG_LEVEL=warn REDIS_URL=redis://localhost:6379/5 PORT=3100 node dist/main
   ```
3. The test, from another machine if possible (the generator uses CPU too):
   ```bash
   API_URL=http://localhost:3100/api/v1 DURATION=15 CONNECTIONS=50 node ops/load/load-test.mjs
   # ONLY=catalog,my-learning to run some scenarios
   ```

## Results

One API process (Node is single-threaded) on a **2 vCPU container shared with Postgres, Redis and the load generator**, 50 connections, 10 s per scenario, after the fixes below:

| Scenario                                         | req/s | p50 ms | p99 ms |
| ------------------------------------------------ | ----: | -----: | -----: |
| `GET /health` (database + Redis ping)            |   604 |     74 |    168 |
| `GET /courses` (catalog, cached)                 |   521 |     92 |    165 |
| `GET /courses?search=`                           |   510 |     90 |    172 |
| `GET /courses?page=50`                           |   553 |     83 |    158 |
| `GET /courses/:slug` anonymous (cached)          |  1348 |     34 |     68 |
| `GET /courses/:slug` signed in                   |   288 |    169 |    263 |
| `GET /categories` (cached)                       |  1356 |     34 |     73 |
| `GET /enrollments/me` (My learning)              |   141 |    339 |    693 |
| `GET /lessons/:id` (records "continue learning") |   191 |    243 |    686 |
| `GET /notifications/me` (20k notifications)      |   239 |    200 |    354 |
| `GET /courses/:id/progress`                      |   285 |    172 |    345 |
| `POST /orders/quote`                             |   383 |    124 |    222 |

No errors in any scenario. A CPU profile under load showed the API process idle 20% of the time: on this machine the limit is the shared CPU (Postgres and the generator), not a hot spot in the code. Expect several times these figures per API replica on a dedicated server; scale out with `API_REPLICAS` (see the README, Deployment).

## What the test found (fixed)

- **Notification inbox:** only indexed by `(userId, isRead)`, so the newest-first page scanned and sorted all of a user's notifications. Index `(userId, createdAt)` added: 151 → 239 req/s with 20,000 notifications.
- **My learning:** paging with joins made TypeORM run an extra `DISTINCT` query; every join is many-to-one, so plain `OFFSET` / `LIMIT` is used: 124 → 141 req/s.
- **Course page for signed-in users** was computed from scratch (about six queries); it now reuses the cached public page and only adds what depends on the viewer (enrollment, wishlist, lesson locks): 200 → 288 req/s. Owners, admins and pages the public can't see are still computed in full.
