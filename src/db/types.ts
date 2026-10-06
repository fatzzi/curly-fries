import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import type * as schema from './schema';

/**
 * Repositories only need a synchronous Drizzle SQLite database. In the app that is expo-sqlite;
 * in tests it is sql.js (pure WASM), so repository logic runs under Jest without a device.
 */
export type Db = BaseSQLiteDatabase<'sync', any, typeof schema>;

/** Rows per statement when using `IN (...)`: stays under SQLite's variable limit. */
export const CHUNK = 400;

export function chunk<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Escapes `%`, `_` and `\` for a LIKE pattern used with `ESCAPE '\'`. */
export function likePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}
