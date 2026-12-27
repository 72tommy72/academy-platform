import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlatformCompleteness1790258483868 implements MigrationInterface {
  name = 'PlatformCompleteness1790258483868';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_97672ac88f789774dd47f7c8be"`,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" ADD "deletedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "deletedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."orders_provider_enum" RENAME TO "orders_provider_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."orders_provider_enum" AS ENUM('paymob', 'stripe', 'fake', 'free')`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ALTER COLUMN "provider" TYPE "public"."orders_provider_enum" USING "provider"::"text"::"public"."orders_provider_enum"`,
    );
    await queryRunner.query(`DROP TYPE "public"."orders_provider_enum_old"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_e6a850a62ca19bc724119d0df7" ON "courses" ("deletedAt") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_users_email_active" ON "users" ("email") WHERE "deletedAt" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_users_email_active"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e6a850a62ca19bc724119d0df7"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."orders_provider_enum_old" AS ENUM('paymob', 'fake', 'free')`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ALTER COLUMN "provider" TYPE "public"."orders_provider_enum_old" USING "provider"::"text"::"public"."orders_provider_enum_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."orders_provider_enum"`);
    await queryRunner.query(
      `ALTER TYPE "public"."orders_provider_enum_old" RENAME TO "orders_provider_enum"`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "deletedAt"`);
    await queryRunner.query(`ALTER TABLE "courses" DROP COLUMN "deletedAt"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_97672ac88f789774dd47f7c8be" ON "users" ("email") `,
    );
  }
}
