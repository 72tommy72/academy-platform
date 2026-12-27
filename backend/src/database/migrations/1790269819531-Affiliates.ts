import { MigrationInterface, QueryRunner } from 'typeorm';

export class Affiliates1790269819531 implements MigrationInterface {
  name = 'Affiliates1790269819531';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "affiliates" ("userId" uuid NOT NULL, "code" character varying(20) NOT NULL, "isActive" boolean NOT NULL DEFAULT true, "commissionPercent" numeric(5,2), "note" character varying(500), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_0c72eb1afa798714a7a20f2f674" UNIQUE ("code"), CONSTRAINT "PK_4401dd6b157ff32422564f53242" PRIMARY KEY ("userId"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "affiliate_clicks" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "affiliateId" uuid NOT NULL, "courseId" uuid, "visitorHash" character varying(64) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_15da15bc7ff917601a3372e5af7" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ec043307af13b882b539c26a42" ON "affiliate_clicks" ("affiliateId", "createdAt") `,
    );
    await queryRunner.query(`ALTER TABLE "order_items" ADD "affiliateId" uuid`);
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD "affiliateCommission" numeric(10,2) NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_earnings_subscription"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_earnings_item_type"`);
    await queryRunner.query(
      `ALTER TYPE "public"."earnings_type_enum" RENAME TO "earnings_type_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."earnings_type_enum" AS ENUM('sale', 'refund', 'subscription', 'subscription_refund', 'affiliate', 'affiliate_refund')`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" ALTER COLUMN "type" TYPE "public"."earnings_type_enum" USING "type"::"text"::"public"."earnings_type_enum"`,
    );
    await queryRunner.query(`DROP TYPE "public"."earnings_type_enum_old"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_1bbe89cd409d7695fb441d8b8d" ON "order_items" ("affiliateId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_earnings_subscription" ON "earnings" ("subscriptionPeriodId", "courseId", "type") WHERE "subscriptionPeriodId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_earnings_item_type" ON "earnings" ("orderItemId", "type") `,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "FK_1bbe89cd409d7695fb441d8b8d0" FOREIGN KEY ("affiliateId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "affiliates" ADD CONSTRAINT "FK_4401dd6b157ff32422564f53242" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "affiliate_clicks" ADD CONSTRAINT "FK_26418f09c09f30fea71c2103a05" FOREIGN KEY ("affiliateId") REFERENCES "affiliates"("userId") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  // Reverting fails while affiliate earnings exist (their enum values go away):
  // settle or delete those rows first.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "affiliate_clicks" DROP CONSTRAINT "FK_26418f09c09f30fea71c2103a05"`,
    );
    await queryRunner.query(
      `ALTER TABLE "affiliates" DROP CONSTRAINT "FK_4401dd6b157ff32422564f53242"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP CONSTRAINT "FK_1bbe89cd409d7695fb441d8b8d0"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_earnings_item_type"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_earnings_subscription"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1bbe89cd409d7695fb441d8b8d"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."earnings_type_enum_old" AS ENUM('sale', 'refund', 'subscription', 'subscription_refund')`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" ALTER COLUMN "type" TYPE "public"."earnings_type_enum_old" USING "type"::"text"::"public"."earnings_type_enum_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."earnings_type_enum"`);
    await queryRunner.query(
      `ALTER TYPE "public"."earnings_type_enum_old" RENAME TO "earnings_type_enum"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_earnings_item_type" ON "earnings" ("orderItemId", "type") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_earnings_subscription" ON "earnings" ("type", "courseId", "subscriptionPeriodId") WHERE ("subscriptionPeriodId" IS NOT NULL)`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP COLUMN "affiliateCommission"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" DROP COLUMN "affiliateId"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ec043307af13b882b539c26a42"`,
    );
    await queryRunner.query(`DROP TABLE "affiliate_clicks"`);
    await queryRunner.query(`DROP TABLE "affiliates"`);
  }
}
