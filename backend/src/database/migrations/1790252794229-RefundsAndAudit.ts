import { MigrationInterface, QueryRunner } from 'typeorm';

export class RefundsAndAudit1790252794229 implements MigrationInterface {
  name = 'RefundsAndAudit1790252794229';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "audit_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "actorId" uuid, "actorEmail" character varying(255), "actorRole" character varying(20), "action" character varying(60) NOT NULL, "targetType" character varying(40) NOT NULL, "targetId" character varying(64), "metadata" jsonb, "ip" character varying(64), "requestId" character varying(100), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1bb179d048bbc581caa3b013439" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2dc33f7f3c22e2e7badafca1d1" ON "audit_logs" ("actorId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cee5459245f652b75eb2759b4c" ON "audit_logs" ("action") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c69efb19bf127c97e6740ad530" ON "audit_logs" ("createdAt") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_61614f246ac701597f688946b9" ON "audit_logs" ("targetType", "targetId") `,
    );
    await queryRunner.query(`ALTER TABLE "orders" ADD "refundReason" text`);
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "providerRefundId" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "accessRevokedAt" TIMESTAMP WITH TIME ZONE`,
    );
    // Orders refunded before this version already had their access removed.
    await queryRunner.query(
      `UPDATE "orders" SET "accessRevokedAt" = COALESCE("refundedAt", now()) WHERE "status" = 'refunded'`,
    );
    await queryRunner.query(
      `ALTER TABLE "audit_logs" ADD CONSTRAINT "FK_2dc33f7f3c22e2e7badafca1d12" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "audit_logs" DROP CONSTRAINT "FK_2dc33f7f3c22e2e7badafca1d12"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" DROP COLUMN "accessRevokedAt"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" DROP COLUMN "providerRefundId"`,
    );
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "refundReason"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_61614f246ac701597f688946b9"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c69efb19bf127c97e6740ad530"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_cee5459245f652b75eb2759b4c"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2dc33f7f3c22e2e7badafca1d1"`,
    );
    await queryRunner.query(`DROP TABLE "audit_logs"`);
  }
}
