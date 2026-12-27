# Academy — web frontend (first slice)

React 18 + TypeScript + Vite + Tailwind, bilingual (Arabic RTL default, English LTR), talking to the
NestJS API in `../api` through `src/lib/api.ts`. No mock data: every screen reads the real endpoints.

## Run

```bash
npm install
npm run dev        # http://127.0.0.1:5173  (proxies /api to http://127.0.0.1:3000)
npm run build      # type-check + production bundle
```

The API must be running on port 3000 with the demo data (`npm run seed:demo` in the API repo).
Demo accounts (password `Passw0rd!`): `mona@demo.lms.local` (student), `sara@demo.lms.local`
(instructor), `admin@academy.dev` (admin).

## Layout

```
src/lib/api.ts        typed client: token refresh, one function per endpoint, all API types
src/lib/i18n.tsx      every UI string in ar + en, sets <html lang dir>
src/lib/format.ts     money (Western digits, "1,200 EGP"), dates, durations, relative time
src/components/ui.tsx design-system primitives (buttons, fields, tabs, modal, sheet, table, toasts)
src/components/CourseCard.tsx  course card, list row, cover (uploaded image or generated tile), price tag
src/layouts/          StudentShell (top bar + phone tab bar), ConsoleShell (sidebar, RTL-aware)
src/pages/            screens
```

## Screens in this slice (16 of the 112 in the Stitch pack)

| Stitch group | Screens | Route |
| --- | --- | --- |
| 1 — Welcome & auth | Sign up, Log in | `/signup`, `/login` |
| 4 — Home, search, course | Home, Search & filters, Search results, Course details | `/`, `/search`, `/courses/:slug` |
| 6 — Checkout & orders | Checkout, Payment result, My orders, Order details / receipt | `/cart`, `/checkout/result`, `/orders`, `/orders/:id` |
| 7 — Learning | My learning | `/my-learning` |
| 13 — Instructor studio | Dashboard, My courses | `/instructor`, `/instructor/courses` |
| 18 — Admin console | Dashboard, Course review queue, Users | `/admin`, `/admin/review`, `/admin/users` |

Supporting screens that the design pack also needs but that are not part of the 112: profile,
notifications, live sessions list, forgot password, 404.

## Notes

- Course covers: the demo courses have no uploaded thumbnail (uploads need Cloudinary/S3 keys), so
  `CourseCover` draws a deterministic tile from the title and category instead of a stock photo.
- Payments: `GET /payments/providers` decides what checkout offers. With `PAYMENT_PROVIDER=fake`
  (development) the app completes the local gateway in place; with Paymob/Stripe it redirects to the
  provider's hosted page and returns to `/checkout/result?orderId=…`.
- Receipts: `GET /orders/:id/receipt` returns a PDF; the button downloads it with the auth header.
- Not built yet (next slices): lesson player and curriculum progress, quizzes and assignments, Q&A,
  live sessions UI, certificates, wishlist page, subscription plans, bundles, affiliate, earnings and
  payouts, refunds, 2FA, course builder (sections/lessons/quiz editors), admin orders/payouts/reports/
  audit log/settings, the admin home-screen and banner editors.
