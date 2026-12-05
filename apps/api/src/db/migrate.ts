import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { seedTaxRates } from '../seed/taxRates.js';
import { createDb, createPool } from './client.js';

export const migrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../drizzle',
);

export async function runMigrations(connectionString: string): Promise<void> {
  const pool = createPool(connectionString, 1);
  try {
    const db = createDb(pool);
    await migrate(db, { migrationsFolder });
    await seedTaxRates(db);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  await runMigrations(url);
  console.log('Migrations applied');
}
