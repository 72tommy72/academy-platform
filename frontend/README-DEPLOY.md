# Deploying the frontend to Vercel

The app is a Vite + React single-page app. It talks to the Academy API over
HTTP and has no server of its own.

## 1. Build settings

| Setting | Value |
| --- | --- |
| Framework preset | Vite |
| Install command | `npm ci` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node version | 20.x or newer |

`vercel.json` in the repo root already sets the build command, the output
directory and the single-page-app rewrite (every path serves `index.html`, so a
deep link like `/courses/xyz` or `/certificates/LMS-XXXX-XXXX` loads).

## 2. Environment variables (frontend)

Set these in Vercel → Project → Settings → Environment Variables, then
**redeploy**: Vite bakes them in at build time, so a change needs a new build.

| Name | Required | Where the value comes from |
| --- | --- | --- |
| `VITE_API_BASE` | Yes for a hosted API | The API's public base URL including the prefix, for example `https://academy-api.onrender.com/api/v1`. This is the API's own `APP_URL` plus `/api/v1`. Leave it unset only if you proxy `/api/v1` to the API from the same domain. |
| `VITE_APP_VERSION` | No | Shown on the support page. Use the release tag, e.g. `2.4.1`. |

## 3. Environment variables (API, not Vercel)

These belong to the API deployment, and one of them decides whether printed
certificate QR codes work.

| Name | Value |
| --- | --- |
| `FRONTEND_URL` | **The Vercel production URL, exactly, with `https://` and no trailing slash** — for example `https://academy.vercel.app`. Every certificate QR code and every printed verification link embeds this value at the moment the PDF is generated, so if it says `http://localhost:5173` the codes on paper point at a machine that does not exist. Set it before issuing any certificate, and re-issue certificates that were printed with the old value. |
| `APP_URL` | The API's own public URL, e.g. `https://academy-api.onrender.com`. Used to build API links in the UI. |
| `CORS_ORIGINS` (or the project's equivalent) | The same Vercel URL, so the browser may call the API. |

The PDF itself only prints a verification URL when that host is public: with
`FRONTEND_URL` still on localhost the document prints the QR code and the
"scan to verify" line, and no dead address.

## 4. After the first deploy

1. Open the site, sign in with a seeded account, and load a course page.
2. Open a certificate verification link in a private window with no session:
   `/certificates/<code>`. It must answer without asking for a login.
3. Download a certificate PDF and scan its QR code with a phone. It must open
   the same verification page on the deployed domain.

## 5. Notes on recent changes

- Courses carry an English title (`titleEn`). The course editor shows it under
  the Arabic title and requires it whenever the title is in Arabic, because the
  English certificate prints it. The English certificate falls back to the
  course's own title only when no English title exists at all.
- Admin order detail shows each line's affiliate commission, the amount the
  affiliate earned on that line. It is buyer-private: the API returns it only
  to admins, and checkout computes it from the referral code the buyer arrived
  with.
