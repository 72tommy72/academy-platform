import { MigrationInterface, QueryRunner } from 'typeorm';

export class CategoryArabicName1790360000000 implements MigrationInterface {
  name = 'CategoryArabicName1790360000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "categories" ADD "nameAr" character varying(100)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "categories" DROP COLUMN "nameAr"`);
  }
}
