import { and, asc, eq, gte, inArray, lt, sql } from 'drizzle-orm';

import type { Deadline, DeadlineSource } from '@/domain';
import { newId } from '@/lib/ids';

import { deadlines, type DeadlineRow } from '../schema';
import { chunk, likePattern, type Db } from '../types';

export interface SyncDeadlinesResult {
  added: string[];
  updated: string[];
  /** Deleted rows; the caller cancels their scheduled notifications (`notificationIds`). */
  removed: DeadlineRow[];
}

/**
 * Reconciles one course's Sakai-sourced deadlines. Only the given `sources` are touched, so a failed
 * calendar fetch can't delete assignments (and vice versa). Manual deadlines are never removed.
 * Local state (completed flag, notification ids) survives updates.
 */
export function syncCourseDeadlines(
  db: Db,
  courseId: string,
  incoming: Deadline[],
  sources: Exclude<DeadlineSource, 'manual'>[],
): SyncDeadlinesResult {
  return db.transaction((tx) => {
    const existing = new Map(
      tx
        .select()
        .from(deadlines)
        .where(and(eq(deadlines.courseId, courseId), inArray(deadlines.source, sources)))
        .all()
        .map((d) => [d.id, d]),
    );
    const result: SyncDeadlinesResult = { added: [], updated: [], removed: [] };

    for (const d of incoming) {
      const fields = {
        courseId,
        source: d.source,
        title: d.title,
        description: d.description,
        dueAt: d.dueAt,
        openAt: d.openAt,
        status: d.status,
        remoteUrl: d.remoteUrl,
      };
      const prev = tx
        .select({ id: deadlines.id })
        .from(deadlines)
        .where(eq(deadlines.id, d.id))
        .get();
      if (prev) {
        tx.update(deadlines).set(fields).where(eq(deadlines.id, d.id)).run();
        result.updated.push(d.id);
      } else {
        tx.insert(deadlines)
          .values({ id: d.id, ...fields })
          .run();
        result.added.push(d.id);
      }
    }

    const keep = new Set(incoming.map((d) => d.id));
    result.removed = [...existing.values()].filter((d) => !keep.has(d.id));
    for (const rows of chunk(result.removed)) {
      tx.delete(deadlines)
        .where(
          inArray(
            deadlines.id,
            rows.map((r) => r.id),
          ),
        )
        .run();
    }
    return result;
  });
}

export interface ManualDeadlineInput {
  title: string;
  dueAt: string;
  description?: string | null;
  courseId?: string | null;
}

export function addManualDeadline(db: Db, input: ManualDeadlineInput): string {
  const id = newId('manual');
  db.insert(deadlines)
    .values({
      id,
      courseId: input.courseId ?? null,
      source: 'manual',
      title: input.title,
      description: input.description ?? null,
      dueAt: input.dueAt,
      status: 'open',
    })
    .run();
  return id;
}

/** Deletes a manual deadline and returns it (so its notifications can be cancelled). Sakai-sourced rows are refused. */
export function deleteManualDeadline(db: Db, id: string): DeadlineRow | null {
  const row = getDeadline(db, id);
  if (!row || row.source !== 'manual') return null;
  db.delete(deadlines).where(eq(deadlines.id, id)).run();
  return row;
}

export function getDeadline(db: Db, id: string) {
  return db.select().from(deadlines).where(eq(deadlines.id, id)).get() ?? null;
}

export function setDeadlineCompleted(db: Db, id: string, isCompletedLocally: boolean) {
  db.update(deadlines).set({ isCompletedLocally }).where(eq(deadlines.id, id)).run();
}

export function setNotificationIds(db: Db, id: string, notificationIds: string[]) {
  db.update(deadlines).set({ notificationIds }).where(eq(deadlines.id, id)).run();
}

/**
 * Deadlines that still need attention: not completed locally, not submitted, ordered by due date.
 * `from` null includes overdue items (the dashboard's "Overdue" group).
 */
export function listPending(db: Db, opts: { from?: string | null; limit?: number } = {}) {
  const conditions = [
    eq(deadlines.isCompletedLocally, false),
    sql`${deadlines.status} != 'submitted'`,
  ];
  if (opts.from) conditions.push(gte(deadlines.dueAt, opts.from));
  const q = db
    .select()
    .from(deadlines)
    .where(and(...conditions))
    .orderBy(asc(deadlines.dueAt));
  return opts.limit ? q.limit(opts.limit).all() : q.all();
}

export function listCourseDeadlines(db: Db, courseId: string) {
  return db
    .select()
    .from(deadlines)
    .where(eq(deadlines.courseId, courseId))
    .orderBy(asc(deadlines.dueAt))
    .all();
}

/** Deadlines due in [from, to), for the calendar. */
export function listBetween(db: Db, from: string, to: string) {
  return db
    .select()
    .from(deadlines)
    .where(and(gte(deadlines.dueAt, from), lt(deadlines.dueAt, to)))
    .orderBy(asc(deadlines.dueAt))
    .all();
}

export function searchDeadlines(db: Db, query: string, limit = 50) {
  const q = query.trim();
  if (!q) return [];
  return db
    .select()
    .from(deadlines)
    .where(sql`${deadlines.title} LIKE ${likePattern(q)} ESCAPE '\\'`)
    .orderBy(asc(deadlines.dueAt))
    .limit(limit)
    .all();
}
