import { MigrationInterface, QueryRunner } from 'typeorm';

export class ReviewFixesPhase111790352109924 implements MigrationInterface {
  name = 'ReviewFixesPhase111790352109924';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD "accessGranted" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD "restoreSubscription" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "gifts" ADD "resendCount" smallint NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a40578469c988955944ee47c52" ON "courses" ("promoLessonId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a30727c001b0b7143adbb20784" ON "refund_requests" ("decidedById") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d211a81109a5c8836f686faf0d" ON "cart_items" ("courseId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_60c333e3c2a0abe98cfa7a2962" ON "cart_items" ("bundleId") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_60c333e3c2a0abe98cfa7a2962"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d211a81109a5c8836f686faf0d"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a30727c001b0b7143adbb20784"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a40578469c988955944ee47c52"`,
    );
    await queryRunner.query(`ALTER TABLE "gifts" DROP COLUMN "resendCount"`);
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP COLUMN "restoreSubscription"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP COLUMN "accessGranted"`,
    );
  }
}
