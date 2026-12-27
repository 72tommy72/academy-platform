import { MigrationInterface, QueryRunner } from 'typeorm';

export class RefundRequests1790349216906 implements MigrationInterface {
  name = 'RefundRequests1790349216906';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."refund_requests_reason_enum" AS ENUM('not_as_described', 'technical_problem', 'bought_by_mistake', 'quality', 'other')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."refund_requests_status_enum" AS ENUM('pending', 'approved', 'rejected', 'cancelled')`,
    );
    await queryRunner.query(
      `CREATE TABLE "refund_requests" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "orderId" uuid NOT NULL, "userId" uuid, "reason" "public"."refund_requests_reason_enum" NOT NULL, "details" text, "status" "public"."refund_requests_status_enum" NOT NULL DEFAULT 'pending', "adminNote" text, "decidedById" uuid, "decidedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_00c88ecd40a63abe92a3dc69897" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_218ce7add0d52d2abf16e813a8" ON "refund_requests" ("orderId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_56dc6f92a8fdedaf0d951e20a5" ON "refund_requests" ("userId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_refund_requests_pending_order" ON "refund_requests" ("orderId") WHERE "status" = 'pending'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_384c381a8e59e63c4bd22d1de7" ON "refund_requests" ("status", "createdAt") `,
    );
    await queryRunner.query(
      `ALTER TABLE "refund_requests" ADD CONSTRAINT "FK_218ce7add0d52d2abf16e813a85" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "refund_requests" ADD CONSTRAINT "FK_56dc6f92a8fdedaf0d951e20a5b" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "refund_requests" ADD CONSTRAINT "FK_a30727c001b0b7143adbb20784b" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "refund_requests" DROP CONSTRAINT "FK_a30727c001b0b7143adbb20784b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "refund_requests" DROP CONSTRAINT "FK_56dc6f92a8fdedaf0d951e20a5b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "refund_requests" DROP CONSTRAINT "FK_218ce7add0d52d2abf16e813a85"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_384c381a8e59e63c4bd22d1de7"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_refund_requests_pending_order"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_56dc6f92a8fdedaf0d951e20a5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_218ce7add0d52d2abf16e813a8"`,
    );
    await queryRunner.query(`DROP TABLE "refund_requests"`);
    await queryRunner.query(`DROP TYPE "public"."refund_requests_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."refund_requests_reason_enum"`);
  }
}
