import { MigrationInterface, QueryRunner } from 'typeorm';

export class Assignments1790269248910 implements MigrationInterface {
  name = 'Assignments1790269248910';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."assignment_submissions_status_enum" AS ENUM('submitted', 'passed', 'needs_revision')`,
    );
    await queryRunner.query(
      `CREATE TABLE "assignment_submissions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "lessonId" uuid NOT NULL, "courseId" uuid NOT NULL, "studentId" uuid NOT NULL, "attempt" smallint NOT NULL, "text" text, "link" character varying(1000), "fileId" uuid, "status" "public"."assignment_submissions_status_enum" NOT NULL DEFAULT 'submitted', "score" smallint, "feedback" text, "reviewedById" uuid, "reviewedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_0caedc49d0357bedac05ca5a806" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d2f0bc05e9c3f0ca6fb8ecf19d" ON "assignment_submissions" ("courseId", "status", "createdAt") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_assignment_submissions_pending" ON "assignment_submissions" ("lessonId", "studentId") WHERE "status" = 'submitted'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_4985079e96cbf0ba8485cf9047" ON "assignment_submissions" ("lessonId", "studentId", "attempt") `,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."lessons_type_enum" RENAME TO "lessons_type_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."lessons_type_enum" AS ENUM('video', 'article', 'quiz', 'assignment')`,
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
      `ALTER TABLE "assignment_submissions" ADD CONSTRAINT "FK_677ec083d1cf75d8dcc14d62854" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assignment_submissions" ADD CONSTRAINT "FK_5cc6ce2e5559e6802471b0091c0" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assignment_submissions" ADD CONSTRAINT "FK_dfb5017c979e0e8e47659b0da24" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assignment_submissions" ADD CONSTRAINT "FK_d42e477b020abf1796f9b48059d" FOREIGN KEY ("fileId") REFERENCES "uploads"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assignment_submissions" ADD CONSTRAINT "FK_29cb86f8550a4dc22d4efc33e94" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  // Reverting fails while assignment lessons exist (their enum value goes
  // away): delete or convert them first.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "assignment_submissions" DROP CONSTRAINT "FK_29cb86f8550a4dc22d4efc33e94"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assignment_submissions" DROP CONSTRAINT "FK_d42e477b020abf1796f9b48059d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assignment_submissions" DROP CONSTRAINT "FK_dfb5017c979e0e8e47659b0da24"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assignment_submissions" DROP CONSTRAINT "FK_5cc6ce2e5559e6802471b0091c0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assignment_submissions" DROP CONSTRAINT "FK_677ec083d1cf75d8dcc14d62854"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."lessons_type_enum_old" AS ENUM('video', 'article', 'quiz')`,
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
    await queryRunner.query(
      `DROP INDEX "public"."IDX_4985079e96cbf0ba8485cf9047"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_assignment_submissions_pending"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d2f0bc05e9c3f0ca6fb8ecf19d"`,
    );
    await queryRunner.query(`DROP TABLE "assignment_submissions"`);
    await queryRunner.query(
      `DROP TYPE "public"."assignment_submissions_status_enum"`,
    );
  }
}
