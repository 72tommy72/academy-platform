-- Load-test data on top of `npm run seed:demo`, for a THROWAWAY database
-- (e.g. DB_NAME=lms_load). Adds 20,000 students, 2,000 published courses
-- with 3 lessons each, ~80,000 enrollments and 20,000 notifications for
-- mona@demo.lms.local. Run once:
--   psql -h localhost -U postgres -d lms_load -f ops/load/bulk-data.sql
BEGIN;

-- Students (same password as the demo accounts)
INSERT INTO users (email, "userName", password, role, "isConfirmed", locale)
SELECT 'load' || i || '@load.test', 'Load student ' || i,
       (SELECT password FROM users WHERE email = 'mona@demo.lms.local'),
       'student', true, CASE WHEN i % 2 = 0 THEN 'ar' ELSE 'en' END
  FROM generate_series(1, 20000) i;

-- Courses: copies of the demo courses with their own titles and slugs
INSERT INTO courses (title, subtitle, description, slug, "categoryId", "teacherId",
                     level, language, price, currency, status, "publishedAt",
                     "ratingAverage", "ratingCount", "studentsCount", "lessonsCount")
SELECT 'Load course ' || i || ' — ' || c.title, c.subtitle, c.description,
       'load-course-' || i, c."categoryId", c."teacherId", c.level, c.language,
       (i % 10) * 100, c.currency, 'published', now() - (i || ' hours')::interval,
       round((3 + random() * 2)::numeric, 2), (random() * 500)::int,
       0, 3
  FROM generate_series(1, 2000) i
  JOIN LATERAL (
    SELECT * FROM courses WHERE slug NOT LIKE 'load-course-%'
     ORDER BY id OFFSET (i % 4) LIMIT 1) c ON true;

INSERT INTO sections (title, "order", "courseId")
SELECT 'Section 1', 0, id FROM courses WHERE slug LIKE 'load-course-%';

INSERT INTO lessons (title, content, "order", "courseId", "sectionId", type, "durationSeconds")
SELECT 'Lesson ' || n, 'Some useful content for lesson ' || n, n - 1, s."courseId", s.id,
       'article', 300
  FROM sections s JOIN courses c ON c.id = s."courseId" AND c.slug LIKE 'load-course-%'
  CROSS JOIN generate_series(1, 3) n;

-- Each load student in 5 courses
INSERT INTO enrollments ("studentId", "courseId", "progressPercent", "lastAccessedAt")
SELECT u.id, c.id, (random() * 100)::int, now() - (random() * 30 || ' days')::interval
  FROM users u
  CROSS JOIN LATERAL (
    SELECT id FROM courses
     WHERE slug LIKE 'load-course-%'
       AND hashtext(u.id::text || id::text) % 400 = 0
     LIMIT 5) c
 WHERE u.email LIKE '%@load.test'
ON CONFLICT DO NOTHING;

-- mona: 50 more courses and a long notification history
INSERT INTO enrollments ("studentId", "courseId", "lastAccessedAt")
SELECT (SELECT id FROM users WHERE email = 'mona@demo.lms.local'), id,
       now() - (random() * 30 || ' days')::interval
  FROM courses WHERE slug LIKE 'load-course-%' ORDER BY slug LIMIT 50
ON CONFLICT DO NOTHING;

INSERT INTO notifications (title, message, "userId", "isRead", "createdAt", data)
SELECT 'New lesson available', '"Lesson ' || i || '" was added to "Load course".',
       (SELECT id FROM users WHERE email = 'mona@demo.lms.local'), i % 3 <> 0,
       now() - (i || ' minutes')::interval, '{"type": "course"}'::jsonb
  FROM generate_series(1, 20000) i;

UPDATE courses c SET "studentsCount" = x.n
  FROM (SELECT "courseId", COUNT(*)::int n FROM enrollments GROUP BY "courseId") x
 WHERE x."courseId" = c.id;

COMMIT;
ANALYZE;
