import { MigrationInterface, QueryRunner } from 'typeorm';

export class DeviceSessions1790292734984 implements MigrationInterface {
  name = 'DeviceSessions1790292734984';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "auth_sessions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "refreshTokenHash" character varying(64) NOT NULL, "deviceName" character varying(100), "userAgent" character varying(300), "ip" character varying(64), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "lastUsedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_641507381f32580e8479efc36cd" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_925b24d7fc2f9324ce972aee02" ON "auth_sessions" ("userId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_167b8001a5a5b2aa5ffb94bb5e" ON "auth_sessions" ("refreshTokenHash") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4d5b325649caf1628a6e2e2be1" ON "auth_sessions" ("expiresAt") `,
    );
    // Users signed in before keep their session: their refresh token (no
    // session id inside) is found by its hash and rotated into this row.
    await queryRunner.query(
      `INSERT INTO "auth_sessions" ("userId", "refreshTokenHash", "createdAt", "lastUsedAt", "expiresAt")
       SELECT id, "refreshTokenHash", COALESCE("lastLogin", now()), COALESCE("lastLogin", now()),
              now() + interval '7 days'
         FROM "users"
        WHERE "refreshTokenHash" IS NOT NULL AND "deletedAt" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "refreshTokenHash"`,
    );
    await queryRunner.query(`ALTER TABLE "push_devices" ADD "sessionId" uuid`);
    await queryRunner.query(
      `CREATE INDEX "IDX_07234224c1b5dcbc427f5ccd9b" ON "push_devices" ("sessionId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ADD CONSTRAINT "FK_925b24d7fc2f9324ce972aee025" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "push_devices" ADD CONSTRAINT "FK_07234224c1b5dcbc427f5ccd9bc" FOREIGN KEY ("sessionId") REFERENCES "auth_sessions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "push_devices" DROP CONSTRAINT "FK_07234224c1b5dcbc427f5ccd9bc"`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" DROP CONSTRAINT "FK_925b24d7fc2f9324ce972aee025"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_07234224c1b5dcbc427f5ccd9b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "push_devices" DROP COLUMN "sessionId"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "refreshTokenHash" character varying(64)`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_4d5b325649caf1628a6e2e2be1"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_167b8001a5a5b2aa5ffb94bb5e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_925b24d7fc2f9324ce972aee02"`,
    );
    await queryRunner.query(`DROP TABLE "auth_sessions"`);
  }
}
