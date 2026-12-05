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

try {
  await app.listen({ port: config.PORT, host: '0.0.0.0' });
} catch (err) {
  if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.error(
      `\nPort ${config.PORT} is already used, probably by an API left running from before.\n` +
        `Stop it (Windows: Get-NetTCPConnection -LocalPort ${config.PORT} | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }),\n` +
        `or set PORT in apps/api/.env.\n`,
    );
    await pool.end();
    process.exit(1);
  }
  throw err;
}
