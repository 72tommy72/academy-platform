# Going live

The automated tests replace every outside service (Paymob, Stripe, Cloudinary, Firebase, Zoom, Google, GitHub, SMTP) with test doubles at its boundary: signatures, amounts and flows are checked, but nothing has talked to the real services yet. Before real people use the platform, go through this list once with **sandbox / test accounts**, on a server reachable from the internet (`APP_URL` must be a public https URL: payment webhooks and Cloudinary notifications are sent to it).

Tick each box on the staging server, then again with live keys right after the production deploy.

## 0. Server

- [ ] `NODE_ENV=production`, `APP_URL=https://api.<domain>`, `FRONTEND_URL=https://<domain>`, `CORS_ORIGINS=https://<domain>` (plus the admin / instructor web app origins).
- [ ] Long random secrets, all different: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `TWO_FACTOR_ENCRYPTION_KEY` (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
- [ ] `REDIS_URL`, `TRUST_PROXY=1` behind Nginx, `METRICS_TOKEN`, `SENTRY_DSN`.
- [ ] `DB_RUN_MIGRATIONS=true` (or `npm run migration:run:prod`) — the log ends with the last migration.
- [ ] `npm run seed:admin:prod` with `ADMIN_EMAIL` / `ADMIN_PASSWORD`, log in, and turn on two-factor authentication (required for admins in production).
- [ ] `GET /api/v1/health` → `ok` with the database and Redis `up`.
- [ ] Daily Postgres backups, and one restore tried on another database.

## 0.1 What the apps show

- [ ] `SUPPORT_EMAIL` and/or `SUPPORT_WHATSAPP` (the "Contact support" buttons), `TERMS_URL`, `PRIVACY_URL`, `REFUND_POLICY_URL` → `GET /api/v1/app/config` returns them.
- [ ] `REFUND_REQUEST_DAYS` matches the refund policy you publish (at most `EARNINGS_HOLD_DAYS`).
- [ ] Once the apps are in the stores: `APP_STORE_URL`, `PLAY_STORE_URL`; raise `MIN_APP_VERSION_IOS` / `MIN_APP_VERSION_ANDROID` when an old app version must stop working.
- [ ] Home screen: at least one banner (`POST /admin/banners`, image uploaded with `POST /uploads`) and a few featured courses (`PUT /admin/featured-courses`).

## 1. Email (SMTP)

- [ ] `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` (a domain you own).
- [ ] SPF, DKIM and DMARC records for that domain (your email provider shows them).
- [ ] Register a new account → the activation email arrives (not in spam) and its link opens `FRONTEND_URL/activate/...`.
- [ ] Forgot password → the 6-digit code arrives; the Arabic version when the account's language is `ar`.
- [ ] Change the email of a test account → the code arrives at the new address, the warning at the old one.
- [ ] Buy a course as a gift for another address → the gift email arrives with a working link and code.

## 2. Paymob (test mode)

- [ ] In the Paymob dashboard (test mode): secret key, public key, HMAC secret, integration ids of the card and wallet methods → `PAYMENT_PROVIDER=paymob`, `PAYMOB_*`. Optional `PAYMOB_API_KEY` for dashboard refunds.
- [ ] Buy a paid course: `POST /orders/checkout` → open `checkoutUrl` → pay with a Paymob **test card** → you come back to `FRONTEND_URL/checkout/result?orderId=…`, the order is `paid` within seconds, the course is in "My learning", the receipt email arrives, `GET /orders/:id/receipt` downloads the PDF.
- [ ] A declined test card → the order is `failed`, no access.
- [ ] Refund request: ask from the buyer's account (`POST /orders/:id/refund-request`), approve from the admin's (`POST /admin/refund-requests/:id/approve`) → the money goes back through Paymob, access is removed.
- [ ] A wallet payment (if enabled) → `paid`.
- [ ] Refund from the admin: `POST /orders/:id/refund` → `refunded` (or `refundPending: true` until Paymob settles; test mode may refuse refunds before settlement — then try `manual: true`).
- [ ] Refund from the Paymob dashboard → with `PAYMOB_API_KEY` the order becomes `refunded`; without it the admins get "Order needs attention" (`GET /orders?needsAttention=true`).
- [ ] In the server logs, no `HMAC` error for these webhooks.

## 3. Stripe (test mode)

- [ ] Test secret key → `STRIPE_SECRET_KEY=sk_test_…`; a webhook endpoint `APP_URL/api/v1/payments/stripe/webhook` with `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded` → `STRIPE_WEBHOOK_SECRET`.
- [ ] Your Stripe account accepts the course currency (EGP by default).
- [ ] Checkout with `{ provider: "stripe" }` → card `4242 4242 4242 4242` → `paid`; `4000 0027 6000 3184` (3-D Secure) → `paid` after the challenge; `4000 0000 0000 0002` → declined.
- [ ] Refund from the admin → `refunded`; a partial refund in the Stripe dashboard → "Order needs attention".
- [ ] Stripe dashboard → Webhooks → every event delivered with `200`.

## 4. Cloudinary (videos and images)

- [ ] `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_VIDEO_DELIVERY=authenticated`.
- [ ] Upload a course thumbnail (`POST /uploads`) and a profile picture (`POST /users/me/avatar`) → the URLs open; `avatarVariants` are face-cropped squares.
- [ ] A lesson video by direct upload: `POST /lessons/:id/video/upload-url` → the browser uploads → `PUT /lessons/:id/video` → `hlsStatus: processing` and `videoUrl` plays.
- [ ] Within a few minutes Cloudinary's notification reaches `APP_URL/api/v1/uploads/cloudinary/notifications` → `hlsStatus: ready` and `hlsUrl` plays (HLS, several qualities). If it stays `processing`, check that `APP_URL` is reachable from the internet; the 10-minute check will mark it ready anyway.
- [ ] A student not enrolled gets no video URL; the signed URLs stop working after they expire.
- [ ] Assignment files (private): the signed link opens for the student and the instructor, and expires after 15 minutes.

## 5. Push notifications (Firebase)

- [ ] Firebase project → add the Android app (and iOS with an APNs key, and a web app if the site uses push) → Project settings → Service accounts → Generate new private key → `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` (in quotes, `\n` for new lines).
- [ ] The app registers its token: `POST /notifications/devices` answers `pushEnabled: true`.
- [ ] Enroll in a course → the phone shows "Enrollment confirmed" in the account's language; tapping it opens the course (`data.type = course`).
- [ ] The iOS badge shows the unread count.
- [ ] Log out on the phone → no more pushes to it; logged in on another device → pushes go there.
- [ ] Turn off "Courses" pushes in the settings (`PATCH /notifications/settings`) → the next course notification stays in the inbox only.

## 6. Zoom (live sessions, optional)

- [ ] Zoom Marketplace → Server-to-Server OAuth app with the scopes to create, update and delete meetings (`meeting:write:admin`, `meeting:read:admin` or their granular equivalents) → `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`, `ZOOM_USER_ID` (the host).
- [ ] Schedule a session → the meeting appears in the host's Zoom account; reschedule → it moves; cancel → it is deleted.
- [ ] 15 minutes before the start an enrolled student gets the join link; the instructor gets the host link.
- [ ] Without Zoom, sessions use Jitsi (`JITSI_BASE_URL`); check a room opens.

## 7. Google and GitHub sign-in (optional)

- [ ] Google Cloud → OAuth client (web, and Android / iOS for the apps) → `GOOGLE_CLIENT_ID` (the web client id the apps request the ID token for).
- [ ] GitHub → OAuth app (the frontend exchanges the code for the access token).
- [ ] Sign in with each; a new account created with `role: instructor` can create courses.

## 8. Monitoring

- [ ] Sentry receives a test error (e.g. temporarily point a route at a missing table on staging).
- [ ] `docker compose --profile monitoring up` → Grafana "LMS API" dashboard shows traffic; Prometheus alerts are loaded.
- [ ] `GET /api/v1/metrics` without the token → `401`.

## 9. Before announcing

- [ ] Load test on the production-sized server (see [LOAD_TEST.md](LOAD_TEST.md)) and choose `API_REPLICAS`.
- [ ] A security review / penetration test by a person, if the platform handles real money from the first day.
- [ ] Demo data never seeded in production (the seed refuses without `DEMO_PASSWORD` and `--force`).
- [ ] Legal texts (terms, privacy, refund policy) linked from the apps; if you sell as a registered company in Egypt, check whether your sales must also be issued as electronic receipts through the Egyptian Tax Authority — the PDF receipt is a customer receipt, not an ETA e-receipt.
