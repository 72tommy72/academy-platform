import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A readable, sequential number for every receipt.
 *
 * The receipt used to be identified by the first eight characters of its
 * order's UUID: nobody can read that out over the phone, it cannot be sorted,
 * and it is not a document series at all. The sequence is what makes
 * "receipt RC-1004" mean exactly one document, forever.
 */
export class ReceiptNumbers1790370000000 implements MigrationInterface {
  name = 'ReceiptNumbers1790370000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE SEQUENCE IF NOT EXISTS "order_receipt_number_seq" START WITH 1001`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "receiptNumber" character varying(20)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_orders_receipt_number" ON "orders" ("receiptNumber")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_orders_receipt_number"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "receiptNumber"`);
    await queryRunner.query(`DROP SEQUENCE "order_receipt_number_seq"`);
  }
}
