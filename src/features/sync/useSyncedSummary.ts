import { useQuery } from '@tanstack/react-query';

import {
  countUnreadAnnouncements,
  lastSuccessfulSyncAt,
  listCourses,
  listNewFiles,
  listPending,
} from '@/db';
import { getDb } from '@/db/client';
import { useSync } from '@/sync';

export interface SyncedSummary {
  lastSyncedAt: string | null;
  courses: number;
  upcoming: { id: string; title: string; dueAt: string; course: string | null; color: string }[];
  pendingCount: number;
  newFiles: number;
  unreadAnnouncements: number;
}

/** What is in the local database right now; refetches whenever a sync changes data. */
export function useSyncedSummary() {
  const version = useSync((s) => s.dataVersion);
  return useQuery({
    queryKey: ['synced-summary', version],
    queryFn: (): SyncedSummary => {
      const db = getDb();
      const courses = listCourses(db);
      const byId = new Map(courses.map((c) => [c.id, c]));
      const pending = listPending(db, { from: new Date().toISOString() });
      return {
        lastSyncedAt: lastSuccessfulSyncAt(db),
        courses: courses.length,
        pendingCount: pending.length,
        upcoming: pending.slice(0, 5).map((d) => {
          const c = d.courseId ? byId.get(d.courseId) : undefined;
          return {
            id: d.id,
            title: d.title,
            dueAt: d.dueAt,
            course: c ? (c.code ?? c.title) : null,
            color: c?.color ?? '#999',
          };
        }),
        newFiles: listNewFiles(db, 100).length,
        unreadAnnouncements: countUnreadAnnouncements(db),
      };
    },
  });
}
