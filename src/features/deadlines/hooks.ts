import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import {
  addManualDeadline,
  deleteManualDeadline,
  getDeadlineWithCourse,
  lastSuccessfulSyncAt,
  listCalendarDeadlines,
  listCourses,
  listDashboardDeadlines,
  listLatestWithCourse,
  listNewFiles,
  markAnnouncementRead,
  setDeadlineCompleted,
  type ManualDeadlineInput,
} from '@/db';
import { getDb } from '@/db/client';
import { useSync } from '@/sync';

/** The current time, refreshed every `ms` so countdowns and groups stay correct. */
export function useNow(ms = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Query key prefix for everything read from SQLite; refetched after every sync. */
const useDataKey = () => ['db', useSync((s) => s.dataVersion)] as const;

export function useDashboard(now: Date) {
  const key = useDataKey();
  // Re-run when the minute changes so items move between groups.
  const minute = Math.floor(now.getTime() / 60_000);
  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: [...key, 'dashboard', minute],
    queryFn: () => {
      const db = getDb();
      return {
        deadlines: listDashboardDeadlines(db, { now }),
        newFiles: listNewFiles(db, 10),
        announcements: listLatestWithCourse(db, 5),
        lastSyncedAt: lastSuccessfulSyncAt(db),
      };
    },
  });
}

export function useCalendarDeadlines(fromIso: string, toIso: string) {
  const key = useDataKey();
  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: [...key, 'calendar', fromIso, toIso],
    queryFn: () => listCalendarDeadlines(getDb(), fromIso, toIso),
  });
}

export function useDeadline(id: string) {
  const key = useDataKey();
  return useQuery({
    placeholderData: keepPreviousData,
    queryKey: [...key, 'deadline', id],
    queryFn: () => getDeadlineWithCourse(getDb(), id),
  });
}

export function useVisibleCourses() {
  const key = useDataKey();
  return useQuery({ queryKey: [...key, 'courses'], queryFn: () => listCourses(getDb()) });
}

/** Local writes (done flags, manual deadlines): refetch every SQLite-backed query afterwards. */
function useDbMutation<A, R>(fn: (args: A) => R) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: A) => fn(args),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['db'] }),
  });
}

export const useSetDone = () =>
  useDbMutation(({ id, done }: { id: string; done: boolean }) =>
    setDeadlineCompleted(getDb(), id, done),
  );

export const useAddManualDeadline = () =>
  useDbMutation((input: ManualDeadlineInput) => addManualDeadline(getDb(), input));

export const useDeleteManualDeadline = () =>
  useDbMutation((id: string) => deleteManualDeadline(getDb(), id));

export const useMarkAnnouncementRead = () =>
  useDbMutation((id: string) => markAnnouncementRead(getDb(), id));
