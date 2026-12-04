import pg from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema/index.js';

// Money columns are `numeric`: keep them as strings, never parse them to a float.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => value);
// Accounting dates are calendar days: keep 'YYYY-MM-DD', never a JS Date in the server's time zone.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
// int8 (counts, sequences) as string too; callers convert explicitly.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => value);

export type Db = NodePgDatabase<typeof schema>;
export { schema };

export function createPool(connectionString: string, max = 10): pg.Pool {
  return new pg.Pool({ connectionString, max });
}

export function createDb(pool: pg.Pool): Db {
  return drizzle(pool, { schema });
}
