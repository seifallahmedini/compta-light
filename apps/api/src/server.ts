import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db/client.js';

const config = loadConfig();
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
