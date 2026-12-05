import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db/client.js';
import { runMigrations } from './db/migrate.js';

const config = loadConfig();
// In development, `tsx watch` restarts this file when the code changes (a `git pull` while the app
// runs): apply new migrations then too, so the code never runs against an older database.
if (config.NODE_ENV === 'development') await runMigrations(config.DATABASE_URL);
const pool = createPool(config.DATABASE_URL);
const app = await buildApp({ config, pool });

const close = async () => {
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', close);
process.on('SIGTERM', close);

await app.listen({ port: config.PORT, host: '0.0.0.0' });
