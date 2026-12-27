import { MigrationInterface, QueryRunner } from 'typeorm';

export class CartAndReviewReplies1790349732874 implements MigrationInterface {
  name = 'CartAndReviewReplies1790349732874';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "cart_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "courseId" uuid, "bundleId" uuid, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_cart_items_one_target" CHECK (("courseId" IS NULL) <> ("bundleId" IS NULL)), CONSTRAINT "PK_6fccf5ec03c172d27a28a82928b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_84e765378a5f03ad9900df3a9b" ON "cart_items" ("userId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cart_items_user_bundle" ON "cart_items" ("userId", "bundleId") WHERE "bundleId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_cart_items_user_course" ON "cart_items" ("userId", "courseId") WHERE "courseId" IS NOT NULL`,
    );
    await queryRunner.query(`ALTER TABLE "reviews" ADD "instructorReply" text`);
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD "instructorReplyAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" ADD CONSTRAINT "FK_84e765378a5f03ad9900df3a9ba" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" ADD CONSTRAINT "FK_d211a81109a5c8836f686faf0d6" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" ADD CONSTRAINT "FK_60c333e3c2a0abe98cfa7a29627" FOREIGN KEY ("bundleId") REFERENCES "bundles"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cart_items" DROP CONSTRAINT "FK_60c333e3c2a0abe98cfa7a29627"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" DROP CONSTRAINT "FK_d211a81109a5c8836f686faf0d6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cart_items" DROP CONSTRAINT "FK_84e765378a5f03ad9900df3a9ba"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP COLUMN "instructorReplyAt"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP COLUMN "instructorReply"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_cart_items_user_course"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_cart_items_user_bundle"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_84e765378a5f03ad9900df3a9b"`,
    );
    await queryRunner.query(`DROP TABLE "cart_items"`);
  }
}
