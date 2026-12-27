// npm run reset: drop the schema and rebuild it (migrations + seeds).
import { startDatabase, migrateAndSeed, databaseClient, log } from './_shared.mjs';

await startDatabase();

log('Dropping the public schema');
const client = databaseClient();
await client.connect();
await client.query('drop schema public cascade');
await client.query('create schema public');
await client.end();

await migrateAndSeed();

log('Database reset. npm run dev when you are ready.');
