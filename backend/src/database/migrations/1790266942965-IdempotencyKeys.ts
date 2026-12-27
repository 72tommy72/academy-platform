import { MigrationInterface, QueryRunner } from 'typeorm';

export class IdempotencyKeys1790266942965 implements MigrationInterface {
  name = 'IdempotencyKeys1790266942965';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "idempotency_keys" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "key" character varying(255) NOT NULL, "requestHash" character varying(64) NOT NULL, "endpoint" character varying(300) NOT NULL, "status" character varying(16) NOT NULL DEFAULT 'processing', "responseBody" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_8ad20779ad0411107a56e53d0f6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_69cdd42dc83e6208402de6acef" ON "idempotency_keys" ("expiresAt") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_9c0cd5f4363be416d112d6ce68" ON "idempotency_keys" ("userId", "key") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9c0cd5f4363be416d112d6ce68"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_69cdd42dc83e6208402de6acef"`,
    );
    await queryRunner.query(`DROP TABLE "idempotency_keys"`);
  }
}
