import { MigrationInterface, QueryRunner } from 'typeorm';

export class EmailChange1790348621878 implements MigrationInterface {
  name = 'EmailChange1790348621878';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "pendingEmail" character varying(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "emailChangeCodeHash" character varying(64)`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "emailChangeExpires" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "emailChangeAttempts" smallint NOT NULL DEFAULT '0'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "emailChangeAttempts"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "emailChangeExpires"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "emailChangeCodeHash"`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "pendingEmail"`);
  }
}
