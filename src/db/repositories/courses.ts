import { asc, count, eq, inArray } from 'drizzle-orm';

import type { Course } from '@/domain';
import { tokens } from '@/theme/colors';

import { courses } from '../schema';
import { chunk, type Db } from '../types';

export interface UpsertCoursesResult {
  added: string[];
  updated: string[];
  removed: string[];
}

/**
 * Upserts courses from a sync. New courses get the next palette color; existing courses keep their
 * color, hidden flag and sync time. With `removeMissing`, courses no longer returned are deleted
 * (cascading to their files, deadlines and announcements).
 */
export function upsertCourses(
  db: Db,
  incoming: Course[],
  opts: { removeMissing?: boolean } = {},
): UpsertCoursesResult {
  return db.transaction((tx) => {
    const existing = new Map(
      tx
        .select()
        .from(courses)
        .all()
        .map((c) => [c.id, c]),
    );
    const result: UpsertCoursesResult = { added: [], updated: [], removed: [] };
    let nextColor = existing.size;

    for (const c of incoming) {
      if (existing.has(c.id)) {
        tx.update(courses)
          .set({ title: c.title, code: c.code, term: c.term })
          .where(eq(courses.id, c.id))
          .run();
        result.updated.push(c.id);
      } else {
        const color = tokens.course[nextColor++ % tokens.course.length] ?? tokens.fry[500];
        tx.insert(courses)
          .values({ ...c, color })
          .run();
        result.added.push(c.id);
      }
    }

    if (opts.removeMissing) {
      const keep = new Set(incoming.map((c) => c.id));
      result.removed = [...existing.keys()].filter((id) => !keep.has(id));
      for (const ids of chunk(result.removed))
        tx.delete(courses).where(inArray(courses.id, ids)).run();
    }
    return result;
  });
}

export function listCourses(db: Db, opts: { includeHidden?: boolean } = {}) {
  const rows = db.select().from(courses).orderBy(asc(courses.title)).all();
  return opts.includeHidden ? rows : rows.filter((c) => !c.isHidden);
}

export function getCourse(db: Db, id: string) {
  return db.select().from(courses).where(eq(courses.id, id)).get() ?? null;
}

export function countCourses(db: Db): number {
  return db.select({ n: count() }).from(courses).get()?.n ?? 0;
}

export function setCourseColor(db: Db, id: string, color: string) {
  db.update(courses).set({ color }).where(eq(courses.id, id)).run();
}

export function setCourseHidden(db: Db, id: string, isHidden: boolean) {
  db.update(courses).set({ isHidden }).where(eq(courses.id, id)).run();
}

export function markCourseSynced(db: Db, id: string, at: string) {
  db.update(courses).set({ lastSyncedAt: at }).where(eq(courses.id, id)).run();
}
