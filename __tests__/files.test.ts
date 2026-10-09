/** @jest-environment node */
import {
  downloadStats,
  getFile,
  listCourseFiles,
  syncCourseFiles,
  upsertCourses,
  type Db,
} from '@/db';
import { demoFile } from '@/demo/sampleFiles';
import {
  breadcrumbs,
  filesUnder,
  formatBytes,
  isSlides,
  sortFiles,
  type BrowsableFile,
} from '@/features/files/browse';
import { createDownloadManager, type FileStorage } from '@/features/files/downloadManager';
import { AuthExpiredError } from '@/sakai/errors';
import { mapContent } from '@/sakai/mappers';
import { SakaiProvider } from '@/sakai/provider';
import { html, makeClient, mockSakai } from '../test-utils/mockFetch';
import { createTestDb } from '../test-utils/testDb';

const f = (
  id: string,
  parentId: string | null,
  kind: BrowsableFile['kind'],
  modifiedAt: string | null = null,
): BrowsableFile => ({ id, parentId, name: id, kind, modifiedAt });

describe('file browsing helpers', () => {
  it('sorts folders first, names naturally, or newest first', () => {
    const items = [
      f('Week 10.pdf', null, 'pdf', '2026-10-01'),
      f('Week 2.pdf', null, 'pdf', '2026-09-01'),
      f('Labs', null, 'folder'),
      f('Archive', null, 'folder'),
    ];
    expect(sortFiles(items, 'name').map((x) => x.id)).toEqual([
      'Archive',
      'Labs',
      'Week 2.pdf',
      'Week 10.pdf',
    ]);
    expect(sortFiles(items, 'date').map((x) => x.id)).toEqual([
      'Archive',
      'Labs',
      'Week 10.pdf',
      'Week 2.pdf',
    ]);
  });

  it('builds breadcrumbs and collects files in subfolders', () => {
    const all = [
      f('A', null, 'folder'),
      f('B', 'A', 'folder'),
      f('x.pdf', 'B', 'pdf'),
      f('y.doc', 'A', 'doc'),
      f('z.pdf', null, 'pdf'),
    ];
    const byId = new Map(all.map((x) => [x.id, x]));
    expect(breadcrumbs('B', byId).map((x) => x.id)).toEqual(['A', 'B']);
    expect(breadcrumbs(null, byId)).toEqual([]);
    expect(
      filesUnder('A', all)
        .map((x) => x.id)
        .sort(),
    ).toEqual(['x.pdf', 'y.doc']);
    expect(filesUnder(null, all)).toHaveLength(3);
  });

  it('knows slides and formats sizes', () => {
    expect(isSlides({ kind: 'pdf' })).toBe(true);
    expect(isSlides({ kind: 'ppt' })).toBe(true);
    expect(isSlides({ kind: 'doc' })).toBe(false);
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1_245_000)).toBe('1.2 MB');
    expect(formatBytes(310_000)).toBe('303 KB');
    expect(formatBytes(null)).toBe('');
  });
});

describe('Resources mapping: nested resourceChildren', () => {
  it('flattens nested folders (newer Sakai) into the same tree as a flat listing', () => {
    const raw = {
      content_collection: [
        {
          resourceId: '/group/s/',
          type: 'org.sakaiproject.content.types.folder',
          name: 's',
          resourceChildren: [
            {
              resourceId: '/group/s/Week 1/',
              type: 'org.sakaiproject.content.types.folder',
              name: 'Week 1',
              resourceChildren: [
                {
                  resourceId: '/group/s/Week 1/slides.pdf',
                  type: 'org.sakaiproject.content.types.fileUpload',
                  name: 'slides.pdf',
                  url: 'https://lms.iba.edu.pk/access/content/group/s/Week%201/slides.pdf',
                  size: 1000,
                },
              ],
            },
          ],
        },
      ],
    };
    const nodes = mapContent(raw, 's', { baseUrl: 'https://lms.iba.edu.pk' });
    expect(nodes.map((n) => [n.id, n.kind, n.parentId])).toEqual([
      ['/group/s/Week 1/', 'folder', null],
      ['/group/s/Week 1/slides.pdf', 'pdf', '/group/s/Week 1/'],
    ]);
  });
});

function memoryStorage() {
  const files = new Map<string, ArrayBuffer>();
  const storage: FileStorage = {
    async saveDownload(id, _name, data) {
      files.set(id, data);
      return `mem:${id}`;
    },
    async removeDownload(p) {
      files.delete(p.slice(4));
    },
    async clearDownloads() {
      files.clear();
    },
  };
  return { files, storage };
}

async function withCourseFiles(): Promise<{ db: Db; ids: string[] }> {
  const db = await createTestDb();
  const m = mockSakai({ directLogin: false });
  const { client } = makeClient(m.fetch);
  await client.login('demo', 'demo');
  upsertCourses(db, [{ id: 'cs201-f26', title: 'CS 201', code: null, term: 'Fall 2026' }]);
  const list = await new SakaiProvider(client).listFiles('cs201-f26');
  syncCourseFiles(db, 'cs201-f26', list, { markNew: false });
  const ids = listCourseFiles(db, 'cs201-f26')
    .filter((x) => x.kind !== 'folder')
    .map((x) => x.id);
  return { db, ids };
}

const until = async (cond: () => boolean) => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
};

describe('download manager', () => {
  it('downloads with the session, stores the file and records it', async () => {
    const { db, ids } = await withCourseFiles();
    const m = mockSakai({ directLogin: false });
    const { client } = makeClient(m.fetch);
    await client.login('demo', 'demo');
    const { files, storage } = memoryStorage();
    const dm = createDownloadManager({ db, storage, getClient: () => client });

    const pdf = ids.find((i) => i.endsWith('Intro slides.pdf'))!;
    expect(await dm.ensure(pdf)).toBe(true);
    const row = getFile(db, pdf)!;
    expect(row.localPath).toBe(`mem:${pdf}`);
    expect(row.localSize).toBeGreaterThan(0);
    expect(new TextDecoder().decode(files.get(pdf)!).startsWith('%PDF')).toBe(true);
    expect(m.calls.some((u) => u.includes('/access/content/') && u.includes('Intro'))).toBe(true);
    expect(downloadStats(db).count).toBe(1);
    // A second ensure reuses the copy on the device.
    m.calls.length = 0;
    expect(await dm.ensure(pdf)).toBe(true);
    expect(m.calls).toHaveLength(0);
  });

  it('downloads a whole folder at most two at a time, and can remove everything', async () => {
    const { db, ids } = await withCourseFiles();
    let inFlight = 0;
    let peak = 0;
    const m = mockSakai({ directLogin: false });
    const slow = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes('/access/')) return m.fetch(input, init);
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 10));
      inFlight--;
      return m.fetch(input, init);
    }) as typeof fetch;
    const { client } = makeClient(slow, { maxConcurrent: 4 });
    await client.login('demo', 'demo');
    const { files, storage } = memoryStorage();
    const dm = createDownloadManager({ db, storage, getClient: () => client });

    dm.enqueue(ids);
    await until(() => dm.getState().jobs.every((j) => j.status === 'done'));
    expect(dm.getState().jobs.filter((j) => j.status === 'done')).toHaveLength(ids.length);
    expect(peak).toBeLessThanOrEqual(2);
    expect(files.size).toBe(ids.length);

    await dm.removeAll();
    expect(files.size).toBe(0);
    expect(downloadStats(db)).toEqual({ count: 0, bytes: 0 });
  });

  it('cancels queued and running downloads', async () => {
    const { db, ids } = await withCourseFiles();
    const m = mockSakai({ directLogin: false });
    const hanging = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes('/access/')) return m.fetch(input, init);
      return new Promise<Response>((_resolve, reject) => {
        if (init?.signal?.aborted) return reject(new Error('aborted'));
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }) as typeof fetch;
    const { client } = makeClient(hanging);
    await client.login('demo', 'demo');
    const dm = createDownloadManager({
      db,
      storage: memoryStorage().storage,
      getClient: () => client,
    });
    dm.enqueue(ids.slice(0, 3));
    await until(() => dm.getState().jobs.some((j) => j.status === 'downloading'));
    dm.cancelAll();
    await until(() => dm.getState().jobs.every((j) => j.status === 'cancelled'));
    expect(dm.getState().jobs.map((j) => j.status)).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
    ]);
    expect(getFile(db, ids[0]!)?.localPath).toBeNull();
  });

  it('a login page instead of the file means the session expired', async () => {
    const { db, ids } = await withCourseFiles();
    const m = mockSakai({ directLogin: false });
    const { client } = makeClient((async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('/access/') ? html() : m.fetch(input, init)) as typeof fetch);
    await expect(
      client.download(`http://localhost:8787/access/content/x.pdf`),
    ).rejects.toBeInstanceOf(AuthExpiredError);
    const dm = createDownloadManager({
      db,
      storage: memoryStorage().storage,
      getClient: () => client,
    });
    expect(await dm.ensure(ids[0]!)).toBe(false);
    expect(dm.getState().jobs[0]).toMatchObject({
      status: 'failed',
      error: 'Session expired. Sign in again.',
    });
  });

  it('demo mode makes a local stand-in instead of calling a server', async () => {
    const { db, ids } = await withCourseFiles();
    const { files, storage } = memoryStorage();
    const dm = createDownloadManager({
      db,
      storage,
      getClient: () => null,
      demoFile: (name, mime) => demoFile(name, mime),
    });
    const pdf = ids.find((i) => i.endsWith('.pdf'))!;
    expect(await dm.ensure(pdf)).toBe(true);
    const text = new TextDecoder().decode(files.get(pdf)!);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2');
  });
});
