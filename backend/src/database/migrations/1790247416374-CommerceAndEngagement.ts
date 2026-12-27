import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 4: orders & coupons, wishlist, certificates, quizzes, Q&A,
 * protected video delivery and full-text course search.
 */
export class CommerceAndEngagement1790247416374 implements MigrationInterface {
  name = 'CommerceAndEngagement1790247416374';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "quiz_questions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "lessonId" uuid NOT NULL, "prompt" text NOT NULL, "options" jsonb NOT NULL, "correctOptionIds" text array NOT NULL, "multiple" boolean NOT NULL DEFAULT false, "explanation" text, "order" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_ec0447fd30d9f5c182e7653bfd3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_936e5916560d05374b6bfad095" ON "quiz_questions" ("lessonId", "order") `,
    );
    await queryRunner.query(
      `CREATE TABLE "quiz_attempts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "lessonId" uuid NOT NULL, "studentId" uuid NOT NULL, "courseId" uuid NOT NULL, "answers" jsonb NOT NULL, "score" smallint NOT NULL, "correctCount" smallint NOT NULL, "questionsCount" smallint NOT NULL, "passed" boolean NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a84a93fb092359516dc5b325b90" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c3b561ca3e443619c799364c80" ON "quiz_attempts" ("studentId", "lessonId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "course_answers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "questionId" uuid NOT NULL, "authorId" uuid NOT NULL, "body" text NOT NULL, "isInstructor" boolean NOT NULL DEFAULT false, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_e98b2380d2368f5f26c6ff08488" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_04a253400aed79cec3c91798ce" ON "course_answers" ("questionId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "course_questions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "courseId" uuid NOT NULL, "lessonId" uuid, "authorId" uuid NOT NULL, "title" character varying(200) NOT NULL, "body" text NOT NULL, "answersCount" integer NOT NULL DEFAULT '0', "isResolved" boolean NOT NULL DEFAULT false, "acceptedAnswerId" uuid, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d7392fe407562e5e5b1cf1a3488" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d71635627f2668549765237c88" ON "course_questions" ("lessonId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e5270170ec1e3d412738b0846b" ON "course_questions" ("courseId", "createdAt") `,
    );
    await queryRunner.query(
      `CREATE TABLE "wishlist_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "courseId" uuid NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_wishlist_user_course" UNIQUE ("userId", "courseId"), CONSTRAINT "PK_0bd52924a97cda208ed2a07bd69" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."coupons_type_enum" AS ENUM('percentage', 'fixed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "coupons" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying(40) NOT NULL, "type" "public"."coupons_type_enum" NOT NULL, "value" numeric(10,2) NOT NULL, "currency" character varying(3), "courseId" uuid, "createdById" uuid, "maxRedemptions" integer, "redemptionsCount" integer NOT NULL DEFAULT '0', "expiresAt" TIMESTAMP WITH TIME ZONE, "isActive" boolean NOT NULL DEFAULT true, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d7ea8864a0150183770f3e9a8cb" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_e025109230e82925843f2a14c4" ON "coupons" ("code") `,
    );
    await queryRunner.query(
      `CREATE TABLE "order_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "orderId" uuid NOT NULL, "courseId" uuid, "courseTitle" character varying(200) NOT NULL, "teacherId" uuid, "price" numeric(10,2) NOT NULL, "discount" numeric(10,2) NOT NULL DEFAULT '0', "finalPrice" numeric(10,2) NOT NULL, CONSTRAINT "PK_005269d8574e6fac0493715c308" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f1d359a55923bb45b057fbdab0" ON "order_items" ("orderId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_59c32a5b6a9cc00c760d8867cf" ON "order_items" ("courseId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_07f6cff84f3fa167455867c98f" ON "order_items" ("teacherId") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."orders_status_enum" AS ENUM('pending', 'paid', 'failed', 'cancelled', 'refunded')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."orders_provider_enum" AS ENUM('paymob', 'fake', 'free')`,
    );
    await queryRunner.query(
      `CREATE TABLE "orders" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid, "status" "public"."orders_status_enum" NOT NULL DEFAULT 'pending', "currency" character varying(3) NOT NULL, "subtotal" numeric(10,2) NOT NULL, "discount" numeric(10,2) NOT NULL DEFAULT '0', "total" numeric(10,2) NOT NULL, "couponId" uuid, "couponCode" character varying(40), "provider" "public"."orders_provider_enum" NOT NULL, "providerIntentionId" character varying, "providerOrderId" character varying, "providerTransactionId" character varying, "checkoutUrl" text, "failureReason" text, "paidAt" TIMESTAMP WITH TIME ZONE, "refundedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_710e2d4957aa5878dfe94e4ac2f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_775c9f06fc27ae3ff8fb26f2c4" ON "orders" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9b3d173c03c15f0b0f63a793cc" ON "orders" ("providerOrderId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6866448173db237eb407a3f3d1" ON "orders" ("userId", "status") `,
    );
    // One Paymob transaction can only ever pay one order.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_orders_provider_transaction" ON "orders" ("providerTransactionId") WHERE "providerTransactionId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "certificates" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying(20) NOT NULL, "userId" uuid NOT NULL, "courseId" uuid, "studentName" character varying(100) NOT NULL, "courseTitle" character varying(200) NOT NULL, "instructorName" character varying(100), "issuedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_certificate_user_course" UNIQUE ("userId", "courseId"), CONSTRAINT "PK_e4c7e31e2144300bea7d89eb165" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_e9e6937f74d9a653f0fc329913" ON "certificates" ("code") `,
    );
    // Normalisation used by the full-text index (must be IMMUTABLE for a
    // generated column): lowercase, strip Arabic diacritics, unify alef/hamza
    // forms, taa marbuta -> haa, alef maqsura -> yaa. Mirrors src/common/search.ts.
    await queryRunner.query(
      `CREATE OR REPLACE FUNCTION lms_normalize(t text) RETURNS text
         LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
           SELECT translate(
             regexp_replace(lower(coalesce(t, '')), '[\u064B-\u065F\u0670]', '', 'g'),
             'أإآٱةى', 'ااااهي')
         $$`,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" ADD "searchVector" tsvector GENERATED ALWAYS AS (setweight(to_tsvector('simple', lms_normalize("title")), 'A') || setweight(to_tsvector('simple', lms_normalize("subtitle")), 'B') || setweight(to_tsvector('simple', lms_normalize("description")), 'C')) STORED`,
    );
    await queryRunner.query(
      `INSERT INTO "typeorm_metadata"("database", "schema", "table", "type", "name", "value") VALUES (current_database(), current_schema(), $1, $2, $3, $4)`,
      [
        'courses',
        'GENERATED_COLUMN',
        'searchVector',
        "setweight(to_tsvector('simple', lms_normalize(\"title\")), 'A') || setweight(to_tsvector('simple', lms_normalize(\"subtitle\")), 'B') || setweight(to_tsvector('simple', lms_normalize(\"description\")), 'C')",
      ],
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_courses_search_vector" ON "courses" USING GIN ("searchVector")`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ADD "videoDelivery" character varying(20) NOT NULL DEFAULT 'upload'`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ADD "passingScore" smallint`,
    );
    await queryRunner.query(
      `ALTER TABLE "uploads" ADD "deliveryType" character varying(20) NOT NULL DEFAULT 'upload'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."lessons_type_enum" RENAME TO "lessons_type_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."lessons_type_enum" AS ENUM('video', 'article', 'quiz')`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ALTER COLUMN "type" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ALTER COLUMN "type" TYPE "public"."lessons_type_enum" USING "type"::"text"::"public"."lessons_type_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ALTER COLUMN "type" SET DEFAULT 'video'`,
    );
    await queryRunner.query(`DROP TYPE "public"."lessons_type_enum_old"`);
    await queryRunner.query(
      `ALTER TABLE "quiz_questions" ADD CONSTRAINT "FK_23eeb4ff025abe472c0934930c2" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "quiz_attempts" ADD CONSTRAINT "FK_9c7cbe854830dba59f46cebf7cb" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "quiz_attempts" ADD CONSTRAINT "FK_30ae16bcedd2b2663686edfc7a8" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_answers" ADD CONSTRAINT "FK_04a253400aed79cec3c91798ce4" FOREIGN KEY ("questionId") REFERENCES "course_questions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_answers" ADD CONSTRAINT "FK_105b27d4563300592088de712b3" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_questions" ADD CONSTRAINT "FK_c625383be62702e43c494c11d15" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_questions" ADD CONSTRAINT "FK_d71635627f2668549765237c88e" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_questions" ADD CONSTRAINT "FK_fa965fe8dc97d03de41d868a228" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "wishlist_items" ADD CONSTRAINT "FK_3167e7490f12ed329a36703d980" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "wishlist_items" ADD CONSTRAINT "FK_71745bdbcbb5a96fd7e083590bb" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "coupons" ADD CONSTRAINT "FK_6216cefa4859cc5af534f027f79" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "coupons" ADD CONSTRAINT "FK_0469ba4cb398e58d873e9d8c25a" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_f1d359a55923bb45b057fbdab0d" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_59c32a5b6a9cc00c760d8867cff" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_07f6cff84f3fa167455867c98f4" FOREIGN KEY ("teacherId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "FK_151b79a83ba240b0cb31b2302d1" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "FK_c26db6c65929ecfeab91073e80c" FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "certificates" ADD CONSTRAINT "FK_7d072194aef1ecb98664c83e861" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "certificates" ADD CONSTRAINT "FK_e50e73bc3bdcfb0eb3d561f1494" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "certificates" DROP CONSTRAINT "FK_e50e73bc3bdcfb0eb3d561f1494"`,
    );
    await queryRunner.query(
      `ALTER TABLE "certificates" DROP CONSTRAINT "FK_7d072194aef1ecb98664c83e861"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "FK_c26db6c65929ecfeab91073e80c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "FK_151b79a83ba240b0cb31b2302d1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP CONSTRAINT "FK_07f6cff84f3fa167455867c98f4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP CONSTRAINT "FK_59c32a5b6a9cc00c760d8867cff"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP CONSTRAINT "FK_f1d359a55923bb45b057fbdab0d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "coupons" DROP CONSTRAINT "FK_0469ba4cb398e58d873e9d8c25a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "coupons" DROP CONSTRAINT "FK_6216cefa4859cc5af534f027f79"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wishlist_items" DROP CONSTRAINT "FK_71745bdbcbb5a96fd7e083590bb"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wishlist_items" DROP CONSTRAINT "FK_3167e7490f12ed329a36703d980"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_questions" DROP CONSTRAINT "FK_fa965fe8dc97d03de41d868a228"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_questions" DROP CONSTRAINT "FK_d71635627f2668549765237c88e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_questions" DROP CONSTRAINT "FK_c625383be62702e43c494c11d15"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_answers" DROP CONSTRAINT "FK_105b27d4563300592088de712b3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_answers" DROP CONSTRAINT "FK_04a253400aed79cec3c91798ce4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "quiz_attempts" DROP CONSTRAINT "FK_30ae16bcedd2b2663686edfc7a8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "quiz_attempts" DROP CONSTRAINT "FK_9c7cbe854830dba59f46cebf7cb"`,
    );
    await queryRunner.query(
      `ALTER TABLE "quiz_questions" DROP CONSTRAINT "FK_23eeb4ff025abe472c0934930c2"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."lessons_type_enum_old" AS ENUM('video', 'article')`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ALTER COLUMN "type" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ALTER COLUMN "type" TYPE "public"."lessons_type_enum_old" USING "type"::"text"::"public"."lessons_type_enum_old"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ALTER COLUMN "type" SET DEFAULT 'video'`,
    );
    await queryRunner.query(`DROP TYPE "public"."lessons_type_enum"`);
    await queryRunner.query(
      `ALTER TYPE "public"."lessons_type_enum_old" RENAME TO "lessons_type_enum"`,
    );
    await queryRunner.query(`ALTER TABLE "uploads" DROP COLUMN "deliveryType"`);
    await queryRunner.query(`ALTER TABLE "lessons" DROP COLUMN "passingScore"`);
    await queryRunner.query(
      `ALTER TABLE "lessons" DROP COLUMN "videoDelivery"`,
    );
    await queryRunner.query(
      `DELETE FROM "typeorm_metadata" WHERE "type" = $1 AND "name" = $2 AND "database" = current_database() AND "schema" = current_schema() AND "table" = $3`,
      ['GENERATED_COLUMN', 'searchVector', 'courses'],
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_courses_search_vector"`);
    await queryRunner.query(`ALTER TABLE "courses" DROP COLUMN "searchVector"`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS lms_normalize(text)`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e9e6937f74d9a653f0fc329913"`,
    );
    await queryRunner.query(`DROP TABLE "certificates"`);
    await queryRunner.query(
      `DROP INDEX "public"."UQ_orders_provider_transaction"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6866448173db237eb407a3f3d1"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9b3d173c03c15f0b0f63a793cc"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_775c9f06fc27ae3ff8fb26f2c4"`,
    );
    await queryRunner.query(`DROP TABLE "orders"`);
    await queryRunner.query(`DROP TYPE "public"."orders_provider_enum"`);
    await queryRunner.query(`DROP TYPE "public"."orders_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_07f6cff84f3fa167455867c98f"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_59c32a5b6a9cc00c760d8867cf"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f1d359a55923bb45b057fbdab0"`,
    );
    await queryRunner.query(`DROP TABLE "order_items"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e025109230e82925843f2a14c4"`,
    );
    await queryRunner.query(`DROP TABLE "coupons"`);
    await queryRunner.query(`DROP TYPE "public"."coupons_type_enum"`);
    await queryRunner.query(`DROP TABLE "wishlist_items"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e5270170ec1e3d412738b0846b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d71635627f2668549765237c88"`,
    );
    await queryRunner.query(`DROP TABLE "course_questions"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_04a253400aed79cec3c91798ce"`,
    );
    await queryRunner.query(`DROP TABLE "course_answers"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c3b561ca3e443619c799364c80"`,
    );
    await queryRunner.query(`DROP TABLE "quiz_attempts"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_936e5916560d05374b6bfad095"`,
    );
    await queryRunner.query(`DROP TABLE "quiz_questions"`);
  }
}
