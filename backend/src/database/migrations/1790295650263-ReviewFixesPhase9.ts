import { MigrationInterface, QueryRunner } from 'typeorm';

export class ReviewFixesPhase91790295650263 implements MigrationInterface {
  name = 'ReviewFixesPhase91790295650263';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Push devices registered before sessions existed belong to no session,
    // so signing that device out wouldn't stop them: the apps register again
    // (with their session) at their next start.
    await queryRunner.query(
      `DELETE FROM "push_devices" WHERE "sessionId" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ADD "hlsCheckedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ADD "previousRefreshTokenHash" character varying(64)`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ADD "rotatedAt" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" DROP COLUMN "rotatedAt"`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" DROP COLUMN "previousRefreshTokenHash"`,
    );
    await queryRunner.query(`ALTER TABLE "lessons" DROP COLUMN "hlsCheckedAt"`);
  }
}
