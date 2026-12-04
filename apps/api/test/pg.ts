import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createDb, createPool, type Db } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';

export interface TestDatabase {
  url: string;
  pool: pg.Pool;
  db: Db;
  close: () => Promise<void>;
}

/**
 * Gives each test file its own freshly migrated database.
 * Uses TEST_DATABASE_URL (an admin connection) when set; otherwise starts Postgres with Testcontainers.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  let adminUrl = process.env.TEST_DATABASE_URL;
  let stopContainer: (() => Promise<unknown>) | undefined;
  if (!adminUrl) {
    const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
    const container = await new PostgreSqlContainer('postgres:17-alpine').start();
    adminUrl = container.getConnectionUri();
    stopContainer = () => container.stop();
  }

  const dbName = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(adminUrl);
  url.pathname = `/${dbName}`;
  await runMigrations(url.toString());

  const pool = createPool(url.toString(), 5);
  return {
    url: url.toString(),
    pool,
    db: createDb(pool),
    close: async () => {
      await pool.end();
      const cleanup = new pg.Client({ connectionString: adminUrl });
      await cleanup.connect();
      await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await cleanup.end();
      await stopContainer?.();
    },
  };
}
