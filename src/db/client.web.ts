import { openKv } from '@/lib/idb';

import type { Db } from './types';
import { openWebDb, type BlobStore, type WebDb } from './webDb';

const KEY = 'sqlite';
// Files in the exported site's root (copied there by scripts/copy-wasm.js).
const locateFile = (file: string) => `/${file}`;

let instance: WebDb | null = null;
let starting: Promise<WebDb> | null = null;

function idbBlobStore(): BlobStore {
  const kv = openKv('curlyfries-db');
  return {
    load: async () => (await kv.get<Uint8Array>(KEY)) ?? null,
    save: (bytes) => kv.set(KEY, bytes),
  };
}

/** Opens (once) the browser database. Call before the first `getDb()`; DbProvider.web does this. */
export function initWebDb(): Promise<WebDb> {
  starting ??= openWebDb(idbBlobStore(), { locateFile }).then((web) => {
    instance = web;
    // Save when the page goes away or into the background (the debounce timer may not get to run).
    const flush = () => void web.flush().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
    window.addEventListener('pagehide', flush);
    // Ask the browser not to evict our data when storage is tight.
    void navigator.storage?.persist?.().catch(() => {});
    return web;
  });
  return starting;
}

export function getDb(): Db {
  if (!instance) throw new Error('The database is not ready yet.');
  return instance.db;
}
