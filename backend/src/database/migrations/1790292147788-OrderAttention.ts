import { MigrationInterface, QueryRunner } from 'typeorm';

export class OrderAttention1790292147788 implements MigrationInterface {
  name = 'OrderAttention1790292147788';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" ADD "attentionReason" text`);
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "attentionAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_da3a0ab6a22d4f4556926292de" ON "orders" ("attentionAt") WHERE "attentionAt" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_da3a0ab6a22d4f4556926292de"`,
    );
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "attentionAt"`);
    await queryRunner.query(
      `ALTER TABLE "orders" DROP COLUMN "attentionReason"`,
    );
  }
}
