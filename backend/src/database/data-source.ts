import 'dotenv/config';
import { DataSource } from 'typeorm';
import { buildTypeOrmOptions } from '../config/typeorm.config';

/**
 * DataSource used by the TypeORM CLI (migration:generate / run / revert).
 * Reads the same .env file the app uses.
 */
export default new DataSource(buildTypeOrmOptions((key) => process.env[key]));
