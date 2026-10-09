/** @jest-environment node */
import {
  getCourse,
  lastSuccessfulSyncAt,
  lastSyncRun,
  listCourseFiles,
  listCourses,
  listLatestAnnouncements,
  listCourseDeadlines,
  setCourseHidden,
  type Db,
} from '@/db';
import { SakaiProvider } from '@/sakai/provider';
import { createSyncEngine, termRank, type SyncDeps } from '@/sync/engine';
import { createTestDb } from '../test-utils/testDb';
import { makeClient, mockSakai, NOW } from '../test-utils/mockFetch';

async function setup(
  opts: { fetchWrap?: (f: typeof fetch) => typeof fetch; deps?: Partial<SyncDeps> } = {},
) {
  const db = await createTestDb();
  const m = mockSakai({ directLogin: false });
  const fetchImpl = opts.fetchWrap ? opts.fetchWrap(m.fetch) : m.fetch;
  const { client } = makeClient(fetchImpl);
  await client.login('demo', 'demo');
  let clock = NOW;
  const engine = createSyncEngine({
    db,
    getProvider: () => new SakaiProvider(client),
    isDemo: () => false,
    reseedDemo: () => {},
    now: () => clock,
    ...opts.deps,
  });
  return {
    db,
    m,
    engine,
    client,
    advance: (ms: number) => (clock = new Date(clock.getTime() + ms)),
  };
}

const ids = (db: Db) => listCourses(db, { includeHidden: true }).map((c) => c.id);

describe('termRank', () => {
  it('orders terms chronologically', () => {
    expect(termRank('Fall 2026')! > termRank('Spring 2026')!).toBe(true);
    expect(termRank('Spring 2026')! > termRank('Fall 2025')!).toBe(true);
    expect(termRank('FALL 2025')).toBe(termRank('Fall 2025'));
    expect(termRank(null)).toBeNull();
    expect(termRank('2026')).toBeNull();
  });
});

describe('sync engine (against the mock Sakai server)', () => {
  it('full sync stores courses, deadlines, files and announcements', async () => {
    const { db, engine } = await setup();
    const outcome = await engine.run({ reason: 'signIn', full: true });

    expect(outcome.status).toBe('success');
    expect(ids(db).sort()).toEqual(['acf301-f26', 'cs201-f26', 'eco101-s26', 'mgt210-f26']);
    expect(outcome.counts.courses).toBe(4);
    expect(outcome.counts.files).toBeGreaterThan(0);
    expect(outcome.counts.announcements).toBeGreaterThan(0);

    // Bulk deadlines: assignment/my + calendar/my, assignment copies in the calendar dropped.
    const cs = listCourseDeadlines(db, 'cs201-f26').map((d) => d.title);
    expect(cs.filter((t) => t === 'Assignment 2: Trees')).toHaveLength(1);
    expect(cs).toContain('Quiz 2');
    // Drafts and assignments without a due date are not deadlines.
    const mgt = listCourseDeadlines(db, 'mgt210-f26').map((d) => d.title);
    expect(mgt).not.toContain('Draft assignment');
    expect(mgt).not.toContain('Ungraded participation');

    expect(listCourseFiles(db, 'cs201-f26').length).toBeGreaterThan(0);
    expect(getCourse(db, 'cs201-f26')?.lastSyncedAt).toBe(NOW.toISOString());
    expect(listLatestAnnouncements(db).length).toBe(outcome.counts.announcements);
    expect(lastSyncRun(db)?.status).toBe('success');
  });

  it('asks only current-term courses for assignments, plus one calendar request', async () => {
    const { engine, m } = await setup();
    await engine.run({ reason: 'manual', full: true });
    const paths = m.calls.map((u) => new URL(u).pathname);
    // eco101-s26 (Spring 2026) is hidden as a past term, so it is not asked.
    expect(paths.filter((p) => p.startsWith('/direct/assignment/')).sort()).toEqual([
      '/direct/assignment/site/acf301-f26.json',
      '/direct/assignment/site/cs201-f26.json',
      '/direct/assignment/site/mgt210-f26.json',
    ]);
    expect(paths.filter((p) => p.startsWith('/direct/calendar/'))).toEqual([
      '/direct/calendar/my.json',
    ]);
    const cal = m.calls.find((u) => u.includes('/calendar/my'))!;
    expect(new URL(cal).searchParams.get('firstDate')).toBe('2026-06-08');
    expect(new URL(cal).searchParams.get('lastDate')).toBe('2027-10-06');
    expect(m.calls.find((u) => u.includes('/announcement/user'))).toContain('n=50&d=60');
  });

  it('falls back to the user-wide assignments call if per-course calls fail everywhere', async () => {
    const { engine, m, db } = await setup({
      fetchWrap: (f) =>
        (async (input: RequestInfo | URL, init?: RequestInit) =>
          String(input).includes('/assignment/site/')
            ? new Response('{}', { status: 404 })
            : f(input, init)) as typeof fetch,
    });
    const outcome = await engine.run({ reason: 'manual', full: true });
    expect(outcome.status).toBe('success');
    expect(m.calls.some((u) => u.includes('/assignment/my.json'))).toBe(true);
    expect(listCourseDeadlines(db, 'cs201-f26').map((d) => d.title)).toContain(
      'Assignment 2: Trees',
    );
  });

  it('uses the user-wide call when the server lacks per-course assignments', async () => {
    const db = await createTestDb();
    const m = mockSakai({ directLogin: false });
    const { client } = makeClient(m.fetch);
    await client.login('demo', 'demo');
    const engine = createSyncEngine({
      db,
      getProvider: () => new SakaiProvider(client, { assignmentsSite: false }),
      isDemo: () => false,
      reseedDemo: () => {},
      now: () => NOW,
    });
    await engine.run({ reason: 'manual', full: true });
    const assignmentCalls = m.calls.filter((u) => u.includes('/direct/assignment/'));
    expect(assignmentCalls.map((u) => new URL(u).pathname)).toEqual(['/direct/assignment/my.json']);
  });

  it('incremental sync skips files of older-term courses that were synced before', async () => {
    const { engine, m } = await setup();
    await engine.run({ reason: 'signIn', full: true });
    m.calls.length = 0;
    await engine.run({ reason: 'foreground' });
    const contentCalls = m.calls.filter((u) => u.includes('/direct/content/site/'));
    expect(contentCalls.some((u) => u.includes('cs201-f26'))).toBe(true);
    expect(contentCalls.some((u) => u.includes('eco101-s26'))).toBe(false); // Spring 2026
  });

  it('marks files as new only after a course was synced once', async () => {
    const { db, engine } = await setup();
    await engine.run({ reason: 'signIn', full: true });
    expect(listCourseFiles(db, 'cs201-f26').some((f) => f.isNew)).toBe(false);
  });

  it('skips hidden courses when fetching files but keeps their deadlines current', async () => {
    const { db, engine, m } = await setup();
    await engine.run({ reason: 'signIn', full: true });
    setCourseHidden(db, 'acf301-f26', true);
    m.calls.length = 0;
    await engine.run({ reason: 'manual', full: true });
    expect(m.calls.some((u) => u.includes('/content/site/acf301-f26'))).toBe(false);
    expect(listCourseDeadlines(db, 'acf301-f26').length).toBeGreaterThan(0);
  });

  it('a course whose files fail makes the run partial; the others still sync', async () => {
    const { db, engine } = await setup({
      fetchWrap: (f) =>
        (async (input: RequestInfo | URL, init?: RequestInit) =>
          String(input).includes('/content/site/acf301-f26')
            ? new Response('{}', { status: 500 })
            : f(input, init)) as typeof fetch,
    });
    const outcome = await engine.run({ reason: 'manual', full: true });
    expect(outcome.status).toBe('partial');
    expect(outcome.failedCourses).toEqual(['ACF 301 Corporate Finance']);
    expect(outcome.error).toBe("Couldn't refresh files for 1 course.");
    expect(listCourseFiles(db, 'cs201-f26').length).toBeGreaterThan(0);
    expect(lastSyncRun(db)?.status).toBe('partial');
  });

  it('an expired session that cannot be renewed fails the run with an auth error', async () => {
    const { engine, m, db } = await setup();
    m.state.expired = true;
    const outcome = await engine.run({ reason: 'manual' });
    expect(outcome).toMatchObject({ status: 'failed', errorKind: 'auth' });
    expect(lastSyncRun(db)?.status).toBe('failed');
  });

  it('no network fails the run without touching stored data', async () => {
    let offline = false;
    const { engine, db } = await setup({
      fetchWrap: (f) =>
        (async (input: RequestInfo | URL, init?: RequestInit) => {
          if (offline) throw new TypeError('Network request failed');
          return f(input, init);
        }) as typeof fetch,
    });
    await engine.run({ reason: 'signIn', full: true });
    const before = ids(db);
    offline = true;
    const outcome = await engine.run({ reason: 'foreground' });
    expect(outcome).toMatchObject({ status: 'failed', errorKind: 'network' });
    expect(ids(db)).toEqual(before);
  });

  it('an empty course list never wipes existing courses', async () => {
    let empty = false;
    const { engine, db } = await setup({
      fetchWrap: (f) =>
        (async (input: RequestInfo | URL, init?: RequestInit) =>
          empty && String(input).includes('/direct/site.json')
            ? new Response(JSON.stringify({ site_collection: [] }), {
                headers: { 'content-type': 'application/json' },
              })
            : f(input, init)) as typeof fetch,
    });
    await engine.run({ reason: 'signIn', full: true });
    empty = true;
    await engine.run({ reason: 'manual' });
    expect(ids(db)).toHaveLength(4);
  });

  it('concurrent calls share one run, and progress is reported', async () => {
    const { engine } = await setup();
    const phases = new Set<string>();
    const unsub = engine.store.subscribe((s) => phases.add(s.phase));
    const [a, b] = [engine.run({ reason: 'manual' }), engine.run({ reason: 'foreground' })];
    expect(a).toBe(b);
    await a;
    unsub();
    expect([...phases]).toEqual(
      expect.arrayContaining(['courses', 'deadlines', 'files', 'announcements']),
    );
    expect(engine.getState().running).toBe(false);
    expect(engine.getState().dataVersion).toBeGreaterThan(0);
  });

  it('the last data-changed signal comes after the run is recorded', async () => {
    const { engine, db } = await setup();
    let seenAtLastBump: string | null = 'unset';
    const unsub = engine.store.subscribe((s, prev) => {
      if (s.dataVersion !== prev.dataVersion) seenAtLastBump = lastSuccessfulSyncAt(db);
    });
    await engine.run({ reason: 'signIn', full: true });
    unsub();
    expect(seenAtLastBump).toBe(NOW.toISOString());
  });

  it('staleness: never synced, fresh, then stale after 15 minutes', async () => {
    const { engine, advance } = await setup();
    expect(engine.neverSynced()).toBe(true);
    expect(engine.isStale(15 * 60_000)).toBe(true);
    await engine.run({ reason: 'signIn', full: true });
    expect(engine.neverSynced()).toBe(false);
    expect(engine.isStale(15 * 60_000)).toBe(false);
    advance(16 * 60_000);
    expect(engine.isStale(15 * 60_000)).toBe(true);
  });

  it('reports removed deadlines so reminders can be cancelled', async () => {
    let hideOne = false;
    const onChanges = jest.fn();
    const { engine } = await setup({
      deps: { onChanges },
      fetchWrap: (f) =>
        (async (input: RequestInfo | URL, init?: RequestInit) => {
          const res = await f(input, init);
          if (!hideOne || !String(input).includes('/direct/assignment/')) return res;
          const body = (await res.json()) as { assignment_collection: { id: string }[] };
          body.assignment_collection = body.assignment_collection.filter((a) => a.id !== 'a-cs-3');
          return new Response(JSON.stringify(body), {
            headers: { 'content-type': 'application/json' },
          });
        }) as typeof fetch,
    });
    await engine.run({ reason: 'signIn', full: true });
    hideOne = true;
    await engine.run({ reason: 'manual' });
    const last = onChanges.mock.calls.at(-1)![0];
    expect(last.removedDeadlines.map((d: { id: string }) => d.id)).toEqual(['assignment:a-cs-3']);
  });

  it('demo mode re-seeds instead of calling a server', async () => {
    const db = await createTestDb();
    const reseedDemo = jest.fn();
    const engine = createSyncEngine({
      db,
      getProvider: () => null,
      isDemo: () => true,
      reseedDemo,
    });
    expect((await engine.run({ reason: 'manual' })).status).toBe('success');
    expect(reseedDemo).toHaveBeenCalled();
  });

  it('signed out: fails without recording a run', async () => {
    const db = await createTestDb();
    const engine = createSyncEngine({
      db,
      getProvider: () => null,
      isDemo: () => false,
      reseedDemo: () => {},
    });
    expect(await engine.run({ reason: 'manual' })).toMatchObject({
      status: 'failed',
      errorKind: 'auth',
    });
    expect(lastSyncRun(db)).toBeNull();
  });
});
