import { MigrationInterface, QueryRunner } from 'typeorm';

export class FeatureFlags1790265220116 implements MigrationInterface {
  name = 'FeatureFlags1790265220116';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "feature_flags" ("key" character varying(64) NOT NULL, "enabled" boolean NOT NULL DEFAULT true, "rolloutPercent" smallint NOT NULL DEFAULT '100', "roles" text array NOT NULL DEFAULT '{}', "userIds" uuid array NOT NULL DEFAULT '{}', "note" text, "updatedById" uuid, "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_36d0344370584b4d6a953c53a69" PRIMARY KEY ("key"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "feature_flags"`);
  }
}
