import { useStore } from 'zustand';

import { getAuthService } from '@/auth';
import { getDb } from '@/db/client';
import { demoFile } from '@/demo/sampleFiles';

import { createDownloadManager, type DownloadManager, type DownloadState } from './downloadManager';
import * as storage from './storage';

let instance: DownloadManager | null = null;

/** The app-wide download queue, using the signed-in Sakai session (or demo files in demo mode). */
export function getDownloadManager(): DownloadManager {
  instance ??= createDownloadManager({
    db: getDb(),
    storage,
    getClient: () => getAuthService().getClient(),
    demoFile: (name, mime) =>
      getAuthService().getState().status === 'demo' ? demoFile(name, mime) : null,
  });
  return instance;
}

export function useDownloads<T>(selector: (s: DownloadState) => T): T {
  return useStore(getDownloadManager().store, selector);
}

export { readDownload } from './storage';
