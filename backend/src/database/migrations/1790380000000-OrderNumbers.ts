import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A readable, sequential number for every order.
 *
 * The order was identified only by its UUID, which the receipt printed as the
 * "order no.". Nobody can read a UUID out on the phone or find it in a list.
 * This is the order's own series, separate from the receipt series, so a
 * customer can quote "order ORD-1004" and support can find it.
 */
export class OrderNumbers1790380000000 implements MigrationInterface {
  name = 'OrderNumbers1790380000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE SEQUENCE IF NOT EXISTS "order_number_seq" START WITH 1001`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "orderNumber" character varying(20)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_orders_order_number" ON "orders" ("orderNumber")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_orders_order_number"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "orderNumber"`);
    await queryRunner.query(`DROP SEQUENCE "order_number_seq"`);
  }
}
