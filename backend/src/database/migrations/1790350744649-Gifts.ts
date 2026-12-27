import { MigrationInterface, QueryRunner } from 'typeorm';

export class Gifts1790350744649 implements MigrationInterface {
  name = 'Gifts1790350744649';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."gifts_status_enum" AS ENUM('pending_payment', 'sent', 'redeemed', 'revoked')`,
    );
    await queryRunner.query(
      `CREATE TABLE "gifts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "orderId" uuid NOT NULL, "buyerId" uuid, "recipientEmail" character varying(255) NOT NULL, "recipientName" character varying(50), "message" text, "codeHash" character varying(64), "status" "public"."gifts_status_enum" NOT NULL DEFAULT 'pending_payment', "sentAt" TIMESTAMP WITH TIME ZONE, "redeemedAt" TIMESTAMP WITH TIME ZONE, "redeemedById" uuid, "revokedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "REL_bb514386ecd9c5bc14cd0750e4" UNIQUE ("orderId"), CONSTRAINT "PK_54242922934e1f322861d116af7" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c438ed4a5b4b90973f1d81d775" ON "gifts" ("buyerId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_5dcc673ff78afaf5a288e818f0" ON "gifts" ("codeHash") WHERE "codeHash" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b1c667644fdb6729f99da5bc19" ON "gifts" ("redeemedById") `,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD "isGift" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "gifts" ADD CONSTRAINT "FK_bb514386ecd9c5bc14cd0750e4f" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "gifts" ADD CONSTRAINT "FK_c438ed4a5b4b90973f1d81d7759" FOREIGN KEY ("buyerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "gifts" ADD CONSTRAINT "FK_b1c667644fdb6729f99da5bc19f" FOREIGN KEY ("redeemedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "gifts" DROP CONSTRAINT "FK_b1c667644fdb6729f99da5bc19f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "gifts" DROP CONSTRAINT "FK_c438ed4a5b4b90973f1d81d7759"`,
    );
    await queryRunner.query(
      `ALTER TABLE "gifts" DROP CONSTRAINT "FK_bb514386ecd9c5bc14cd0750e4f"`,
    );
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "isGift"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b1c667644fdb6729f99da5bc19"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5dcc673ff78afaf5a288e818f0"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c438ed4a5b4b90973f1d81d775"`,
    );
    await queryRunner.query(`DROP TABLE "gifts"`);
    await queryRunner.query(`DROP TYPE "public"."gifts_status_enum"`);
  }
}
