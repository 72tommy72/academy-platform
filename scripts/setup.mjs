// npm run setup: install both sides, create the env files, start the database,
// run the migrations and the seeds. Safe to run again.
import { backend, frontend, install, ensureEnv, startDatabase, migrateAndSeed, log, ADMIN, DEMO_PASSWORD, PORTS } from './_shared.mjs';

const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
    console.error(`\n! Node 22 or newer is required, this is ${process.versions.node}`);
    process.exit(1);
}

install(backend);
install(frontend);
ensureEnv();
await startDatabase();
await migrateAndSeed({ skipIfPopulated: true });

log('Ready');
console.log(`
  API     http://localhost:${PORTS.api}/api/v1
  Web     http://localhost:${PORTS.web}
  Docs    http://localhost:${PORTS.api}/docs
  Database postgresql://localhost:${PORTS.db}/lms

  Admin: ${ADMIN.email} / ${ADMIN.password}
  Demo accounts use the password ${DEMO_PASSWORD}

  Next: npm run dev
`);
