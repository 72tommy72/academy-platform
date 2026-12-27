import { MigrationInterface, QueryRunner } from 'typeorm';

export class AnnouncementSoftDelete1790346875149 implements MigrationInterface {
  name = 'AnnouncementSoftDelete1790346875149';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "course_announcements" ADD "deletedAt" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "course_announcements" DROP COLUMN "deletedAt"`,
    );
  }
}
