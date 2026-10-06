/** @jest-environment node */
import {
  addManualDeadline,
  clearFileDownload,
  countNewFiles,
  deleteManualDeadline,
  finishSyncRun,
  getBooleanSetting,
  getDeadline,
  getFile,
  getSetting,
  lastSuccessfulSyncAt,
  listChildren,
  listCourses,
  listLatestAnnouncements,
  listNewFiles,
  listPending,
  markAnnouncementRead,
  searchFiles,
  setCourseColor,
  setCourseHidden,
  setDeadlineCompleted,
  setFileDownloaded,
  setNotificationIds,
  setSetting,
  startSyncRun,
  syncCourseDeadlines,
  syncCourseFiles,
  upsertAnnouncements,
  upsertCourses,
  listCourseFiles,
  countUnreadAnnouncements,
  listBetween,
} from '@/db';
import type { Db } from '@/db';
import type { Course, Deadline, FileNode } from '@/domain';
import { createTestDb } from '../test-utils/testDb';

const course = (id: string, title = id): Course => ({ id, title, code: null, term: null });

const file = (id: string, over: Partial<FileNode> = {}): FileNode => ({
  id,
  courseId: 'c1',
  parentId: null,
  name: id,
  kind: 'pdf',
  mimeType: 'application/pdf',
  size: 10,
  remoteUrl: `https://x/${id}`,
  modifiedAt: '2026-10-01T00:00:00.000Z',
  source: 'resources',
  ...over,
});

const deadline = (id: string, over: Partial<Deadline> = {}): Deadline => ({
  id,
  courseId: 'c1',
  source: 'assignment',
  title: id,
  description: null,
  dueAt: '2026-10-10T00:00:00.000Z',
  openAt: null,
  status: 'open',
  remoteUrl: null,
  ...over,
});

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
  upsertCourses(db, [course('c1'), course('c2')]);
});

describe('courses', () => {
  it('assigns distinct colors to new courses and keeps user changes on update', () => {
    const colors = listCourses(db).map((c) => c.color);
    expect(new Set(colors).size).toBe(2);

    setCourseColor(db, 'c1', '#123456');
    setCourseHidden(db, 'c2', true);
    const res = upsertCourses(db, [
      { ...course('c1'), title: 'Renamed' },
      course('c2'),
      course('c3'),
    ]);
    expect(res).toEqual({ added: ['c3'], updated: ['c1', 'c2'], removed: [] });

    const c1 = listCourses(db, { includeHidden: true }).find((c) => c.id === 'c1');
    expect(c1).toMatchObject({ title: 'Renamed', color: '#123456' });
    expect(listCourses(db).map((c) => c.id)).toEqual(['c1', 'c3']); // c2 hidden
    expect(listCourses(db, { includeHidden: true })).toHaveLength(3);
  });

  it('removes missing courses (cascading) only when asked', () => {
    syncCourseFiles(db, 'c2', [file('f', { courseId: 'c2' })], { markNew: false });
    upsertCourses(db, [course('c1')]);
    expect(listCourses(db, { includeHidden: true })).toHaveLength(2);

    const res = upsertCourses(db, [course('c1')], { removeMissing: true });
    expect(res.removed).toEqual(['c2']);
    expect(listCourseFiles(db, 'c2')).toEqual([]);
  });
});

describe('files', () => {
  it('does not flag files new on the first sync, but flags later additions and modifications', () => {
    const first = [file('a'), file('b'), file('dir', { kind: 'folder', mimeType: null })];
    expect(syncCourseFiles(db, 'c1', first, { markNew: false }).added).toHaveLength(3);
    expect(countNewFiles(db, 'c1')).toBe(0);

    const second = [
      file('a', { modifiedAt: '2026-10-05T00:00:00.000Z' }),
      file('b'),
      file('dir', { kind: 'folder', mimeType: null }),
      file('c'),
    ];
    const res = syncCourseFiles(db, 'c1', second, { markNew: true });
    expect(res).toMatchObject({ added: ['c'], updated: ['a', 'b', 'dir'], removed: [] });
    expect(
      listNewFiles(db)
        .map((f) => f.id)
        .sort(),
    ).toEqual(['a', 'c']);
    expect(getFile(db, 'dir')?.isNew).toBe(false);
  });

  it('deletes vanished files and returns them so local copies can be removed', () => {
    syncCourseFiles(db, 'c1', [file('a'), file('b')], { markNew: false });
    setFileDownloaded(db, 'b', 'file:///docs/b.pdf', '2026-10-02T00:00:00.000Z');

    const res = syncCourseFiles(db, 'c1', [file('a')], { markNew: true });
    expect(res.removed.map((f) => [f.id, f.localPath])).toEqual([['b', 'file:///docs/b.pdf']]);
    expect(getFile(db, 'b')).toBeNull();
  });

  it('preserves download state across syncs and can clear it', () => {
    syncCourseFiles(db, 'c1', [file('a')], { markNew: false });
    setFileDownloaded(db, 'a', 'file:///a.pdf', '2026-10-02T00:00:00.000Z');
    syncCourseFiles(db, 'c1', [file('a', { name: 'renamed.pdf' })], { markNew: true });
    expect(getFile(db, 'a')).toMatchObject({ name: 'renamed.pdf', localPath: 'file:///a.pdf' });
    clearFileDownload(db, 'a');
    expect(getFile(db, 'a')?.localPath).toBeNull();
  });

  it('lists folders first, then by name, per parent', () => {
    syncCourseFiles(
      db,
      'c1',
      [
        file('z.pdf', { name: 'z.pdf' }),
        file('a.pdf', { name: 'a.pdf' }),
        file('d/', { name: 'Docs', kind: 'folder', mimeType: null }),
        file('d/in.pdf', { name: 'in.pdf', parentId: 'd/' }),
      ],
      { markNew: false },
    );
    expect(listChildren(db, 'c1', null).map((f) => f.name)).toEqual(['Docs', 'a.pdf', 'z.pdf']);
    expect(listChildren(db, 'c1', 'd/').map((f) => f.name)).toEqual(['in.pdf']);
  });

  it('searches names case-insensitively and treats % and _ literally', () => {
    syncCourseFiles(
      db,
      'c1',
      [
        file('1', { name: 'Week 1 Slides.pdf' }),
        file('2', { name: '100%_done.pdf' }),
        file('3', { name: 'other.pdf' }),
      ],
      { markNew: false },
    );
    expect(searchFiles(db, 'slides').map((f) => f.id)).toEqual(['1']);
    expect(searchFiles(db, '%').map((f) => f.id)).toEqual(['2']);
    expect(searchFiles(db, '_').map((f) => f.id)).toEqual(['2']);
    expect(searchFiles(db, '   ')).toEqual([]);
    expect(searchFiles(db, 'slides', { courseId: 'c2' })).toEqual([]);
  });
});

describe('deadlines', () => {
  it('adds, updates and removes, touching only the given sources', () => {
    syncCourseDeadlines(
      db,
      'c1',
      [deadline('assignment:1'), deadline('calendar:1', { source: 'calendar' })],
      ['assignment', 'calendar', 'quiz'],
    );
    const manual = addManualDeadline(db, {
      title: 'Mine',
      dueAt: '2026-10-20T00:00:00.000Z',
      courseId: 'c1',
    });

    // Only assignments were fetched this time, and assignment:1 is gone.
    const res = syncCourseDeadlines(db, 'c1', [deadline('assignment:2')], ['assignment']);
    expect(res.added).toEqual(['assignment:2']);
    expect(res.removed.map((d) => d.id)).toEqual(['assignment:1']);
    expect(getDeadline(db, 'calendar:1')).not.toBeNull(); // calendar untouched
    expect(getDeadline(db, manual)).not.toBeNull(); // manual untouched
  });

  it('keeps local completion and notification ids when Sakai data updates', () => {
    syncCourseDeadlines(db, 'c1', [deadline('assignment:1')], ['assignment']);
    setDeadlineCompleted(db, 'assignment:1', true);
    setNotificationIds(db, 'assignment:1', ['n1', 'n2']);

    const res = syncCourseDeadlines(
      db,
      'c1',
      [deadline('assignment:1', { title: 'New title' })],
      ['assignment'],
    );
    expect(res.updated).toEqual(['assignment:1']);
    expect(getDeadline(db, 'assignment:1')).toMatchObject({
      title: 'New title',
      isCompletedLocally: true,
      notificationIds: ['n1', 'n2'],
    });
  });

  it('returns removed rows with their notification ids', () => {
    syncCourseDeadlines(db, 'c1', [deadline('assignment:1')], ['assignment']);
    setNotificationIds(db, 'assignment:1', ['n1']);
    const res = syncCourseDeadlines(db, 'c1', [], ['assignment']);
    expect(res.removed[0]?.notificationIds).toEqual(['n1']);
  });

  it('lists pending deadlines in due order, hiding completed and submitted ones', () => {
    syncCourseDeadlines(
      db,
      'c1',
      [
        deadline('assignment:late', { dueAt: '2026-10-01T00:00:00.000Z' }),
        deadline('assignment:soon', { dueAt: '2026-10-07T00:00:00.000Z' }),
        deadline('assignment:done', { dueAt: '2026-10-08T00:00:00.000Z' }),
        deadline('assignment:sent', { dueAt: '2026-10-09T00:00:00.000Z', status: 'submitted' }),
      ],
      ['assignment'],
    );
    setDeadlineCompleted(db, 'assignment:done', true);

    expect(listPending(db).map((d) => d.id)).toEqual(['assignment:late', 'assignment:soon']);
    expect(listPending(db, { from: '2026-10-05T00:00:00.000Z' }).map((d) => d.id)).toEqual([
      'assignment:soon',
    ]);
    expect(listPending(db, { limit: 1 })).toHaveLength(1);
    expect(
      listBetween(db, '2026-10-07T00:00:00.000Z', '2026-10-09T00:00:00.000Z').map((d) => d.id),
    ).toEqual(['assignment:soon', 'assignment:done']);
  });

  it('manual deadlines can be deleted; Sakai-sourced ones are refused', () => {
    const id = addManualDeadline(db, { title: 'Lab report', dueAt: '2026-10-20T00:00:00.000Z' });
    expect(getDeadline(db, id)).toMatchObject({ source: 'manual', courseId: null, status: 'open' });

    syncCourseDeadlines(db, 'c1', [deadline('assignment:1')], ['assignment']);
    expect(deleteManualDeadline(db, 'assignment:1')).toBeNull();
    expect(getDeadline(db, 'assignment:1')).not.toBeNull();

    expect(deleteManualDeadline(db, id)?.id).toBe(id);
    expect(getDeadline(db, id)).toBeNull();
  });
});

describe('announcements', () => {
  const ann = (id: string, courseId: string | null, createdAt: string) => ({
    id,
    courseId,
    title: `t-${id}`,
    body: '<p>b</p>',
    createdAt,
  });

  it('upserts, keeps read state, orders newest first, nulls unknown courses', () => {
    upsertAnnouncements(db, [
      ann('1', 'c1', '2026-10-01T00:00:00.000Z'),
      ann('2', 'unknown-site', '2026-10-03T00:00:00.000Z'),
    ]);
    markAnnouncementRead(db, '1');
    upsertAnnouncements(db, [{ ...ann('1', 'c1', '2026-10-01T00:00:00.000Z'), title: 'edited' }]);

    const list = listLatestAnnouncements(db);
    expect(list.map((a) => a.id)).toEqual(['2', '1']);
    expect(list[0]?.courseId).toBeNull();
    expect(list[1]).toMatchObject({ title: 'edited', isRead: true });
    expect(countUnreadAnnouncements(db)).toBe(1);
  });
});

describe('sync runs and settings', () => {
  it('records sync runs and reports the last successful one', () => {
    const a = startSyncRun(db, '2026-10-06T10:00:00.000Z');
    finishSyncRun(db, a, '2026-10-06T10:01:00.000Z', 'success');
    const b = startSyncRun(db, '2026-10-06T11:00:00.000Z');
    finishSyncRun(db, b, '2026-10-06T11:00:05.000Z', 'failed', 'network');
    expect(lastSuccessfulSyncAt(db)).toBe('2026-10-06T10:01:00.000Z');
  });

  it('stores settings', () => {
    expect(getSetting(db, 'baseUrl')).toBeNull();
    setSetting(db, 'baseUrl', 'https://lms.iba.edu.pk');
    setSetting(db, 'baseUrl', 'https://other.edu');
    expect(getSetting(db, 'baseUrl')).toBe('https://other.edu');
    expect(getBooleanSetting(db, 'demoMode')).toBe(false);
    setSetting(db, 'demoMode', 'true');
    expect(getBooleanSetting(db, 'demoMode')).toBe(true);
  });
});
