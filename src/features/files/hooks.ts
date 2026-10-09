import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  countNewFilesByCourse,
  countUpcomingByCourse,
  downloadStats,
  getCourse,
  getFile,
  listCourseAnnouncements,
  listCourseDeadlines,
  listCourseFiles,
  listCourses,
  markCourseFilesSeen,
  searchAnnouncements,
  searchDeadlines,
  searchFiles,
  setCourseColor,
  setCourseHidden,
} from '@/db';
import { getDb } from '@/db/client';
import { useSync } from '@/sync';

import { useDownloads } from './index';

/**
 * Re-run SQLite reads after a sync or a finished download. Reads keep showing the previous result while
 * the new one loads, so screens don't blank out (and lose scroll or folder position) on each change.
 */
const KEEP = { placeholderData: keepPreviousData } as const;
const useKey = () => ['db', useSync((s) => s.dataVersion), useDownloads((s) => s.version)] as const;

export function useCourseList() {
  const key = useKey();
  return useQuery({
    ...KEEP,
    queryKey: [...key, 'course-list'],
    queryFn: () => {
      const db = getDb();
      const newFiles = countNewFilesByCourse(db);
      const upcoming = countUpcomingByCourse(db, new Date());
      return listCourses(db, { includeHidden: true }).map((c) => ({
        ...c,
        newFiles: newFiles.get(c.id) ?? 0,
        upcoming: upcoming.get(c.id) ?? 0,
      }));
    },
  });
}

export function useCourse(id: string) {
  const key = useKey();
  return useQuery({
    ...KEEP,
    queryKey: [...key, 'course', id],
    queryFn: () => {
      const db = getDb();
      return {
        course: getCourse(db, id),
        files: listCourseFiles(db, id),
        deadlines: listCourseDeadlines(db, id),
        announcements: listCourseAnnouncements(db, id),
      };
    },
  });
}

export function useFile(id: string) {
  const key = useKey();
  return useQuery({ ...KEEP, queryKey: [...key, 'file', id], queryFn: () => getFile(getDb(), id) });
}

export function useSearch(query: string) {
  const key = useKey();
  const q = query.trim();
  return useQuery({
    ...KEEP,
    queryKey: [...key, 'search', q],
    enabled: q.length >= 2,
    queryFn: () => {
      const db = getDb();
      const courses = new Map(listCourses(db, { includeHidden: true }).map((c) => [c.id, c]));
      return {
        files: searchFiles(db, q, { limit: 30 }).filter((f) => f.kind !== 'folder'),
        deadlines: searchDeadlines(db, q, 20),
        announcements: searchAnnouncements(db, q, 20),
        courses,
      };
    },
  });
}

export function useDownloadStats() {
  const key = useKey();
  return useQuery({
    ...KEEP,
    queryKey: [...key, 'download-stats'],
    queryFn: () => downloadStats(getDb()),
  });
}

function useDbAction<A>(fn: (a: A) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: A) => fn(a),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['db'] }),
  });
}

export const useSetCourseHidden = () =>
  useDbAction(({ id, hidden }: { id: string; hidden: boolean }) =>
    setCourseHidden(getDb(), id, hidden),
  );

export const useSetCourseColor = () =>
  useDbAction(({ id, color }: { id: string; color: string }) => setCourseColor(getDb(), id, color));

export const useMarkCourseFilesSeen = () =>
  useDbAction((id: string) => markCourseFilesSeen(getDb(), id));
