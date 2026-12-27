import { join } from 'path';
import { DataSourceOptions } from 'typeorm';

type EnvReader = (key: string) => string | undefined;

const toBool = (value: string | undefined, fallback = false) =>
  value === undefined
    ? fallback
    : ['true', '1', 'yes'].includes(String(value).toLowerCase());

/**
 * Single source of truth for DB options.
 * Used by the Nest app (via ConfigService) and by the TypeORM CLI (via process.env)
 * so migrations and the running app never drift apart.
 */
export const buildTypeOrmOptions = (get: EnvReader): DataSourceOptions => ({
  type: 'postgres',
  host: get('DB_HOST') ?? 'localhost',
  port: Number(get('DB_PORT') ?? 5432),
  username: get('DB_USERNAME'),
  password: get('DB_PASSWORD'),
  database: get('DB_NAME'),
  ssl: toBool(get('DB_SSL')) ? { rejectUnauthorized: false } : false,
  entities: [join(__dirname, '..', '**', '*.entity{.ts,.js}')],
  migrations: [join(__dirname, '..', 'database', 'migrations', '*{.ts,.js}')],
  // Never let TypeORM alter the schema on its own — schema changes go through migrations.
  synchronize: false,
  migrationsRun: toBool(get('DB_RUN_MIGRATIONS')),
  logging: toBool(get('DB_LOGGING')),
});
