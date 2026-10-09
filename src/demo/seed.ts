import { buildFixtures, type Fixtures } from '../../mock-sakai/fixtures';
import {
  finishSyncRun,
  flagFilesNewSince,
  markCourseSynced,
  schema,
  setSetting,
  startSyncRun,
  syncCourseDeadlines,
  syncCourseFiles,
  upsertAnnouncements,
  upsertCourses,
} from '@/db';
import type { Db } from '@/db/types';
import type { Announcement, CourseSnapshot, SakaiUser } from '@/domain';
import {
  mapAnnouncements,
  mapAssignments,
  mapCalendarEvents,
  mapContent,
  mapLessons,
  mapSites,
  mapUser,
  mergeFiles,
} from '@/sakai/mappers';

export interface FixtureData {
  user: SakaiUser | null;
  courses: CourseSnapshot[];
  announcements: Announcement[];
}

/** Runs the fixtures through the same schemas and mappers as real Sakai responses. */
export function mapFixtures(fx: Fixtures): FixtureData {
  const ctx = { baseUrl: fx.baseUrl };
  const courses = mapSites(fx.sites).map<CourseSnapshot>((course) => ({
    course,
    files: mergeFiles(
      mapContent(fx.content[course.id], course.id, ctx),
      mapLessons(fx.lessons[course.id], course.id, ctx),
    ),
    deadlines: [
      ...mapAssignments(fx.assignmentsBySite[course.id], ctx, course.id),
      ...mapCalendarEvents(fx.calendar[course.id], course.id, ctx, { skipAssignmentEvents: true }),
    ],
  }));
  return { user: mapUser(fx.user), courses, announcements: mapAnnouncements(fx.announcements) };
}

/**
 * Loads demo data (the same fixtures the mock server serves) into the database and turns on demo mode.
 * Safe to call repeatedly: it reconciles rather than duplicating.
 */
export function seedDemoData(db: Db, now: Date = new Date()) {
  const data = mapFixtures(buildFixtures(now));
  const startedAt = now.toISOString();
  const runId = startSyncRun(db, startedAt);

  upsertCourses(
    db,
    data.courses.map((c) => c.course),
    { removeMissing: true },
  );
  for (const { course, files, deadlines } of data.courses) {
    syncCourseFiles(db, course.id, files, { markNew: false });
    syncCourseDeadlines(db, course.id, deadlines, ['assignment', 'calendar', 'quiz']);
    markCourseSynced(db, course.id, startedAt);
  }
  upsertAnnouncements(db, data.announcements);
  // Let the Home "recently added" strip show something.
  flagFilesNewSince(db, new Date(now.getTime() - 5 * 24 * 3_600_000).toISOString());

  setSetting(db, 'demoMode', 'true');
  finishSyncRun(db, runId, new Date().toISOString(), 'success');
  return data;
}

/** Removes every synced/local record and leaves demo mode. */
export function clearAllData(db: Db) {
  db.transaction((tx) => {
    tx.delete(schema.announcements).run();
    tx.delete(schema.deadlines).run();
    tx.delete(schema.files).run();
    tx.delete(schema.courses).run();
    tx.delete(schema.syncRuns).run();
    tx.delete(schema.settings).run();
  });
}
