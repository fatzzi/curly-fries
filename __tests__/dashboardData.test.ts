/** @jest-environment node */
import {
  addManualDeadline,
  countUnreadAnnouncements,
  getSetting,
  listCalendarDeadlines,
  listCourses,
  listDashboardDeadlines,
  setCourseHidden,
  setDeadlineCompleted,
  syncCourseDeadlines,
  upsertAnnouncements,
  upsertCourses,
  type Db,
} from '@/db';
import type { Deadline } from '@/domain';
import { SakaiProvider } from '@/sakai/provider';
import { createSyncEngine } from '@/sync/engine';
import { icsLink, toBase64Url } from '@/features/deadlines/icsLink';
import { buildIcs } from '@/lib/ics';
import { handleIcs } from '../proxy/ics';
import { makeClient, mockSakai, NOW } from '../test-utils/mockFetch';
import { createTestDb } from '../test-utils/testDb';

const H = 3_600_000;
const iso = (offsetH: number) => new Date(NOW.getTime() + offsetH * H).toISOString();

function dl(id: string, offsetH: number, extra: Partial<Deadline> = {}): Deadline {
  return {
    id,
    courseId: 'c1',
    source: 'assignment',
    title: id,
    description: null,
    dueAt: iso(offsetH),
    openAt: null,
    status: 'open',
    remoteUrl: null,
    ...extra,
  };
}

async function seeded(): Promise<Db> {
  const db = await createTestDb();
  upsertCourses(db, [
    { id: 'c1', title: 'Current', code: null, term: 'Fall 2026' },
    { id: 'old', title: 'Old', code: null, term: 'Spring 2026' },
  ]);
  syncCourseDeadlines(
    db,
    'c1',
    [
      dl('future', 5),
      dl('submitted', 6, { status: 'submitted' }),
      dl('overdue-open', -24),
      dl('overdue-closed', -24, { status: 'closed' }),
      dl('overdue-too-old', -24 * 20),
      dl('past-quiz', -2, { source: 'quiz', status: 'unknown' }),
      dl('future-quiz', 30, { source: 'quiz', status: 'unknown' }),
    ],
    ['assignment', 'quiz'],
  );
  syncCourseDeadlines(db, 'old', [dl('old-future', 10, { courseId: 'old' })], ['assignment']);
  return db;
}

describe('dashboard and calendar queries', () => {
  it('shows what still needs doing, in visible courses', async () => {
    const db = await seeded();
    addManualDeadline(db, { title: 'Mine', dueAt: iso(3) });
    setCourseHidden(db, 'old', true);
    const titles = listDashboardDeadlines(db, { now: NOW }).map((d) => d.title);
    expect(titles).toEqual(['overdue-open', 'Mine', 'future', 'future-quiz']);
  });

  it('drops items marked done locally', async () => {
    const db = await seeded();
    setDeadlineCompleted(db, 'future', true);
    expect(listDashboardDeadlines(db, { now: NOW }).map((d) => d.id)).not.toContain('future');
  });

  it('includes course title and colour', async () => {
    const db = await seeded();
    const row = listDashboardDeadlines(db, { now: NOW }).find((d) => d.id === 'future')!;
    expect(row.courseTitle).toBe('Current');
    expect(row.courseColor).toMatch(/^#/);
  });

  it('calendar shows done and submitted items too, but not hidden courses', async () => {
    const db = await seeded();
    setCourseHidden(db, 'old', true);
    setDeadlineCompleted(db, 'future', true);
    const ids = listCalendarDeadlines(db, iso(-48), iso(48)).map((d) => d.id);
    expect(ids).toEqual(
      expect.arrayContaining(['future', 'submitted', 'overdue-open', 'past-quiz', 'future-quiz']),
    );
    expect(ids).not.toContain('old-future');
  });
});

describe('sync: term housekeeping and announcement backlog', () => {
  async function engineFor(db: Db) {
    const m = mockSakai({ directLogin: false });
    const { client } = makeClient(m.fetch);
    await client.login('demo', 'demo');
    return createSyncEngine({
      db,
      getProvider: () => new SakaiProvider(client),
      isDemo: () => false,
      reseedDemo: () => {},
      now: () => NOW,
    });
  }

  it('hides earlier-term courses once, and respects a later unhide', async () => {
    const db = await createTestDb();
    const engine = await engineFor(db);
    await engine.run({ reason: 'signIn', full: true });
    const hidden = () =>
      listCourses(db, { includeHidden: true })
        .filter((c) => c.isHidden)
        .map((c) => c.id);
    expect(hidden()).toEqual(['eco101-s26']); // Spring 2026; the rest are Fall 2026
    expect(getSetting(db, 'currentTerm')).toBe('Fall 2026');

    setCourseHidden(db, 'eco101-s26', false); // the user wants it back
    await engine.run({ reason: 'manual' });
    expect(hidden()).toEqual([]);
  });

  it('marks the first sync’s announcements read, but not later ones', async () => {
    const db = await createTestDb();
    const engine = await engineFor(db);
    await engine.run({ reason: 'signIn', full: true });
    expect(countUnreadAnnouncements(db)).toBe(0);
    upsertAnnouncements(db, [
      { id: 'new-1', courseId: null, title: 'New', body: '', createdAt: NOW.toISOString() },
    ]);
    await engine.run({ reason: 'manual' });
    expect(countUnreadAnnouncements(db)).toBe(1);
  });
});

describe('Worker /ics link', () => {
  const ics = buildIcs(
    Array.from({ length: 30 }, (_, i) => ({
      uid: `assignment:${i}`,
      title: `Lab ${i}, Database Systems`,
      dueAt: iso(24 * i),
      alarmsMinutes: [1440, 120],
    })),
    NOW,
  );
  const get = (href: string, headers: Record<string, string> = {}) =>
    handleIcs(new Request(`https://app.example${href}`, { headers }));

  it('round-trips a compressed calendar through the link', async () => {
    const href = await icsLink(ics);
    expect(href.startsWith('/ics?d=')).toBe(true);
    expect(href.length).toBeLessThan(ics.length / 3); // 30 deadlines -> a short link
    const res = await get(href, { 'sec-fetch-site': 'same-origin' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.text()).toBe(ics);
  });

  it('accepts the uncompressed form too', async () => {
    const r = toBase64Url(new TextEncoder().encode(ics));
    expect(await (await get(`/ics?r=${r}`)).text()).toBe(ics);
  });

  it('refuses links from other sites, posts, garbage and non-calendar content', async () => {
    const href = await icsLink(ics);
    expect((await get(href, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect(
      (await handleIcs(new Request('https://app.example/ics', { method: 'POST' }))).status,
    ).toBe(405);
    expect((await get('/ics?d=!!!not-base64')).status).toBe(400);
    expect((await get(await icsLink('<html>hello</html>'))).status).toBe(400);
    expect((await get('/ics')).status).toBe(400);
  });
});
