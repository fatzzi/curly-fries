import { drizzle } from 'drizzle-orm/sql-js';
import initSqlJs from 'sql.js';

import migrations from '../../drizzle/migrations';
import * as schema from './schema';
import type { Db } from './types';

/**
 * Web database: SQLite compiled to WASM (sql.js) running in memory, persisted as one binary blob in
 * IndexedDB. The repositories only need a synchronous Drizzle SQLite database, so they run on this
 * exactly as they do on expo-sqlite.
 */
export interface BlobStore {
  load(): Promise<Uint8Array | null>;
  save(bytes: Uint8Array): Promise<void>;
}

export interface WebDb {
  db: Db;
  /** Writes pending changes to the blob store now. */
  flush(): Promise<void>;
}

export interface WebDbOptions {
  /** Where sql.js finds its .wasm file (the web build serves it from the site root). */
  locateFile?: (file: string) => string;
  /** Delay before a write burst is saved. */
  saveDelayMs?: number;
}

const MUTATING = new Set(['insert', 'update', 'delete', 'run', 'transaction']);

interface MigrationMeta {
  sql: string[];
  folderMillis: number;
  hash: string;
  bps: boolean;
}

/** Same shape the Expo migrator builds from drizzle/migrations.js (no filesystem on the web). */
function readMigrations(): MigrationMeta[] {
  const { journal, migrations: sqlByName } = migrations as {
    journal: { entries: { idx: number; tag: string; when: number; breakpoints: boolean }[] };
    migrations: Record<string, string>;
  };
  return journal.entries.map((e) => {
    const sql = sqlByName[`m${String(e.idx).padStart(4, '0')}`];
    if (!sql) throw new Error(`Missing migration: ${e.tag}`);
    return {
      sql: sql.split('--> statement-breakpoint'),
      bps: e.breakpoints,
      folderMillis: e.when,
      hash: '',
    };
  });
}

export async function openWebDb(store: BlobStore, opts: WebDbOptions = {}): Promise<WebDb> {
  const SQL = await initSqlJs({ locateFile: opts.locateFile });
  const saved = await store.load();
  const sqlite = saved ? new SQL.Database(saved) : new SQL.Database();
  sqlite.run('PRAGMA foreign_keys = ON;');

  const raw = drizzle(sqlite, { schema });
  const internals = raw as unknown as {
    dialect: { migrate(m: MigrationMeta[], session: unknown): void };
    session: unknown;
  };
  internals.dialect.migrate(readMigrations(), internals.session);

  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();

  const flush = (): Promise<void> => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    chain = chain.then(async () => {
      if (!dirty) return;
      dirty = false;
      const bytes = sqlite.export();
      // export() closes and reopens the database, which resets PRAGMAs.
      sqlite.run('PRAGMA foreign_keys = ON;');
      await store.save(bytes);
    });
    return chain;
  };

  const markDirty = () => {
    dirty = true;
    timer ??= setTimeout(() => {
      timer = null;
      void flush().catch(() => {});
    }, opts.saveDelayMs ?? 200);
  };

  // Any write call schedules a save; the timer fires after the (synchronous) statement has run.
  const db = new Proxy(raw, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        if (typeof prop === 'string' && MUTATING.has(prop)) markDirty();
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  }) as unknown as Db;

  // The migrations may have just created the schema: persist it.
  markDirty();
  await flush();

  return { db, flush };
}
