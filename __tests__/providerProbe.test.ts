/** @jest-environment node */
import { mapFixtures } from '@/demo/seed';
import { buildFixtures } from '../mock-sakai/fixtures';
import { testConnection } from '@/sakai/detect';
import { AuthExpiredError } from '@/sakai/errors';
import { capabilitiesFrom, runProbe } from '@/sakai/probe';
import { SakaiProvider } from '@/sakai/provider';
import { BASE, makeClient, mockSakai, NOW } from '../test-utils/mockFetch';

const expected = mapFixtures(buildFixtures(NOW));

async function loggedIn(fetchImpl = mockSakai().fetch) {
  const made = makeClient(fetchImpl);
  await made.client.login('demo', 'demo');
  return made.client;
}

/** Mock Sakai, except requests whose path matches `block` get a 404. */
function without(block: RegExp) {
  const m = mockSakai();
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) =>
    block.test(String(input))
      ? new Response('{}', { status: 404 })
      : m.fetch(input, init)) as typeof fetch;
  return { ...m, fetch: fetchImpl };
}

describe('SakaiProvider against the mock server', () => {
  it('returns the same data the demo fixtures map to', async () => {
    const provider = new SakaiProvider(await loggedIn());

    expect((await provider.getCurrentUser()).displayName).toBe('Demo Student');
    const courses = await provider.listCourses();
    expect(courses.map((c) => c.id)).toEqual(expected.courses.map((c) => c.course.id));

    for (const snap of expected.courses) {
      const files = await provider.listFiles(snap.course.id);
      expect(files.map((f) => f.id).sort()).toEqual(snap.files.map((f) => f.id).sort());
      const { deadlines, sources } = await provider.fetchCourseDeadlines(snap.course.id);
      expect(deadlines.map((d) => d.id).sort()).toEqual(snap.deadlines.map((d) => d.id).sort());
      expect(sources).toEqual(['assignment', 'calendar', 'quiz']);
    }
    expect(await provider.listAnnouncements()).toHaveLength(3);
  });

  it('merges Lessons files and marks duplicates as both', async () => {
    const files = await new SakaiProvider(await loggedIn()).listFiles('cs201-f26');
    expect(files.find((f) => f.name === 'Week 2 slides.pptx')?.source).toBe('both');
    expect(files.find((f) => f.name === 'Lab 1 handout')?.source).toBe('lessons');
  });

  it('degrades when optional endpoints are missing, and reports which sources answered', async () => {
    const provider = new SakaiProvider(await loggedIn(without(/lessons|calendar/).fetch));
    const files = await provider.listFiles('cs201-f26');
    expect(files.some((f) => f.source === 'lessons')).toBe(false);
    const { sources } = await provider.fetchCourseDeadlines('cs201-f26');
    expect(sources).toEqual(['assignment']);
  });

  it('skips endpoints the probe found missing without requesting them', async () => {
    const m = mockSakai();
    const provider = new SakaiProvider(await loggedIn(m.fetch), {
      lessons: false,
      announcements: false,
    });
    m.calls.length = 0;
    await provider.listFiles('cs201-f26');
    expect(await provider.listAnnouncements()).toEqual([]);
    expect(m.calls.some((u) => /lessons|announcement/.test(u))).toBe(false);
  });

  it('still surfaces an expired session from optional endpoints', async () => {
    const m = mockSakai();
    const client = await loggedIn(m.fetch);
    await m.app.request('/__mock/expire', { method: 'POST' });
    await expect(new SakaiProvider(client).listAnnouncements()).rejects.toBeInstanceOf(
      AuthExpiredError,
    );
  });
});

describe('capability probe', () => {
  it('finds every endpoint working on the mock', async () => {
    const report = await runProbe(await loggedIn(), NOW);
    expect(report.siteId).toBe('cs201-f26');
    expect(report.probedAt).toBe(NOW.toISOString());
    expect(report.results.every((r) => r.ok)).toBe(true);
    expect(report.results.find((r) => r.id === 'sites')?.itemCount).toBe(6);
    expect(Object.values(capabilitiesFrom(report)).every(Boolean)).toBe(true);
  });

  it('records missing endpoints as unsupported', async () => {
    const report = await runProbe(await loggedIn(without(/lessons|assignment\/my/).fetch), NOW);
    const caps = capabilitiesFrom(report);
    expect(caps.lessons).toBe(false);
    expect(caps.assignmentsMy).toBe(false);
    expect(caps.assignmentsSite).toBe(true);
    expect(report.results.find((r) => r.id === 'lessons')).toMatchObject({
      kind: 'http-error',
      status: 404,
    });
  });

  it('stops and marks the rest as skipped when logged out', async () => {
    const client = makeClient(mockSakai().fetch).client; // never logged in
    const report = await runProbe(client, NOW);
    expect(report.results.find((r) => r.id === 'user')).toMatchObject({ ok: false, kind: 'html' });
    expect(report.results.filter((r) => r.kind === 'skipped').length).toBeGreaterThan(5);
    expect(capabilitiesFrom(report).sites).toBeUndefined(); // unknown, not "unsupported"
  });

  it('records network failures per endpoint', async () => {
    const down = makeClient(
      (async () => {
        throw new TypeError('offline');
      }) as typeof fetch,
      { maxRetries: 0 },
    );
    const report = await runProbe(down.client, NOW);
    expect(report.results[0]).toMatchObject({ ok: false, kind: 'network' });
  });
});

describe('connection test', () => {
  it('detects the local login form on the mock', async () => {
    const { client } = makeClient(mockSakai().fetch);
    const result = await testConnection(client);
    expect(result).toMatchObject({
      reachable: true,
      looksLikeSakai: true,
      methods: { direct: true, browser: true },
      recommended: 'direct',
    });
    expect(client.baseUrl).toBe(BASE);
  });

  it('recommends browser login when the form lives on another host (SSO)', async () => {
    const m = mockSakai();
    const sso = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/portal/xlogin')) {
        const res = new Response('<form><input type="password"></form>', {
          headers: { 'content-type': 'text/html' },
        });
        Object.defineProperty(res, 'url', { value: 'https://sso.other.org/cas/login' });
        return res;
      }
      return m.fetch(input, init);
    }) as typeof fetch;
    const result = await testConnection(makeClient(sso).client);
    expect(result.methods.direct).toBe(false);
    expect(result.recommended).toBe('browser');
  });

  it('throws when the host is unreachable', async () => {
    const down = makeClient(
      (async () => {
        throw new TypeError('offline');
      }) as typeof fetch,
      { maxRetries: 0 },
    );
    await expect(testConnection(down.client)).rejects.toMatchObject({ code: 'network' });
  });
});
