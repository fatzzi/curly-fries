import { createStore } from 'zustand/vanilla';

import { clearAllDownloads, clearFileDownload, getFile, setFileDownloaded, type Db } from '@/db';
import { log } from '@/lib/logger';
import type { SakaiClient } from '@/sakai/client';
import { AuthExpiredError, CancelledError, NetworkError, SakaiError } from '@/sakai/errors';

export interface FileStorage {
  saveDownload(
    fileId: string,
    name: string,
    data: ArrayBuffer,
    mime: string | null,
  ): Promise<string>;
  removeDownload(localPath: string): Promise<void>;
  clearDownloads(): Promise<void>;
}

export type JobStatus = 'queued' | 'downloading' | 'done' | 'failed' | 'cancelled';

export interface DownloadJob {
  fileId: string;
  name: string;
  status: JobStatus;
  error?: string;
}

export interface DownloadState {
  jobs: DownloadJob[];
  /** Bumped when a file finished downloading or was removed (queries refetch). */
  version: number;
}

export interface DownloadDeps {
  db: Db;
  getClient: () => SakaiClient | null;
  storage: FileStorage;
  /** Demo mode has no server: files are generated locally instead. */
  demoFile?: (name: string, mime: string | null) => ArrayBuffer | null;
  now?: () => Date;
  concurrency?: number;
}

function message(e: unknown): string {
  if (e instanceof AuthExpiredError) return 'Session expired. Sign in again.';
  if (e instanceof NetworkError) return e.message;
  if (e instanceof SakaiError) return e.message;
  return 'Download failed.';
}

/**
 * Download queue: at most `concurrency` files at a time, each cancellable, finished jobs stay listed
 * until cleared. Files are fetched with the Sakai session and stored on the device; the database
 * records where (`localPath`) so they open offline.
 */
export function createDownloadManager(deps: DownloadDeps) {
  const { db, storage } = deps;
  const now = deps.now ?? (() => new Date());
  const concurrency = deps.concurrency ?? 2;
  const store = createStore<DownloadState>(() => ({ jobs: [], version: 0 }));
  const controllers = new Map<string, AbortController>();
  const waiters = new Map<string, ((ok: boolean) => void)[]>();
  let running = 0;

  const patch = (fileId: string, p: Partial<DownloadJob>) =>
    store.setState((s) => ({
      jobs: s.jobs.map((j) => (j.fileId === fileId ? { ...j, ...p } : j)),
    }));
  const bump = () => store.setState((s) => ({ version: s.version + 1 }));
  const settle = (fileId: string, ok: boolean) => {
    for (const w of waiters.get(fileId) ?? []) w(ok);
    waiters.delete(fileId);
  };

  async function runJob(job: DownloadJob) {
    const controller = new AbortController();
    controllers.set(job.fileId, controller);
    patch(job.fileId, { status: 'downloading' });
    try {
      const file = getFile(db, job.fileId);
      if (!file || file.kind === 'folder') throw new SakaiError('File not found.', 'missing');
      let data: ArrayBuffer | null = deps.demoFile?.(file.name, file.mimeType) ?? null;
      let mime = file.mimeType;
      if (!data) {
        const client = deps.getClient();
        if (!client || !file.remoteUrl) throw new SakaiError('Not signed in.', 'auth');
        const res = await client.download(file.remoteUrl, { signal: controller.signal });
        data = res.data;
        mime = mime ?? (res.contentType.split(';')[0]?.trim() || null);
      }
      if (controller.signal.aborted) throw new CancelledError();
      const path = await storage.saveDownload(file.id, file.name, data, mime);
      setFileDownloaded(db, file.id, path, now().toISOString(), data.byteLength);
      patch(job.fileId, { status: 'done' });
      bump();
      settle(job.fileId, true);
    } catch (e) {
      const cancelled = e instanceof CancelledError;
      if (!cancelled) log.warn('download failed', { reason: (e as Error).name });
      patch(
        job.fileId,
        cancelled ? { status: 'cancelled' } : { status: 'failed', error: message(e) },
      );
      settle(job.fileId, false);
    } finally {
      controllers.delete(job.fileId);
    }
  }

  function pump() {
    while (running < concurrency) {
      const next = store.getState().jobs.find((j) => j.status === 'queued');
      if (!next) return;
      running++;
      void runJob(next).finally(() => {
        running--;
        pump();
      });
    }
  }

  const api = {
    store,
    getState: () => store.getState(),

    /** Queues files (already downloaded or queued ones are skipped). */
    enqueue(fileIds: string[]) {
      const jobs = store.getState().jobs;
      const add: DownloadJob[] = [];
      for (const id of fileIds) {
        const f = getFile(db, id);
        if (!f || f.kind === 'folder' || f.localPath) continue;
        const existing = jobs.find((j) => j.fileId === id);
        if (existing && (existing.status === 'queued' || existing.status === 'downloading'))
          continue;
        add.push({ fileId: id, name: f.name, status: 'queued' });
      }
      if (add.length) {
        const ids = new Set(add.map((j) => j.fileId));
        store.setState((s) => ({ jobs: [...s.jobs.filter((j) => !ids.has(j.fileId)), ...add] }));
        pump();
      }
    },

    /** Downloads one file (or reuses the copy on the device); resolves to whether it is available. */
    ensure(fileId: string): Promise<boolean> {
      const f = getFile(db, fileId);
      if (f?.localPath) return Promise.resolve(true);
      const p = new Promise<boolean>((resolve) => {
        waiters.set(fileId, [...(waiters.get(fileId) ?? []), resolve]);
      });
      api.enqueue([fileId]);
      const job = store.getState().jobs.find((j) => j.fileId === fileId);
      if (!job) settle(fileId, false);
      return p;
    },

    cancel(fileId: string) {
      const job = store.getState().jobs.find((j) => j.fileId === fileId);
      if (!job) return;
      if (job.status === 'queued') {
        patch(fileId, { status: 'cancelled' });
        settle(fileId, false);
      } else controllers.get(fileId)?.abort();
    },

    cancelAll() {
      for (const j of store.getState().jobs) {
        if (j.status === 'queued' || j.status === 'downloading') api.cancel(j.fileId);
      }
    },

    /** Removes finished/failed/cancelled entries from the list. */
    clearFinished() {
      store.setState((s) => ({
        jobs: s.jobs.filter((j) => j.status === 'queued' || j.status === 'downloading'),
      }));
    },

    async remove(fileId: string) {
      const f = getFile(db, fileId);
      if (f?.localPath) await storage.removeDownload(f.localPath);
      clearFileDownload(db, fileId);
      bump();
    },

    /** Deletes local copies of files that vanished from Sakai (called after a sync). */
    async removeLocal(localPaths: string[]) {
      for (const p of localPaths) await storage.removeDownload(p);
      if (localPaths.length) bump();
    },

    async removeAll() {
      api.cancelAll();
      await storage.clearDownloads();
      clearAllDownloads(db);
      bump();
    },
  };
  return api;
}

export type DownloadManager = ReturnType<typeof createDownloadManager>;
