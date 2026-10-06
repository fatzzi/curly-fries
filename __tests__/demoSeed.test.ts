/** @jest-environment node */
import {
  countCourses,
  getBooleanSetting,
  lastSuccessfulSyncAt,
  listCourseFiles,
  listCourses,
  listLatestAnnouncements,
  listNewFiles,
  listPending,
} from '@/db';
import type { Db } from '@/db';
import { clearAllData, seedDemoData } from '@/demo/seed';
import { createTestDb } from '../test-utils/testDb';

const NOW = new Date('2026-10-06T12:00:00Z');
let db: Db;

beforeEach(async () => {
  db = await createTestDb();
});

describe('demo mode', () => {
  it('seeds courses, files, deadlines and announcements and turns on demo mode', () => {
    seedDemoData(db, NOW);
    expect(countCourses(db)).toBe(4);
    expect(getBooleanSetting(db, 'demoMode')).toBe(true);
    expect(lastSuccessfulSyncAt(db)).not.toBeNull();
    expect(listCourseFiles(db, 'cs201-f26').length).toBeGreaterThan(10);
    expect(listLatestAnnouncements(db)).toHaveLength(3);
  });

  it('gives the dashboard something interesting: overdue, soon and later items, plus new files', () => {
    seedDemoData(db, NOW);
    const pending = listPending(db);
    const due = pending.map((d) => d.dueAt);
    expect(due.some((d) => d < NOW.toISOString())).toBe(true); // overdue
    expect(due.some((d) => d > NOW.toISOString())).toBe(true);
    expect(pending.map((d) => d.status)).not.toContain('submitted');
    expect(listNewFiles(db).map((f) => f.name)).toContain('Week 3 slides.pdf');
  });

  it('is idempotent and keeps local state', () => {
    seedDemoData(db, NOW);
    const first = listCourseFiles(db, 'cs201-f26').length;
    const colors = listCourses(db).map((c) => c.color);
    seedDemoData(db, NOW);
    expect(listCourseFiles(db, 'cs201-f26')).toHaveLength(first);
    expect(listCourses(db).map((c) => c.color)).toEqual(colors);
    expect(countCourses(db)).toBe(4);
  });

  it('clears everything', () => {
    seedDemoData(db, NOW);
    clearAllData(db);
    expect(countCourses(db)).toBe(0);
    expect(listPending(db)).toEqual([]);
    expect(getBooleanSetting(db, 'demoMode')).toBe(false);
  });
});
