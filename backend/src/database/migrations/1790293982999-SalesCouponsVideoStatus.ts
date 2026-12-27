import { MigrationInterface, QueryRunner } from 'typeorm';

export class SalesCouponsVideoStatus1790293982999
  implements MigrationInterface
{
  name = 'SalesCouponsVideoStatus1790293982999';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."lessons_hlsstatus_enum" AS ENUM('processing', 'ready', 'failed')`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ADD "hlsStatus" "public"."lessons_hlsstatus_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" ADD "compareAtPrice" numeric(10,2)`,
    );
    await queryRunner.query(`ALTER TABLE "coupons" ADD "teacherId" uuid`);
    await queryRunner.query(
      `CREATE INDEX "IDX_3a64861e16dc8d48144e7a211a" ON "lessons" ("hlsStatus") WHERE "hlsStatus" = 'processing'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6170c000f86a52642b600111d1" ON "coupons" ("teacherId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "coupons" ADD CONSTRAINT "FK_6170c000f86a52642b600111d1c" FOREIGN KEY ("teacherId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "coupons" DROP CONSTRAINT "FK_6170c000f86a52642b600111d1c"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6170c000f86a52642b600111d1"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3a64861e16dc8d48144e7a211a"`,
    );
    await queryRunner.query(`ALTER TABLE "coupons" DROP COLUMN "teacherId"`);
    await queryRunner.query(
      `ALTER TABLE "courses" DROP COLUMN "compareAtPrice"`,
    );
    await queryRunner.query(`ALTER TABLE "lessons" DROP COLUMN "hlsStatus"`);
    await queryRunner.query(`DROP TYPE "public"."lessons_hlsstatus_enum"`);
  }
}
