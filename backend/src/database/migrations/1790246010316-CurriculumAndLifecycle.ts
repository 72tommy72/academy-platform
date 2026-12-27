import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 3: course lifecycle, sections, lesson types, per-lesson progress,
 * denormalised course stats. Existing data is carried over:
 *  - published courses (isPublished = true) become status "published"
 *  - every course with lessons gets a "Course content" section holding them
 *  - old per-course progress is copied onto the enrollment, then dropped
 *  - slugs and stats are computed for existing courses
 */
export class CurriculumAndLifecycle1790246010316 implements MigrationInterface {
  name = 'CurriculumAndLifecycle1790246010316';

  public async up(q: QueryRunner): Promise<void> {
    // ----- New tables -------------------------------------------------------
    await q.query(
      `CREATE TABLE "sections" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "title" character varying(200) NOT NULL, "order" integer NOT NULL DEFAULT '0', "courseId" uuid NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_f9749dd3bffd880a497d007e450" PRIMARY KEY ("id"))`,
    );
    await q.query(
      `CREATE INDEX "IDX_b19ba73ffb3a48f1c53f3604a4" ON "sections" ("courseId", "order") `,
    );
    await q.query(
      `CREATE TABLE "lesson_progress" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "studentId" uuid NOT NULL, "lessonId" uuid NOT NULL, "courseId" uuid NOT NULL, "completed" boolean NOT NULL DEFAULT false, "completedAt" TIMESTAMP WITH TIME ZONE, "lastPositionSeconds" integer NOT NULL DEFAULT '0', "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_lesson_progress_student_lesson" UNIQUE ("studentId", "lessonId"), CONSTRAINT "PK_e6223ebbc5f8f5fce40e0193de1" PRIMARY KEY ("id"))`,
    );
    await q.query(
      `CREATE INDEX "IDX_1d6c2300bb0161c40ec8e7968f" ON "lesson_progress" ("studentId", "courseId") `,
    );

    // ----- Uploads: purpose -------------------------------------------------
    await q.query(
      `ALTER TABLE "uploads" ADD "purpose" character varying(30) NOT NULL DEFAULT 'general'`,
    );
    await q.query(
      `UPDATE "uploads" SET "purpose" = 'lesson_video' WHERE "resourceType" = 'video' AND "lessonId" IS NOT NULL`,
    );

    // ----- Courses: new columns ---------------------------------------------
    await q.query(`ALTER TABLE "courses" ADD "slug" character varying(220)`);
    await q.query(
      `ALTER TABLE "courses" ADD "subtitle" character varying(300)`,
    );
    await q.query(
      `CREATE TYPE "public"."courses_level_enum" AS ENUM('beginner', 'intermediate', 'advanced', 'all_levels')`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "level" "public"."courses_level_enum" NOT NULL DEFAULT 'all_levels'`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "language" character varying(5) NOT NULL DEFAULT 'ar'`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "price" numeric(10,2) NOT NULL DEFAULT '0'`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "currency" character varying(3) NOT NULL DEFAULT 'EGP'`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "requirements" text array NOT NULL DEFAULT '{}'`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "outcomes" text array NOT NULL DEFAULT '{}'`,
    );
    await q.query(
      `CREATE TYPE "public"."courses_status_enum" AS ENUM('draft', 'pending_review', 'published', 'rejected', 'archived')`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "status" "public"."courses_status_enum" NOT NULL DEFAULT 'draft'`,
    );
    await q.query(`ALTER TABLE "courses" ADD "reviewNote" text`);
    await q.query(
      `ALTER TABLE "courses" ADD "submittedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "publishedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "ratingAverage" numeric(3,2) NOT NULL DEFAULT '0'`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "ratingCount" integer NOT NULL DEFAULT '0'`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "studentsCount" integer NOT NULL DEFAULT '0'`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "lessonsCount" integer NOT NULL DEFAULT '0'`,
    );
    await q.query(
      `ALTER TABLE "courses" ADD "totalDurationSeconds" integer NOT NULL DEFAULT '0'`,
    );

    // Data: lifecycle + slugs
    await q.query(
      `UPDATE "courses" SET "status" = 'published', "publishedAt" = "updatedAt" WHERE "isPublished" = true`,
    );
    await q.query(
      `UPDATE "courses" SET "slug" =
         COALESCE(NULLIF(LEFT(TRIM(BOTH '-' FROM REGEXP_REPLACE(LOWER("title"), '[^a-z0-9]+', '-', 'g')), 200), ''), 'course')
         || '-' || LEFT(REPLACE("id"::text, '-', ''), 6)`,
    );
    await q.query(`ALTER TABLE "courses" ALTER COLUMN "slug" SET NOT NULL`);
    await q.query(`DROP INDEX "public"."IDX_da5e61f3ca4cc8ef1e293fea23"`);
    await q.query(`ALTER TABLE "courses" DROP COLUMN "isPublished"`);

    // ----- Lessons: type + section -----------------------------------------
    await q.query(
      `CREATE TYPE "public"."lessons_type_enum" AS ENUM('video', 'article')`,
    );
    await q.query(
      `ALTER TABLE "lessons" ADD "type" "public"."lessons_type_enum" NOT NULL DEFAULT 'video'`,
    );
    // Lessons without a video but with text were articles.
    await q.query(
      `UPDATE "lessons" SET "type" = 'article' WHERE "videoUrl" IS NULL AND COALESCE("content", '') <> ''`,
    );
    await q.query(`ALTER TABLE "lessons" ADD "sectionId" uuid`);
    await q.query(
      `INSERT INTO "sections" ("courseId", "title", "order")
       SELECT DISTINCT "courseId", 'Course content', 0 FROM "lessons"`,
    );
    await q.query(
      `UPDATE "lessons" l SET "sectionId" = s."id" FROM "sections" s WHERE s."courseId" = l."courseId"`,
    );
    await q.query(
      `ALTER TABLE "lessons" ALTER COLUMN "sectionId" SET NOT NULL`,
    );
    await q.query(`DROP INDEX "public"."IDX_d6dd086eced65901723c1f5753"`);

    // ----- Enrollments: progress summary ------------------------------------
    await q.query(
      `ALTER TABLE "enrollments" ADD "progressPercent" smallint NOT NULL DEFAULT '0'`,
    );
    await q.query(
      `ALTER TABLE "enrollments" ADD "completedLessonsCount" integer NOT NULL DEFAULT '0'`,
    );
    await q.query(`ALTER TABLE "enrollments" ADD "lastLessonId" uuid`);
    await q.query(
      `ALTER TABLE "enrollments" ADD "lastAccessedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await q.query(
      `UPDATE "enrollments" e SET "progressPercent" = p."percentage", "lastAccessedAt" = p."updatedAt"
       FROM "progress" p WHERE p."studentId" = e."studentId" AND p."courseId" = e."courseId"`,
    );
    await q.query(`DROP TABLE "progress"`);

    // ----- Stats for existing courses ---------------------------------------
    await q.query(
      `UPDATE "courses" c SET
         "lessonsCount" = (SELECT COUNT(*) FROM "lessons" l WHERE l."courseId" = c."id"),
         "totalDurationSeconds" = (SELECT COALESCE(SUM("durationSeconds"), 0) FROM "lessons" l WHERE l."courseId" = c."id"),
         "studentsCount" = (SELECT COUNT(*) FROM "enrollments" e WHERE e."courseId" = c."id"),
         "ratingCount" = (SELECT COUNT(*) FROM "reviews" r WHERE r."courseId" = c."id"),
         "ratingAverage" = COALESCE((SELECT ROUND(AVG("rating")::numeric, 2) FROM "reviews" r WHERE r."courseId" = c."id"), 0)`,
    );

    // ----- Indexes & foreign keys -------------------------------------------
    await q.query(
      `CREATE INDEX "IDX_6dc4890fa16a7a866b6144f492" ON "lessons" ("sectionId") `,
    );
    await q.query(
      `CREATE INDEX "IDX_1a9ff2409a84c76560ae8a9259" ON "lessons" ("courseId") `,
    );
    await q.query(
      `CREATE INDEX "IDX_312439b1de3c1dcaed6ae6ddd9" ON "lessons" ("sectionId", "order") `,
    );
    await q.query(
      `CREATE UNIQUE INDEX "IDX_a3bb2d01cfa0f95bc5e034e1b7" ON "courses" ("slug") `,
    );
    await q.query(
      `CREATE INDEX "IDX_889f2701163f86b2faf62a6247" ON "courses" ("status") `,
    );
    await q.query(
      `ALTER TABLE "sections" ADD CONSTRAINT "FK_0fc0dc8ce98e7dc47c273f85e3d" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await q.query(
      `ALTER TABLE "lessons" ADD CONSTRAINT "FK_6dc4890fa16a7a866b6144f4929" FOREIGN KEY ("sectionId") REFERENCES "sections"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await q.query(
      `ALTER TABLE "lesson_progress" ADD CONSTRAINT "FK_4acd3150e1ad2b6db8448a89348" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await q.query(
      `ALTER TABLE "lesson_progress" ADD CONSTRAINT "FK_df13299d2740b302dd44a368df9" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await q.query(
      `ALTER TABLE "enrollments" ADD CONSTRAINT "FK_8e5fc231d436f2848a9b5c761b3" FOREIGN KEY ("lastLessonId") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    // Recreate the old per-course progress table from the enrollments.
    await q.query(
      `CREATE TABLE "progress" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "studentId" uuid NOT NULL, "courseId" uuid NOT NULL, "percentage" smallint NOT NULL DEFAULT '0', "completed" boolean NOT NULL DEFAULT false, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_progress_student_course" UNIQUE ("studentId", "courseId"), CONSTRAINT "PK_79abdfd87a688f9de756a162b6f" PRIMARY KEY ("id"))`,
    );
    await q.query(
      `ALTER TABLE "progress" ADD CONSTRAINT "FK_a57e1ee7d3d712ed9427b821ba3" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await q.query(
      `ALTER TABLE "progress" ADD CONSTRAINT "FK_cb4d1477194c4ba8cf55bb6eb4b" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await q.query(
      `INSERT INTO "progress" ("studentId", "courseId", "percentage", "completed")
       SELECT "studentId", "courseId", "progressPercent", "completed" FROM "enrollments"`,
    );

    await q.query(
      `ALTER TABLE "courses" ADD "isPublished" boolean NOT NULL DEFAULT false`,
    );
    await q.query(
      `UPDATE "courses" SET "isPublished" = ("status" = 'published')`,
    );
    await q.query(
      `CREATE INDEX "IDX_da5e61f3ca4cc8ef1e293fea23" ON "courses" ("isPublished") `,
    );

    await q.query(
      `ALTER TABLE "enrollments" DROP CONSTRAINT "FK_8e5fc231d436f2848a9b5c761b3"`,
    );
    await q.query(
      `ALTER TABLE "lesson_progress" DROP CONSTRAINT "FK_df13299d2740b302dd44a368df9"`,
    );
    await q.query(
      `ALTER TABLE "lesson_progress" DROP CONSTRAINT "FK_4acd3150e1ad2b6db8448a89348"`,
    );
    await q.query(
      `ALTER TABLE "lessons" DROP CONSTRAINT "FK_6dc4890fa16a7a866b6144f4929"`,
    );
    await q.query(
      `ALTER TABLE "sections" DROP CONSTRAINT "FK_0fc0dc8ce98e7dc47c273f85e3d"`,
    );
    await q.query(`DROP INDEX "public"."IDX_889f2701163f86b2faf62a6247"`);
    await q.query(`DROP INDEX "public"."IDX_a3bb2d01cfa0f95bc5e034e1b7"`);
    await q.query(`DROP INDEX "public"."IDX_312439b1de3c1dcaed6ae6ddd9"`);
    await q.query(`DROP INDEX "public"."IDX_1a9ff2409a84c76560ae8a9259"`);
    await q.query(`DROP INDEX "public"."IDX_6dc4890fa16a7a866b6144f492"`);

    await q.query(`ALTER TABLE "enrollments" DROP COLUMN "lastAccessedAt"`);
    await q.query(`ALTER TABLE "enrollments" DROP COLUMN "lastLessonId"`);
    await q.query(
      `ALTER TABLE "enrollments" DROP COLUMN "completedLessonsCount"`,
    );
    await q.query(`ALTER TABLE "enrollments" DROP COLUMN "progressPercent"`);

    for (const column of [
      'totalDurationSeconds',
      'lessonsCount',
      'studentsCount',
      'ratingCount',
      'ratingAverage',
      'publishedAt',
      'submittedAt',
      'reviewNote',
      'status',
      'outcomes',
      'requirements',
      'currency',
      'price',
      'language',
      'level',
      'subtitle',
      'slug',
    ]) {
      await q.query(`ALTER TABLE "courses" DROP COLUMN "${column}"`);
    }
    await q.query(`DROP TYPE "public"."courses_status_enum"`);
    await q.query(`DROP TYPE "public"."courses_level_enum"`);

    await q.query(`ALTER TABLE "lessons" DROP COLUMN "sectionId"`);
    await q.query(`ALTER TABLE "lessons" DROP COLUMN "type"`);
    await q.query(`DROP TYPE "public"."lessons_type_enum"`);
    await q.query(
      `CREATE INDEX "IDX_d6dd086eced65901723c1f5753" ON "lessons" ("courseId", "order") `,
    );
    await q.query(`ALTER TABLE "uploads" DROP COLUMN "purpose"`);

    await q.query(`DROP INDEX "public"."IDX_1d6c2300bb0161c40ec8e7968f"`);
    await q.query(`DROP TABLE "lesson_progress"`);
    await q.query(`DROP INDEX "public"."IDX_b19ba73ffb3a48f1c53f3604a4"`);
    await q.query(`DROP TABLE "sections"`);
  }
}
