import { desc, eq } from 'drizzle-orm';

import { settings, syncRuns } from '../schema';
import type { Db } from '../types';

// ------------------------------------------------------------- sync runs

export function startSyncRun(db: Db, at: string): number {
  return db
    .insert(syncRuns)
    .values({ startedAt: at, status: 'running' })
    .returning({ id: syncRuns.id })
    .get().id;
}

export function finishSyncRun(
  db: Db,
  id: number,
  at: string,
  status: 'success' | 'partial' | 'failed',
  error?: string | null,
) {
  db.update(syncRuns)
    .set({ finishedAt: at, status, error: error ?? null })
    .where(eq(syncRuns.id, id))
    .run();
}

export function lastSyncRun(db: Db) {
  return db.select().from(syncRuns).orderBy(desc(syncRuns.id)).limit(1).get() ?? null;
}

export function lastSuccessfulSyncAt(db: Db): string | null {
  const rows = db.select().from(syncRuns).orderBy(desc(syncRuns.id)).limit(20).all();
  return rows.find((r) => r.status === 'success' || r.status === 'partial')?.finishedAt ?? null;
}

// -------------------------------------------------------------- settings

/** Known setting keys. Secrets (cookies, passwords) never go here: use SecureStore. */
export type SettingKey =
  | 'demoMode'
  | 'baseUrl'
  | 'capabilities'
  | 'themePreference'
  | 'backgroundSync'
  | 'wifiOnlyDownloads'
  | 'reminderOffsetsHours'
  /** The latest term seen; older-term courses are hidden once whenever it changes. */
  | 'currentTerm'
  /** Set after the first announcements sync, which marks the backlog as read. */
  | 'announcementsBaseline';

export function getSetting(db: Db, key: SettingKey): string | null {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;
}

export function setSetting(db: Db, key: SettingKey, value: string) {
  db.insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
}

export function deleteSetting(db: Db, key: SettingKey) {
  db.delete(settings).where(eq(settings.key, key)).run();
}

export function getBooleanSetting(db: Db, key: SettingKey, fallback = false): boolean {
  const v = getSetting(db, key);
  return v === null ? fallback : v === 'true';
}
