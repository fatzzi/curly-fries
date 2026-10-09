import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import type { DeadlineSource, DeadlineStatus, FileKind, FileSource } from '@/domain';

/** All timestamps are UTC ISO-8601 strings. */

export const courses = sqliteTable('courses', {
  id: text('id').primaryKey(), // Sakai site id
  title: text('title').notNull(),
  code: text('code'),
  term: text('term'),
  color: text('color').notNull(),
  isHidden: integer('is_hidden', { mode: 'boolean' }).notNull().default(false),
  lastSyncedAt: text('last_synced_at'),
});

export const files = sqliteTable(
  'files',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    parentId: text('parent_id'),
    name: text('name').notNull(),
    kind: text('kind').$type<FileKind>().notNull(),
    mimeType: text('mime_type'),
    size: integer('size'),
    remoteUrl: text('remote_url'),
    modifiedAt: text('modified_at'),
    source: text('source').$type<FileSource>().notNull().default('resources'),
    localPath: text('local_path'),
    downloadedAt: text('downloaded_at'),
    /** Bytes stored on the device for this file (for Settings → Storage). */
    localSize: integer('local_size'),
    isNew: integer('is_new', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('files_course_idx').on(t.courseId), index('files_parent_idx').on(t.parentId)],
);

export const deadlines = sqliteTable(
  'deadlines',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id').references(() => courses.id, { onDelete: 'cascade' }),
    source: text('source').$type<DeadlineSource>().notNull(),
    title: text('title').notNull(),
    description: text('description'),
    dueAt: text('due_at').notNull(),
    openAt: text('open_at'),
    status: text('status').$type<DeadlineStatus>().notNull().default('unknown'),
    remoteUrl: text('remote_url'),
    isCompletedLocally: integer('is_completed_locally', { mode: 'boolean' })
      .notNull()
      .default(false),
    notificationIds: text('notification_ids', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default([]),
  },
  (t) => [index('deadlines_due_idx').on(t.dueAt), index('deadlines_course_idx').on(t.courseId)],
);

export const announcements = sqliteTable(
  'announcements',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id').references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    createdAt: text('created_at').notNull(),
    isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('announcements_created_idx').on(t.createdAt)],
);

export const syncRuns = sqliteTable('sync_runs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  startedAt: text('started_at').notNull(),
  finishedAt: text('finished_at'),
  status: text('status').$type<'running' | 'success' | 'partial' | 'failed'>().notNull(),
  error: text('error'),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export type CourseRow = typeof courses.$inferSelect;
export type FileRow = typeof files.$inferSelect;
export type DeadlineRow = typeof deadlines.$inferSelect;
export type AnnouncementRow = typeof announcements.$inferSelect;
export type SyncRunRow = typeof syncRuns.$inferSelect;
