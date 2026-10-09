import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import type { FileNode } from '@/domain';

import { files, type FileRow } from '../schema';
import { chunk, likePattern, type Db } from '../types';

export interface SyncFilesResult {
  added: string[];
  updated: string[];
  /** Rows deleted because they vanished from Sakai; the caller deletes any local downloads. */
  removed: FileRow[];
}

/**
 * Reconciles a course's files with a fresh listing: inserts new files, updates changed metadata, and
 * deletes files that disappeared. Local-only state (download path, isNew) is preserved on update.
 * `markNew` flags newly added or modified files as "new"; pass false on a course's first sync so
 * the whole library doesn't light up.
 */
export function syncCourseFiles(
  db: Db,
  courseId: string,
  incoming: FileNode[],
  opts: { markNew: boolean },
): SyncFilesResult {
  return db.transaction((tx) => {
    const existing = new Map(
      tx
        .select()
        .from(files)
        .where(eq(files.courseId, courseId))
        .all()
        .map((f) => [f.id, f]),
    );
    const result: SyncFilesResult = { added: [], updated: [], removed: [] };

    for (const f of incoming) {
      const prev = existing.get(f.id);
      const meta = {
        parentId: f.parentId,
        name: f.name,
        kind: f.kind,
        mimeType: f.mimeType,
        size: f.size,
        remoteUrl: f.remoteUrl,
        modifiedAt: f.modifiedAt,
        source: f.source,
      };
      if (!prev) {
        tx.insert(files)
          .values({ id: f.id, courseId, ...meta, isNew: opts.markNew && f.kind !== 'folder' })
          .run();
        result.added.push(f.id);
      } else {
        const modified =
          f.kind !== 'folder' && f.modifiedAt !== null && f.modifiedAt !== prev.modifiedAt;
        tx.update(files)
          .set({ ...meta, ...(modified && opts.markNew ? { isNew: true } : {}) })
          .where(eq(files.id, f.id))
          .run();
        result.updated.push(f.id);
      }
    }

    const keep = new Set(incoming.map((f) => f.id));
    result.removed = [...existing.values()].filter((f) => !keep.has(f.id));
    for (const rows of chunk(result.removed)) {
      tx.delete(files)
        .where(
          inArray(
            files.id,
            rows.map((r) => r.id),
          ),
        )
        .run();
    }
    return result;
  });
}

/** Children of a folder (`parentId` null = course root): folders first, then by name. */
export function listChildren(db: Db, courseId: string, parentId: string | null) {
  return db
    .select()
    .from(files)
    .where(
      and(
        eq(files.courseId, courseId),
        parentId === null ? isNull(files.parentId) : eq(files.parentId, parentId),
      ),
    )
    .orderBy(sql`${files.kind} = 'folder' DESC`, asc(files.name))
    .all();
}

export function listCourseFiles(db: Db, courseId: string) {
  return db.select().from(files).where(eq(files.courseId, courseId)).all();
}

export function getFile(db: Db, id: string) {
  return db.select().from(files).where(eq(files.id, id)).get() ?? null;
}

/** Newly added/modified files, newest first (Home "recently added" strip). */
export function listNewFiles(db: Db, limit = 20) {
  return db
    .select()
    .from(files)
    .where(and(eq(files.isNew, true), sql`${files.kind} != 'folder'`))
    .orderBy(desc(files.modifiedAt))
    .limit(limit)
    .all();
}

/** New-file counts per course (for the course list). */
export function countNewFilesByCourse(db: Db): Map<string, number> {
  const rows = db
    .select({ courseId: files.courseId, n: sql<number>`count(*)` })
    .from(files)
    .where(and(eq(files.isNew, true), sql`${files.kind} != 'folder'`))
    .groupBy(files.courseId)
    .all();
  return new Map(rows.map((r) => [r.courseId, Number(r.n)]));
}

export function countNewFiles(db: Db, courseId: string): number {
  return db
    .select({ id: files.id })
    .from(files)
    .where(and(eq(files.courseId, courseId), eq(files.isNew, true)))
    .all().length;
}

/** Flags non-folder files modified at or after `sinceIso` as new (used to seed demo data). */
export function flagFilesNewSince(db: Db, sinceIso: string) {
  db.update(files)
    .set({ isNew: true })
    .where(and(sql`${files.kind} != 'folder'`, sql`${files.modifiedAt} >= ${sinceIso}`))
    .run();
}

export function markCourseFilesSeen(db: Db, courseId: string) {
  db.update(files).set({ isNew: false }).where(eq(files.courseId, courseId)).run();
}

export function markFileSeen(db: Db, id: string) {
  db.update(files).set({ isNew: false }).where(eq(files.id, id)).run();
}

export function setFileDownloaded(
  db: Db,
  id: string,
  localPath: string,
  at: string,
  localSize: number | null = null,
) {
  db.update(files).set({ localPath, downloadedAt: at, localSize }).where(eq(files.id, id)).run();
}

export function clearFileDownload(db: Db, id: string) {
  db.update(files)
    .set({ localPath: null, downloadedAt: null, localSize: null })
    .where(eq(files.id, id))
    .run();
}

export function clearAllDownloads(db: Db) {
  db.update(files)
    .set({ localPath: null, downloadedAt: null, localSize: null })
    .where(sql`${files.localPath} IS NOT NULL`)
    .run();
}

/** How many files are stored on the device and how many bytes they take. */
export function downloadStats(db: Db): { count: number; bytes: number } {
  const row = db
    .select({
      count: sql<number>`count(*)`,
      bytes: sql<number>`coalesce(sum(coalesce(${files.localSize}, ${files.size}, 0)), 0)`,
    })
    .from(files)
    .where(sql`${files.localPath} IS NOT NULL`)
    .get();
  return { count: Number(row?.count ?? 0), bytes: Number(row?.bytes ?? 0) };
}

export function listDownloadedFiles(db: Db) {
  return db
    .select()
    .from(files)
    .where(sql`${files.localPath} IS NOT NULL`)
    .all();
}

/** Case-insensitive file name search, optionally within one course. */
export function searchFiles(
  db: Db,
  query: string,
  opts: { courseId?: string; limit?: number } = {},
) {
  const q = query.trim();
  if (!q) return [];
  const match = sql`${files.name} LIKE ${likePattern(q)} ESCAPE '\\'`;
  return db
    .select()
    .from(files)
    .where(opts.courseId ? and(match, eq(files.courseId, opts.courseId)) : match)
    .orderBy(asc(files.name))
    .limit(opts.limit ?? 50)
    .all();
}
