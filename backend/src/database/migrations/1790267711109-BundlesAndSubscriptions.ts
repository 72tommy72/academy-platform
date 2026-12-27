import { MigrationInterface, QueryRunner } from 'typeorm';

export class BundlesAndSubscriptions1790267711109
  implements MigrationInterface
{
  name = 'BundlesAndSubscriptions1790267711109';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."subscription_plans_interval_enum" AS ENUM('month', 'year')`,
    );
    await queryRunner.query(
      `CREATE TABLE "subscription_plans" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(100) NOT NULL, "description" text, "interval" "public"."subscription_plans_interval_enum" NOT NULL, "price" numeric(10,2) NOT NULL, "currency" character varying(3) NOT NULL DEFAULT 'EGP', "isActive" boolean NOT NULL DEFAULT true, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_9ab8fe6918451ab3d0a4fb6bb0c" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "subscription_periods" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "planId" uuid, "planName" character varying(100) NOT NULL, "orderId" uuid, "orderItemId" uuid, "startsAt" TIMESTAMP WITH TIME ZONE NOT NULL, "endsAt" TIMESTAMP WITH TIME ZONE NOT NULL, "amount" numeric(10,2) NOT NULL, "currency" character varying(3) NOT NULL, "refundedAt" TIMESTAMP WITH TIME ZONE, "reminderSentAt" TIMESTAMP WITH TIME ZONE, "distributedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_f9830636d998675cb1890b2e4b5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_a954a2d82f8011442e63b47d3b" ON "subscription_periods" ("orderItemId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e7f6f705003b599faa8abf5234" ON "subscription_periods" ("userId", "endsAt") `,
    );
    await queryRunner.query(
      `CREATE TABLE "bundle_courses" ("bundleId" uuid NOT NULL, "courseId" uuid NOT NULL, "position" smallint NOT NULL DEFAULT '0', CONSTRAINT "PK_c0ec2e9fa44e3be7cabf9dc49a3" PRIMARY KEY ("bundleId", "courseId"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2cc5a259ab9158dd22b4b46593" ON "bundle_courses" ("courseId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "bundles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "title" character varying(200) NOT NULL, "slug" character varying(220) NOT NULL, "description" text, "price" numeric(10,2) NOT NULL, "currency" character varying(3) NOT NULL, "ownerId" uuid, "isPublished" boolean NOT NULL DEFAULT false, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a9118b2e4597aede4d5d4c43433" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_7da4ed9b523bde1ca02ff41225" ON "bundles" ("slug") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_89709b368307b2d8aca9d3ad65" ON "bundles" ("ownerId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" ADD "includedInSubscription" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."order_items_kind_enum" AS ENUM('course', 'subscription')`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD "kind" "public"."order_items_kind_enum" NOT NULL DEFAULT 'course'`,
    );
    await queryRunner.query(`ALTER TABLE "order_items" ADD "bundleId" uuid`);
    await queryRunner.query(`ALTER TABLE "order_items" ADD "planId" uuid`);
    await queryRunner.query(
      `ALTER TABLE "earnings" ADD "subscriptionPeriodId" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "enrollments" ADD "viaSubscription" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_earnings_item_type"`);
    await queryRunner.query(
      `ALTER TYPE "public"."earnings_type_enum" RENAME TO "earnings_type_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."earnings_type_enum" AS ENUM('sale', 'refund', 'subscription', 'subscription_refund')`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" ALTER COLUMN "type" TYPE "public"."earnings_type_enum" USING "type"::"text"::"public"."earnings_type_enum"`,
    );
    await queryRunner.query(`DROP TYPE "public"."earnings_type_enum_old"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_93b5e4f521aac0e0197cc14ec3" ON "order_items" ("bundleId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_earnings_subscription" ON "earnings" ("subscriptionPeriodId", "courseId", "type") WHERE "subscriptionPeriodId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_earnings_item_type" ON "earnings" ("orderItemId", "type") `,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_periods" ADD CONSTRAINT "FK_e60078f22464ef8256284e23e71" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_periods" ADD CONSTRAINT "FK_34cbfb9d013cff8a925692ff5c2" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_periods" ADD CONSTRAINT "FK_a954a2d82f8011442e63b47d3b7" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bundle_courses" ADD CONSTRAINT "FK_df1a69e331644a7ed5cc2a43c03" FOREIGN KEY ("bundleId") REFERENCES "bundles"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bundle_courses" ADD CONSTRAINT "FK_2cc5a259ab9158dd22b4b465933" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bundles" ADD CONSTRAINT "FK_89709b368307b2d8aca9d3ad650" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bundles" DROP CONSTRAINT "FK_89709b368307b2d8aca9d3ad650"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bundle_courses" DROP CONSTRAINT "FK_2cc5a259ab9158dd22b4b465933"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bundle_courses" DROP CONSTRAINT "FK_df1a69e331644a7ed5cc2a43c03"`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_periods" DROP CONSTRAINT "FK_a954a2d82f8011442e63b47d3b7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_periods" DROP CONSTRAINT "FK_34cbfb9d013cff8a925692ff5c2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_periods" DROP CONSTRAINT "FK_e60078f22464ef8256284e23e71"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_earnings_item_type"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_earnings_subscription"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_93b5e4f521aac0e0197cc14ec3"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."earnings_type_enum_old" AS ENUM('sale', 'refund')`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" ALTER COLUMN "type" TYPE "public"."earnings_type_enum_old" USING "type"::"text"::"public"."earnings_type_enum_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."earnings_type_enum"`);
    await queryRunner.query(
      `ALTER TYPE "public"."earnings_type_enum_old" RENAME TO "earnings_type_enum"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_earnings_item_type" ON "earnings" ("type", "orderItemId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "enrollments" DROP COLUMN "viaSubscription"`,
    );
    await queryRunner.query(
      `ALTER TABLE "earnings" DROP COLUMN "subscriptionPeriodId"`,
    );
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "planId"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "bundleId"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN "kind"`);
    await queryRunner.query(`DROP TYPE "public"."order_items_kind_enum"`);
    await queryRunner.query(
      `ALTER TABLE "courses" DROP COLUMN "includedInSubscription"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_89709b368307b2d8aca9d3ad65"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_7da4ed9b523bde1ca02ff41225"`,
    );
    await queryRunner.query(`DROP TABLE "bundles"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2cc5a259ab9158dd22b4b46593"`,
    );
    await queryRunner.query(`DROP TABLE "bundle_courses"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e7f6f705003b599faa8abf5234"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a954a2d82f8011442e63b47d3b"`,
    );
    await queryRunner.query(`DROP TABLE "subscription_periods"`);
    await queryRunner.query(`DROP TABLE "subscription_plans"`);
    await queryRunner.query(
      `DROP TYPE "public"."subscription_plans_interval_enum"`,
    );
  }
}
