import { useStore } from 'zustand';

import { getAuthService } from '@/auth';
import { getDb } from '@/db/client';
import { seedDemoData } from '@/demo/seed';
import { getDownloadManager } from '@/features/files';
import { capabilitiesFrom } from '@/sakai/probe';
import { SakaiProvider } from '@/sakai/provider';

import { createSyncEngine, type SyncEngine, type SyncState } from './engine';

export type { SyncOutcome, SyncReason, SyncState } from './engine';

/** Auto-sync when the app is opened or brought back and the last sync is older than this. */
export const STALE_AFTER_MS = 15 * 60_000;

let instance: SyncEngine | null = null;

/** The app-wide sync engine, wired to the signed-in Sakai client. */
export function getSyncEngine(): SyncEngine {
  instance ??= createSyncEngine({
    db: getDb(),
    isDemo: () => getAuthService().getState().status === 'demo',
    reseedDemo: () => seedDemoData(getDb()),
    // Files removed on Sakai: delete their downloaded copies too.
    onChanges: ({ removedFiles }) =>
      getDownloadManager().removeLocal(
        removedFiles.map((f) => f.localPath).filter((p): p is string => !!p),
      ),
    getProvider: () => {
      const auth = getAuthService();
      const client = auth.getClient();
      if (!client) return null;
      const report = auth.getStoredReport();
      return new SakaiProvider(client, report ? capabilitiesFrom(report) : undefined);
    },
  });
  return instance;
}

export function useSync<T>(selector: (s: SyncState) => T): T {
  return useStore(getSyncEngine().store, selector);
}
