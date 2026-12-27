import { MigrationInterface, QueryRunner } from 'typeorm';

export class MarketplaceAndModeration1790254869439
  implements MigrationInterface
{
  name = 'MarketplaceAndModeration1790254869439';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."payouts_status_enum" AS ENUM('requested', 'processing', 'paid', 'rejected', 'cancelled')`,
    );
    await queryRunner.query(
      `CREATE TABLE "payouts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "instructorId" uuid, "status" "public"."payouts_status_enum" NOT NULL DEFAULT 'requested', "currency" character varying(3) NOT NULL, "amount" numeric(12,2) NOT NULL, "destination" jsonb NOT NULL, "destinationUpdatedAt" TIMESTAMP WITH TIME ZONE, "reference" character varying(100), "note" text, "processedById" uuid, "processedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_76855dc4f0a6c18c72eea302e87" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3dd1a7b7bb0250468d7e7c7a57" ON "payouts" ("instructorId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3f32ee6d2385d9a8bc0cc92af5" ON "payouts" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_df8541550cc27d08b7dd991843" ON "payouts" ("processedById") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_payouts_open_per_currency" ON "payouts" ("instructorId", "currency") WHERE "status" IN ('requested', 'processing')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payout_accounts_method_enum" AS ENUM('bank_transfer', 'instapay', 'mobile_wallet')`,
    );
    await queryRunner.query(
      `CREATE TABLE "payout_accounts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "method" "public"."payout_accounts_method_enum" NOT NULL, "accountName" character varying(100) NOT NULL, "accountNumber" character varying(64) NOT NULL, "bankName" character varying(100), "destinationUpdatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_32c67382404b2953ec4f906db44" UNIQUE ("userId"), CONSTRAINT "REL_32c67382404b2953ec4f906db4" UNIQUE ("userId"), CONSTRAINT "PK_79642d5304997f09e3dfc6084d1" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."earnings_type_enum" AS ENUM('sale', 'refund')`,
    );
    await queryRunner.query(
      `CREATE TABLE "earnings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "instructorId" uuid, "type" "public"."earnings_type_enum" NOT NULL, "orderId" uuid, "orderItemId" uuid, "courseId" uuid, "courseTitle" character varying(200) NOT NULL, "currency" character varying(3) NOT NULL, "gross" numeric(12,2) NOT NULL, "platformFee" numeric(12,2) NOT NULL, "net" numeric(12,2) NOT NULL, "feePercent" numeric(5,2) NOT NULL, "availableAt" TIMESTAMP WITH TIME ZONE NOT NULL, "payoutId" uuid, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_32821f77c2546a1d53f674fe83f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6d88f4f2bc9615a685548349ab" ON "earnings" ("orderId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c9d37a8f750e331e46f82f6b77" ON "earnings" ("payoutId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_earnings_item_type" ON "earnings" ("orderItemId", "type") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d8f0e581a16af2597cb669ac42" ON "earnings" ("instructorId", "currency", "payoutId") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."reports_targettype_enum" AS ENUM('course', 'review', 'question', 'answer', 'user')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."reports_reason_enum" AS ENUM('spam', 'inappropriate', 'harassment', 'copyright', 'misleading', 'other')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."reports_status_enum" AS ENUM('open', 'resolved', 'dismissed')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."reports_action_enum" AS ENUM('dismiss', 'remove_content', 'suspend_user')`,
    );
    await queryRunner.query(
      `CREATE TABLE "reports" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "reporterId" uuid, "targetType" "public"."reports_targettype_enum" NOT NULL, "targetId" uuid NOT NULL, "targetOwnerId" uuid, "targetSummary" character varying(200), "reason" "public"."reports_reason_enum" NOT NULL, "details" text, "status" "public"."reports_status_enum" NOT NULL DEFAULT 'open', "action" "public"."reports_action_enum", "resolution" text, "resolvedById" uuid, "resolvedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d9013193989303580053c0b5ef6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4353be8309ce86650def2f8572" ON "reports" ("reporterId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3404a035d6d8b597bb69c2c221" ON "reports" ("targetOwnerId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_dab4d78b3be05c1ca4a626f57f" ON "reports" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_96c48f2061ac14169c54a3f2d0" ON "reports" ("resolvedById") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_reports_open_per_reporter" ON "reports" ("reporterId", "targetType", "targetId") WHERE "status" = 'open'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e6171202aeebfdf9aa19bf7c54" ON "reports" ("targetType", "targetId", "status") `,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "suspendedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`ALTER TABLE "users" ADD "suspensionReason" text`);
    await queryRunner.query(
      `ALTER TABLE "courses" ADD "takenDownAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`ALTER TABLE "courses" ADD "takedownReason" text`);
    await queryRunner.query(
      `ALTER TABLE "payouts" ADD CONSTRAINT "FK_3dd1a7b7bb0250468d7e7c7a576" FOREIGN KEY ("instructorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payouts" ADD CONSTRAINT "FK_df8541550cc27d08b7dd991843f" FOREIGN KEY ("processedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payout_accounts" ADD CONSTRAINT "FK_32c67382404b2953ec4f906db44" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" ADD CONSTRAINT "FK_e3a809b37f643552140d062f858" FOREIGN KEY ("instructorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" ADD CONSTRAINT "FK_6d88f4f2bc9615a685548349abe" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" ADD CONSTRAINT "FK_baf375ecf9e9515cfeeef224051" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" ADD CONSTRAINT "FK_c9d37a8f750e331e46f82f6b771" FOREIGN KEY ("payoutId") REFERENCES "payouts"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reports" ADD CONSTRAINT "FK_4353be8309ce86650def2f8572d" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reports" ADD CONSTRAINT "FK_96c48f2061ac14169c54a3f2d0e" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "reports" DROP CONSTRAINT "FK_96c48f2061ac14169c54a3f2d0e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reports" DROP CONSTRAINT "FK_4353be8309ce86650def2f8572d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" DROP CONSTRAINT "FK_c9d37a8f750e331e46f82f6b771"`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" DROP CONSTRAINT "FK_baf375ecf9e9515cfeeef224051"`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" DROP CONSTRAINT "FK_6d88f4f2bc9615a685548349abe"`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" DROP CONSTRAINT "FK_e3a809b37f643552140d062f858"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payout_accounts" DROP CONSTRAINT "FK_32c67382404b2953ec4f906db44"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payouts" DROP CONSTRAINT "FK_df8541550cc27d08b7dd991843f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payouts" DROP CONSTRAINT "FK_3dd1a7b7bb0250468d7e7c7a576"`,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" DROP COLUMN "takedownReason"`,
    );
    await queryRunner.query(`ALTER TABLE "courses" DROP COLUMN "takenDownAt"`);
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "suspensionReason"`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "suspendedAt"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e6171202aeebfdf9aa19bf7c54"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_reports_open_per_reporter"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_96c48f2061ac14169c54a3f2d0"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_dab4d78b3be05c1ca4a626f57f"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3404a035d6d8b597bb69c2c221"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_4353be8309ce86650def2f8572"`,
    );
    await queryRunner.query(`DROP TABLE "reports"`);
    await queryRunner.query(`DROP TYPE "public"."reports_action_enum"`);
    await queryRunner.query(`DROP TYPE "public"."reports_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."reports_reason_enum"`);
    await queryRunner.query(`DROP TYPE "public"."reports_targettype_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d8f0e581a16af2597cb669ac42"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_earnings_item_type"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c9d37a8f750e331e46f82f6b77"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6d88f4f2bc9615a685548349ab"`,
    );
    await queryRunner.query(`DROP TABLE "earnings"`);
    await queryRunner.query(`DROP TYPE "public"."earnings_type_enum"`);
    await queryRunner.query(`DROP TABLE "payout_accounts"`);
    await queryRunner.query(`DROP TYPE "public"."payout_accounts_method_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."UQ_payouts_open_per_currency"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_df8541550cc27d08b7dd991843"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3f32ee6d2385d9a8bc0cc92af5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3dd1a7b7bb0250468d7e7c7a57"`,
    );
    await queryRunner.query(`DROP TABLE "payouts"`);
    await queryRunner.query(`DROP TYPE "public"."payouts_status_enum"`);
  }
}
