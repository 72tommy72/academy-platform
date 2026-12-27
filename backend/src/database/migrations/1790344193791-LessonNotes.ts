import { MigrationInterface, QueryRunner } from 'typeorm';

export class LessonNotes1790344193791 implements MigrationInterface {
  name = 'LessonNotes1790344193791';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "lesson_notes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "lessonId" uuid NOT NULL, "courseId" uuid NOT NULL, "positionSeconds" integer, "body" text NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_89780b18199ecda10d5913f3747" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a12a5536d02d2ed563c08a8915" ON "lesson_notes" ("userId", "courseId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d79509e37a49d545d5539a7dd7" ON "lesson_notes" ("userId", "lessonId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_notes" ADD CONSTRAINT "FK_678b5be5f64d8ec9ebe0d02dc27" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_notes" ADD CONSTRAINT "FK_b401460a5e33e637ede35430973" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_notes" ADD CONSTRAINT "FK_e6c02c6daae9990b654ab27020f" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lesson_notes" DROP CONSTRAINT "FK_e6c02c6daae9990b654ab27020f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_notes" DROP CONSTRAINT "FK_b401460a5e33e637ede35430973"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_notes" DROP CONSTRAINT "FK_678b5be5f64d8ec9ebe0d02dc27"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d79509e37a49d545d5539a7dd7"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a12a5536d02d2ed563c08a8915"`,
    );
    await queryRunner.query(`DROP TABLE "lesson_notes"`);
  }
}
