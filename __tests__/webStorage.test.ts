/** @jest-environment node */
import 'fake-indexeddb/auto';

import { webcrypto } from 'node:crypto';

import { createWebSecretStore } from '@/auth/webSecretStore';
import { listCourses, upsertCourses, syncCourseFiles, listCourseFiles } from '@/db';
import { openWebDb, type BlobStore } from '@/db/webDb';
import { openKv, type KvStore } from '@/lib/idb';

class MemoryBlobStore implements BlobStore {
  bytes: Uint8Array | null = null;
  saves = 0;
  async load() {
    return this.bytes;
  }
  async save(bytes: Uint8Array) {
    this.bytes = bytes;
    this.saves++;
  }
}

const course = (id: string) => ({ id, title: id, code: null, term: null });

describe('web database (sql.js + blob store)', () => {
  it('creates the schema on first open and saves it', async () => {
    const store = new MemoryBlobStore();
    const { db } = await openWebDb(store);
    expect(listCourses(db)).toEqual([]);
    expect(store.bytes).not.toBeNull();
  });

  it('persists writes and restores them in a new session', async () => {
    const store = new MemoryBlobStore();
    const first = await openWebDb(store, { saveDelayMs: 5 });
    upsertCourses(first.db, [course('c1'), course('c2')]);
    await first.flush();

    const second = await openWebDb(store);
    expect(listCourses(second.db).map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('saves automatically after a short delay, in one batch per burst', async () => {
    const store = new MemoryBlobStore();
    const { db } = await openWebDb(store, { saveDelayMs: 20 });
    const before = store.saves;
    upsertCourses(db, [course('a')]);
    upsertCourses(db, [course('b')]);
    expect(store.saves).toBe(before); // not yet
    await new Promise((r) => setTimeout(r, 120));
    expect(store.saves).toBe(before + 1);

    const reopened = await openWebDb(store);
    expect(listCourses(reopened.db)).toHaveLength(2);
  });

  it('does not write when nothing changed', async () => {
    const store = new MemoryBlobStore();
    const web = await openWebDb(store);
    const saves = store.saves;
    listCourses(web.db);
    await web.flush();
    expect(store.saves).toBe(saves);
  });

  it('keeps foreign keys enforced after a save (sql.js resets PRAGMAs on export)', async () => {
    const store = new MemoryBlobStore();
    const web = await openWebDb(store, { saveDelayMs: 5 });
    upsertCourses(web.db, [course('c1')]);
    syncCourseFiles(
      web.db,
      'c1',
      [
        {
          id: 'f',
          courseId: 'c1',
          parentId: null,
          name: 'f.pdf',
          kind: 'pdf',
          mimeType: null,
          size: null,
          remoteUrl: null,
          modifiedAt: null,
          source: 'resources',
        },
      ],
      { markNew: false },
    );
    await web.flush(); // triggers export()

    // Cascade delete still works, so foreign keys are on.
    upsertCourses(web.db, [], { removeMissing: true });
    expect(listCourseFiles(web.db, 'c1')).toEqual([]);
  });

  it('re-applying migrations on an existing database is harmless', async () => {
    const store = new MemoryBlobStore();
    const a = await openWebDb(store);
    upsertCourses(a.db, [course('c1')]);
    await a.flush();
    const b = await openWebDb(store);
    const c = await openWebDb(store);
    expect(listCourses(b.db)).toHaveLength(1);
    expect(listCourses(c.db)).toHaveLength(1);
  });
});

describe('IndexedDB key-value helper', () => {
  it('stores, reads and deletes values, including binary data', async () => {
    const kv = openKv('test-kv-1');
    expect(await kv.get('x')).toBeUndefined();
    await kv.set('x', { a: 1 });
    await kv.set('bytes', new Uint8Array([1, 2, 3]));
    expect(await kv.get('x')).toEqual({ a: 1 });
    expect(Array.from((await kv.get<Uint8Array>('bytes'))!)).toEqual([1, 2, 3]);
    await kv.delete('x');
    expect(await kv.get('x')).toBeUndefined();
  });

  it('is isolated per database name', async () => {
    await openKv('test-kv-a').set('k', 1);
    expect(await openKv('test-kv-b').get('k')).toBeUndefined();
  });
});

// Real IndexedDB keeps CryptoKey objects intact; fake-indexeddb does not, so the crypto logic is
// tested against a by-reference store. (The real-browser round trip is covered by the browser smoke test.)
function memoryKv(): KvStore {
  const m = new Map<string, unknown>();
  return {
    get: async <T>(k: string) => m.get(k) as T | undefined,
    set: async (k, v) => void m.set(k, v),
    delete: async (k) => void m.delete(k),
  };
}

describe('web secret store (AES-GCM)', () => {
  const make = (_name: string) =>
    createWebSecretStore(memoryKv(), webcrypto.subtle as SubtleCrypto);

  it('round-trips secrets and returns null for missing ones', async () => {
    const s = make('sec-1');
    expect(await s.get('nope')).toBeNull();
    await s.set('session', JSON.stringify({ cookie: 'JSESSIONID=abc' }));
    expect(await s.get('session')).toBe('{"cookie":"JSESSIONID=abc"}');
    await s.delete('session');
    expect(await s.get('session')).toBeNull();
  });

  it('never stores the plaintext', async () => {
    const kv = memoryKv();
    const s = createWebSecretStore(kv, webcrypto.subtle as SubtleCrypto);
    await s.set('creds', 'hunter2-plain');
    const sealed = await kv.get<{ iv: Uint8Array; data: ArrayBuffer }>('secret:creds');
    const stored = Buffer.from(sealed!.data).toString('utf8');
    expect(stored).not.toContain('hunter2');
    expect(JSON.stringify(sealed)).not.toContain('hunter2');
  });

  it('uses a fresh IV each time and survives a reopen with the same key', async () => {
    const kv = memoryKv();
    const a = createWebSecretStore(kv, webcrypto.subtle as SubtleCrypto);
    await a.set('k', 'same');
    const iv1 = Array.from((await kv.get<{ iv: Uint8Array }>('secret:k'))!.iv);
    await a.set('k', 'same');
    const iv2 = Array.from((await kv.get<{ iv: Uint8Array }>('secret:k'))!.iv);
    expect(iv1).not.toEqual(iv2);

    const reopened = createWebSecretStore(kv, webcrypto.subtle as SubtleCrypto);
    expect(await reopened.get('k')).toBe('same');
  });

  it('treats tampered data as absent', async () => {
    const kv = memoryKv();
    const s = createWebSecretStore(kv, webcrypto.subtle as SubtleCrypto);
    await s.set('k', 'value');
    const sealed = await kv.get<{ iv: Uint8Array; data: ArrayBuffer }>('secret:k');
    const bytes = new Uint8Array(sealed!.data);
    bytes[0] = (bytes[0]! + 1) % 256;
    await kv.set('secret:k', { iv: sealed!.iv, data: bytes.buffer });
    expect(await s.get('k')).toBeNull();
  });

  it('the key is not extractable', async () => {
    const kv = memoryKv();
    const s = createWebSecretStore(kv, webcrypto.subtle as SubtleCrypto);
    await s.set('k', 'v');
    const key = await kv.get<CryptoKey>('aes-key');
    expect(key?.extractable).toBe(false);
    await expect(webcrypto.subtle.exportKey('raw', key!)).rejects.toThrow();
  });
});
