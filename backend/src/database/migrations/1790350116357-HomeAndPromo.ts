import { MigrationInterface, QueryRunner } from 'typeorm';

export class HomeAndPromo1790350116357 implements MigrationInterface {
  name = 'HomeAndPromo1790350116357';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."home_banners_linktype_enum" AS ENUM('none', 'course', 'bundle', 'category', 'subscription', 'url')`,
    );
    await queryRunner.query(
      `CREATE TABLE "home_banners" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "title" character varying(120) NOT NULL, "subtitle" character varying(200), "imageUrl" character varying(500) NOT NULL, "linkType" "public"."home_banners_linktype_enum" NOT NULL DEFAULT 'none', "linkTarget" character varying(500), "locale" character varying(5), "position" smallint NOT NULL DEFAULT '0', "isActive" boolean NOT NULL DEFAULT true, "startsAt" TIMESTAMP WITH TIME ZONE, "endsAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_f38a619c5a7cb0c0fa0649ae000" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9098fdd253342e0c621762dc87" ON "home_banners" ("isActive", "position") `,
    );
    await queryRunner.query(
      `CREATE TABLE "featured_courses" ("courseId" uuid NOT NULL, "position" smallint NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_72b2305bf4797ea0b238e8649e8" PRIMARY KEY ("courseId"))`,
    );
    await queryRunner.query(`ALTER TABLE "courses" ADD "promoLessonId" uuid`);
    await queryRunner.query(
      `ALTER TABLE "courses" ADD CONSTRAINT "FK_a40578469c988955944ee47c529" FOREIGN KEY ("promoLessonId") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "featured_courses" ADD CONSTRAINT "FK_72b2305bf4797ea0b238e8649e8" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "featured_courses" DROP CONSTRAINT "FK_72b2305bf4797ea0b238e8649e8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" DROP CONSTRAINT "FK_a40578469c988955944ee47c529"`,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" DROP COLUMN "promoLessonId"`,
    );
    await queryRunner.query(`DROP TABLE "featured_courses"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9098fdd253342e0c621762dc87"`,
    );
    await queryRunner.query(`DROP TABLE "home_banners"`);
    await queryRunner.query(`DROP TYPE "public"."home_banners_linktype_enum"`);
  }
}
