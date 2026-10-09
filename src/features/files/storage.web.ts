import { openKv, type KvStore } from '@/lib/idb';

/**
 * Web file storage for downloads: IndexedDB (works offline in the installed iPhone web app).
 * `localPath` in the database is `idb:<file id>`.
 */

let kv: KvStore | null = null;
const store = () => (kv ??= openKv('curly-fries-files'));
const PREFIX = 'idb:';

// Raw bytes rather than a Blob: some WebKit builds refuse to put Blobs in IndexedDB.
interface Stored {
  data: ArrayBuffer;
  type: string;
  name: string;
}

export async function saveDownload(
  fileId: string,
  name: string,
  data: ArrayBuffer,
  mimeType: string | null,
): Promise<string> {
  const value: Stored = { data, type: mimeType || 'application/octet-stream', name };
  await store().set(fileId, value);
  return `${PREFIX}${fileId}`;
}

export async function readDownload(localPath: string): Promise<Blob | null> {
  if (!localPath.startsWith(PREFIX)) return null;
  const v = await store().get<Stored>(localPath.slice(PREFIX.length));
  return v?.data ? new Blob([v.data], { type: v.type }) : null;
}

export async function removeDownload(localPath: string): Promise<void> {
  if (localPath.startsWith(PREFIX)) await store().delete(localPath.slice(PREFIX.length));
}

export async function clearDownloads(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  kv = null;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('curly-fries-files');
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
