import path from 'node:path';

import { drizzle } from 'drizzle-orm/sql-js';
import { migrate } from 'drizzle-orm/sql-js/migrator';
import initSqlJs from 'sql.js';

import * as schema from '@/db/schema';
import type { Db } from '@/db/types';

/** In-memory SQLite (sql.js, pure WASM) with the real migrations applied. Use in `@jest-environment node` tests. */
export async function createTestDb(): Promise<Db> {
  const SQL = await initSqlJs();
  const sqlite = new SQL.Database();
  sqlite.run('PRAGMA foreign_keys = ON;');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: path.join(__dirname, '..', 'drizzle') });
  return db as unknown as Db;
}
