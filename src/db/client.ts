import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';

import * as schema from './schema';
import type { Db } from './types';

let instance: Db | null = null;

/** The app's SQLite database (lazy, so importing this file never touches native code in tests). */
export function getDb(): Db {
  if (!instance) {
    const sqlite = openDatabaseSync('curlyfries.db');
    sqlite.execSync('PRAGMA foreign_keys = ON;');
    instance = drizzle(sqlite, { schema });
  }
  return instance;
}
