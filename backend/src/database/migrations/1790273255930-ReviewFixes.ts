import { MigrationInterface, QueryRunner } from 'typeorm';

export class ReviewFixes1790273255930 implements MigrationInterface {
  name = 'ReviewFixes1790273255930';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "subscription_usage" ("periodId" uuid NOT NULL, "lessonId" uuid NOT NULL, "courseId" uuid NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_5178b8208c50c929373bcaa0593" PRIMARY KEY ("periodId", "lessonId"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ddf7ce24628b82f1bb14577110" ON "subscription_usage" ("createdAt") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_22286aad8e9673fe4e6629e4f5" ON "subscription_usage" ("periodId", "courseId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "bundle_courses" ADD "listPrice" numeric(10,2) NOT NULL DEFAULT '0'`,
    );
    // Existing bundles are split by their courses' current prices.
    await queryRunner.query(
      `UPDATE "bundle_courses" bc SET "listPrice" = c.price FROM "courses" c WHERE c.id = bc."courseId"`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_usage" ADD CONSTRAINT "FK_c586aed8b6442e80ac5c0733c87" FOREIGN KEY ("periodId") REFERENCES "subscription_periods"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "subscription_usage" DROP CONSTRAINT "FK_c586aed8b6442e80ac5c0733c87"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bundle_courses" DROP COLUMN "listPrice"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_22286aad8e9673fe4e6629e4f5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ddf7ce24628b82f1bb14577110"`,
    );
    await queryRunner.query(`DROP TABLE "subscription_usage"`);
  }
}
