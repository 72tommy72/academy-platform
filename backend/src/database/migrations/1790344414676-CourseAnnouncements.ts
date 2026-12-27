import { MigrationInterface, QueryRunner } from 'typeorm';

export class CourseAnnouncements1790344414676 implements MigrationInterface {
  name = 'CourseAnnouncements1790344414676';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "course_announcements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "courseId" uuid NOT NULL, "authorId" uuid, "title" character varying(200) NOT NULL, "body" text NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_7ba89099e2a0fd202982817b364" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2e7136a907297daf24682adcf1" ON "course_announcements" ("courseId", "createdAt") `,
    );
    await queryRunner.query(
      `ALTER TABLE "course_announcements" ADD CONSTRAINT "FK_7952530e4fd658701a9fc29e98e" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_announcements" ADD CONSTRAINT "FK_1deb16ae5b1bcff5f60490400de" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "course_announcements" DROP CONSTRAINT "FK_1deb16ae5b1bcff5f60490400de"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_announcements" DROP CONSTRAINT "FK_7952530e4fd658701a9fc29e98e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2e7136a907297daf24682adcf1"`,
    );
    await queryRunner.query(`DROP TABLE "course_announcements"`);
  }
}
