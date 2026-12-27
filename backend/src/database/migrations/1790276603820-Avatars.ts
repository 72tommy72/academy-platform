import { MigrationInterface, QueryRunner } from 'typeorm';

export class Avatars1790276603820 implements MigrationInterface {
  name = 'Avatars1790276603820';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "avatar" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "avatarPublicId" character varying`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "avatarPublicId"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "avatar"`);
  }
}
