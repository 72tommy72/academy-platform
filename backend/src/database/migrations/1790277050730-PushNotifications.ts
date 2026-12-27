import { MigrationInterface, QueryRunner } from 'typeorm';

export class PushNotifications1790277050730 implements MigrationInterface {
  name = 'PushNotifications1790277050730';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."push_devices_platform_enum" AS ENUM('ios', 'android', 'web')`,
    );
    await queryRunner.query(
      `CREATE TABLE "push_devices" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "token" character varying(512) NOT NULL, "platform" "public"."push_devices_platform_enum" NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "lastSeenAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_46b68decfd1164e1a796f48dc4a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_22a1b129dd4362e82805c08785" ON "push_devices" ("userId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_f847e055cb2f1c758694dd9b48" ON "push_devices" ("token") `,
    );
    await queryRunner.query(`ALTER TABLE "notifications" ADD "data" jsonb`);
    await queryRunner.query(
      `ALTER TABLE "push_devices" ADD CONSTRAINT "FK_22a1b129dd4362e82805c087853" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "push_devices" DROP CONSTRAINT "FK_22a1b129dd4362e82805c087853"`,
    );
    await queryRunner.query(`ALTER TABLE "notifications" DROP COLUMN "data"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f847e055cb2f1c758694dd9b48"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_22a1b129dd4362e82805c08785"`,
    );
    await queryRunner.query(`DROP TABLE "push_devices"`);
    await queryRunner.query(`DROP TYPE "public"."push_devices_platform_enum"`);
  }
}
