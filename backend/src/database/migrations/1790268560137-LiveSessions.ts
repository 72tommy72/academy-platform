import { MigrationInterface, QueryRunner } from 'typeorm';

export class LiveSessions1790268560137 implements MigrationInterface {
  name = 'LiveSessions1790268560137';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."live_sessions_provider_enum" AS ENUM('link', 'jitsi', 'zoom')`,
    );
    await queryRunner.query(
      `CREATE TABLE "live_sessions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "courseId" uuid NOT NULL, "title" character varying(200) NOT NULL, "description" text, "startsAt" TIMESTAMP WITH TIME ZONE NOT NULL, "durationMinutes" smallint NOT NULL, "provider" "public"."live_sessions_provider_enum" NOT NULL, "joinUrl" text NOT NULL, "hostUrl" text, "providerMeetingId" character varying(64), "recordingUrl" text, "cancelledAt" TIMESTAMP WITH TIME ZONE, "reminderSentAt" TIMESTAMP WITH TIME ZONE, "createdById" uuid, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_cc3225418b55b1e022dbfb6dca5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9f5345c83c5f0a19c1b99fa183" ON "live_sessions" ("startsAt") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bb40f9520ec9bf610472560e6b" ON "live_sessions" ("courseId", "startsAt") `,
    );
    await queryRunner.query(
      `CREATE TABLE "live_session_attendance" ("sessionId" uuid NOT NULL, "userId" uuid NOT NULL, "firstJoinedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "lastJoinedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "joins" smallint NOT NULL DEFAULT '1', CONSTRAINT "PK_d10c21361d8b8ee9b969861103f" PRIMARY KEY ("sessionId", "userId"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "live_sessions" ADD CONSTRAINT "FK_8b1ec708be5725caa1a77aff507" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "live_session_attendance" ADD CONSTRAINT "FK_1abf775491f5f563372b6e82568" FOREIGN KEY ("sessionId") REFERENCES "live_sessions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "live_session_attendance" ADD CONSTRAINT "FK_786280d4e2730a103faa3d14e12" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "live_session_attendance" DROP CONSTRAINT "FK_786280d4e2730a103faa3d14e12"`,
    );
    await queryRunner.query(
      `ALTER TABLE "live_session_attendance" DROP CONSTRAINT "FK_1abf775491f5f563372b6e82568"`,
    );
    await queryRunner.query(
      `ALTER TABLE "live_sessions" DROP CONSTRAINT "FK_8b1ec708be5725caa1a77aff507"`,
    );
    await queryRunner.query(`DROP TABLE "live_session_attendance"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_bb40f9520ec9bf610472560e6b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9f5345c83c5f0a19c1b99fa183"`,
    );
    await queryRunner.query(`DROP TABLE "live_sessions"`);
    await queryRunner.query(`DROP TYPE "public"."live_sessions_provider_enum"`);
  }
}
