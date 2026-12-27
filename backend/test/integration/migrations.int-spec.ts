/**
 * Every migration on an empty database: up, schema identical to the
 * entities, then all the way down. Uses the DB credentials from .env and a
 * throwaway database.
 */
import 'dotenv/config';
import { DataSource } from 'typeorm';
import { buildTypeOrmOptions } from '../../src/config/typeorm.config';

const DB = `lms_migrations_${process.pid}`;
const options = (database: string) =>
  buildTypeOrmOptions((key) =>
    key === 'DB_NAME'
      ? database
      : key === 'DB_RUN_MIGRATIONS'
        ? 'false'
        : process.env[key],
  );

describe('Migrations (integration)', () => {
  let admin: DataSource;
  let db: DataSource;

  beforeAll(async () => {
    admin = await new DataSource({
      ...options('postgres'),
      migrations: [],
      entities: [],
    }).initialize();
    await admin.query(`DROP DATABASE IF EXISTS ${DB}`);
    await admin.query(`CREATE DATABASE ${DB}`);
    db = await new DataSource(options(DB)).initialize();
  });

  afterAll(async () => {
    await db?.destroy();
    await admin?.query(`DROP DATABASE IF EXISTS ${DB}`);
    await admin?.destroy();
  });

  it('run on an empty database', async () => {
    const ran = await db.runMigrations();
    expect(ran.length).toBe(db.migrations.length);
  });

  it('produce exactly the schema the entities describe', async () => {
    const pending = await db.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map((q) => q.query)).toEqual([]);
  });

  it('can all be reverted', async () => {
    for (let i = 0; i < db.migrations.length; i++) {
      await db.undoLastMigration();
    }
    const tables = await db.query<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name <> 'migrations'`,
    );
    expect(tables.map((t) => t.table_name)).toEqual(['typeorm_metadata']);
  });
});
