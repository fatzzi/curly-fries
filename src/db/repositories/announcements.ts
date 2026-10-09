import { desc, eq, sql } from 'drizzle-orm';

import type { Announcement } from '@/domain';

import { announcements, courses } from '../schema';
import { likePattern, type Db } from '../types';

/**
 * Upserts announcements (the user-wide feed is a rolling window, so nothing is deleted). Read state is
 * preserved. Announcements for sites that aren't known courses are stored without a course.
 */
export function upsertAnnouncements(db: Db, incoming: Announcement[]) {
  db.transaction((tx) => {
    const courseIds = new Set(
      tx
        .select({ id: courses.id })
        .from(courses)
        .all()
        .map((c) => c.id),
    );
    for (const a of incoming) {
      const fields = {
        courseId: a.courseId && courseIds.has(a.courseId) ? a.courseId : null,
        title: a.title,
        body: a.body,
        createdAt: a.createdAt,
      };
      tx.insert(announcements)
        .values({ id: a.id, ...fields })
        .onConflictDoUpdate({ target: announcements.id, set: fields })
        .run();
    }
  });
}

export function listLatestAnnouncements(db: Db, limit = 10) {
  return db.select().from(announcements).orderBy(desc(announcements.createdAt)).limit(limit).all();
}

export function listCourseAnnouncements(db: Db, courseId: string) {
  return db
    .select()
    .from(announcements)
    .where(eq(announcements.courseId, courseId))
    .orderBy(desc(announcements.createdAt))
    .all();
}

export function markAnnouncementRead(db: Db, id: string, isRead = true) {
  db.update(announcements).set({ isRead }).where(eq(announcements.id, id)).run();
}

export function markAllAnnouncementsRead(db: Db) {
  db.update(announcements).set({ isRead: true }).run();
}

/** Latest announcements with their course (null course = site that isn't one of your courses). */
export function listLatestWithCourse(db: Db, limit = 10) {
  return db
    .select({
      id: announcements.id,
      title: announcements.title,
      body: announcements.body,
      createdAt: announcements.createdAt,
      isRead: announcements.isRead,
      courseId: announcements.courseId,
      courseTitle: courses.title,
      courseColor: courses.color,
    })
    .from(announcements)
    .leftJoin(courses, eq(announcements.courseId, courses.id))
    .orderBy(desc(announcements.createdAt))
    .limit(limit)
    .all();
}

export function countUnreadAnnouncements(db: Db): number {
  return db
    .select({ id: announcements.id })
    .from(announcements)
    .where(eq(announcements.isRead, false))
    .all().length;
}

export function searchAnnouncements(db: Db, query: string, limit = 50) {
  const q = query.trim();
  if (!q) return [];
  const pattern = likePattern(q);
  return db
    .select()
    .from(announcements)
    .where(
      sql`${announcements.title} LIKE ${pattern} ESCAPE '\\' OR ${announcements.body} LIKE ${pattern} ESCAPE '\\'`,
    )
    .orderBy(desc(announcements.createdAt))
    .limit(limit)
    .all();
}
