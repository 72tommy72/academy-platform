// Shared helpers for setup / dev / reset. No dependencies: plain Node.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const backend = join(root, 'backend');
export const frontend = join(root, 'frontend');

export const PORTS = { web: 5206, api: 3106, db: 5506 };
export const ADMIN = { email: 'admin@academy.dev', password: 'Academy1234!' };
export const DEMO_PASSWORD = 'Academy1234!';

export const log = (text) => console.log(`\n> ${text}`);
export const die = (text) => { console.error(`\n! ${text}`); process.exit(1); };

export function run(command, args, cwd, extraEnv = {}) {
    const result = spawnSync(command, args, {
        cwd,
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env: { ...process.env, ...extraEnv },
    });
    if (result.status !== 0) die(`${command} ${args.join(' ')} failed in ${cwd}`);
}

export function install(folder) {
    const hasLock = existsSync(join(folder, 'package-lock.json'));
    log(`Installing ${folder === backend ? 'API' : 'web'} (${hasLock ? 'npm ci' : 'npm install'})`);
    run('npm', hasLock ? ['ci', '--no-audit', '--no-fund'] : ['install', '--no-audit', '--no-fund'], folder);
}

export function envValue(file, key) {
    if (!existsSync(file)) return undefined;
    const line = readFileSync(file, 'utf8').split(/\r?\n/).find((row) => row.startsWith(`${key}=`));
    return line ? line.slice(key.length + 1).trim() : undefined;
}

const setKey = (text, key, value) =>
    text.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`);

export function ensureEnv() {
    const apiEnv = join(backend, '.env');
    if (existsSync(apiEnv)) {
        log('Keeping existing backend/.env');
    } else {
        log('Creating backend/.env (npm run env:init)');
        run('npm', ['run', 'env:init'], backend);
        let text = readFileSync(apiEnv, 'utf8');
        const values = {
            NODE_ENV: 'development',
            PORT: String(PORTS.api),
            APP_URL: `http://localhost:${PORTS.api}`,
            FRONTEND_URL: `http://localhost:${PORTS.web}`,
            CORS_ORIGINS: `http://localhost:${PORTS.web}`,
            DB_HOST: 'localhost',
            DB_PORT: String(PORTS.db),
            DB_USERNAME: 'postgres',
            DB_PASSWORD: 'postgres',
            DB_NAME: 'lms',
            DB_RUN_MIGRATIONS: 'false',
            ADMIN_EMAIL: ADMIN.email,
            ADMIN_PASSWORD: ADMIN.password,
            ADMIN_NAME: 'Academy Admin',
            DEMO_PASSWORD,
        };
        for (const [key, value] of Object.entries(values)) text = setKey(text, key, value);
        writeFileSync(apiEnv, text);
        log('Pointed backend/.env at the local ports');
    }

    const webEnv = join(frontend, '.env.local');
    if (existsSync(webEnv)) {
        log('Keeping existing frontend/.env.local');
    } else {
        const example = join(frontend, '.env.example');
        if (!existsSync(example)) die(`Missing ${example}`);
        const text = readFileSync(example, 'utf8')
            .replace(/^VITE_API_BASE=.*$/m, `VITE_API_BASE=http://localhost:${PORTS.api}/api/v1`);
        writeFileSync(webEnv, text);
        log('Created frontend/.env.local from .env.example');
    }
}

export function hasDocker() {
    const result = spawnSync('docker', ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' });
    return result.status === 0;
}

const canConnect = (port) => new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(1500);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
    socket.once('error', () => resolve(false));
});

export async function startDatabase() {
    if (await canConnect(PORTS.db)) {
        log(`Database already running on port ${PORTS.db}`);
        return;
    }
    if (!hasDocker()) {
        die(`No database on port ${PORTS.db} and Docker is not available.\n  Start Docker Desktop, or point DB_HOST/DB_PORT in backend/.env at a PostgreSQL you run yourself.`);
    }
    log(`Starting the database (docker compose up -d --wait db), port ${PORTS.db}`);
    run('docker', ['compose', 'up', '-d', '--wait', 'db'], root);
    for (let attempt = 0; attempt < 40; attempt += 1) {
        if (await canConnect(PORTS.db)) return;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    die(`The database container started but port ${PORTS.db} never answered.`);
}

export function databaseClient() {
    const require = createRequire(join(backend, 'package.json'));
    const { Client } = require('pg');
    const file = join(backend, '.env');
    return new Client({
        host: envValue(file, 'DB_HOST') || 'localhost',
        port: Number(envValue(file, 'DB_PORT') || PORTS.db),
        user: envValue(file, 'DB_USERNAME') || 'postgres',
        password: envValue(file, 'DB_PASSWORD') || 'postgres',
        database: envValue(file, 'DB_NAME') || 'lms',
    });
}

async function schemaHasTables() {
    const client = databaseClient();
    try {
        await client.connect();
        const result = await client.query(
            "select count(*)::int as n from information_schema.tables where table_schema = 'public'",
        );
        return result.rows[0].n > 0;
    } catch {
        return false;
    } finally {
        await client.end().catch(() => {});
    }
}

export async function migrateAndSeed({ skipIfPopulated = false } = {}) {
    log('Building the API');
    run('npm', ['run', 'build'], backend);
    if (skipIfPopulated && (await schemaHasTables())) {
        log('The database already holds data: keeping it (npm run reset rebuilds it)');
        return;
    }
    log('Running the migrations (npm run migration:run)');
    run('npm', ['run', 'migration:run'], backend);
    log('Creating the admin account (npm run seed:admin)');
    run('npm', ['run', 'seed:admin'], backend);
    log('Loading the demo data (npm run seed:demo)');
    run('npm', ['run', 'seed:demo'], backend);
}
