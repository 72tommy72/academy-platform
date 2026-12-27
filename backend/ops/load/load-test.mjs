/**
 * Load test of the most used endpoints, against a running API seeded with
 * `npm run seed:demo` (and, for realistic volumes, ops/load/bulk-data.sql).
 *
 *   API_URL=http://localhost:3000/api/v1 node ops/load/load-test.mjs
 *
 * Options (env): DURATION (seconds per scenario, default 15), CONNECTIONS
 * (default 50), ONLY (comma-separated scenario names).
 * Run the API with THROTTLE_ENABLED=false: the per-IP rate limit would
 * otherwise answer 429 to a single load generator.
 */
import autocannon from 'autocannon';

const API = process.env.API_URL ?? 'http://localhost:3000/api/v1';
const DURATION = Number(process.env.DURATION ?? 15);
const CONNECTIONS = Number(process.env.CONNECTIONS ?? 50);
const ONLY = (process.env.ONLY ?? '').split(',').filter(Boolean);

async function json(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok)
    throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status}`);
  return res.json();
}

const login = (email) =>
  json('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password: process.env.DEMO_PASSWORD ?? 'Passw0rd!',
    }),
  });

async function main() {
  const mona = await login('mona@demo.lms.local');
  const auth = { Authorization: `Bearer ${mona.accessToken}` };
  const catalog = await json('/courses?limit=20');
  const course = catalog.data[0];
  const paid = catalog.data.find((c) => c.price > 0) ?? course;
  const mine = await json('/enrollments/me?limit=1', { headers: auth });
  const enrolledCourseId = mine.data[0].courseId;
  const curriculum = await json(`/courses/${enrolledCourseId}/curriculum`, {
    headers: auth,
  });
  const lessonId = curriculum[0].lessons[0].id;

  const scenarios = [
    { name: 'health', path: '/health' },
    { name: 'catalog', path: '/courses?limit=20' },
    { name: 'catalog-search', path: '/courses?search=course&limit=20' },
    { name: 'catalog-page-50', path: '/courses?limit=20&page=50' },
    // Slugs can be Arabic: encoded like a browser would
    {
      name: 'course-page',
      path: `/courses/${encodeURIComponent(course.slug)}`,
    },
    {
      name: 'course-page-signed-in',
      path: `/courses/${encodeURIComponent(course.slug)}`,
      headers: auth,
    },
    { name: 'categories', path: '/categories' },
    { name: 'my-learning', path: '/enrollments/me?limit=20', headers: auth },
    { name: 'lesson', path: `/lessons/${lessonId}`, headers: auth },
    {
      name: 'notifications',
      path: '/notifications/me?limit=20',
      headers: auth,
    },
    {
      name: 'progress',
      path: `/courses/${enrolledCourseId}/progress`,
      headers: auth,
    },
    {
      name: 'quote',
      path: '/orders/quote',
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ courseIds: [paid.id] }),
    },
  ].filter((s) => !ONLY.length || ONLY.includes(s.name));

  const rows = [];
  for (const s of scenarios) {
    const result = await autocannon({
      url: `${API}${s.path}`,
      method: s.method ?? 'GET',
      headers: s.headers,
      body: s.body,
      connections: CONNECTIONS,
      duration: DURATION,
    });
    const errors = result.errors + result.timeouts + result.non2xx;
    rows.push({
      scenario: s.name,
      'req/s': Math.round(result.requests.average),
      'p50 ms': result.latency.p50,
      'p97.5 ms': result.latency.p97_5,
      'p99 ms': result.latency.p99,
      errors,
    });
    process.stdout.write(
      `${s.name}: ${Math.round(result.requests.average)} req/s, p99 ${result.latency.p99} ms, errors ${errors}\n`,
    );
  }
  console.log(
    `\n${CONNECTIONS} connections, ${DURATION} s per scenario, ${API}`,
  );
  console.table(rows);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
