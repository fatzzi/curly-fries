/** @jest-environment node */
import { buildFixtures } from '../mock-sakai/fixtures';
import { toIso } from '@/lib/dates';
import { parseLoginForm } from '@/sakai/loginForm';
import { mapAssignments, mapCalendarEvents } from '@/sakai/mappers';
import { SakaiProvider } from '@/sakai/provider';
import { runProbe } from '@/sakai/probe';
import { BASE, makeClient, mockSakai, NOW } from '../test-utils/mockFetch';

// The login form served by https://lms.iba.edu.pk/portal/xlogin (captured Oct 2026, whitespace squeezed).
const IBA_LOGIN_PAGE = `<form id="Mrphs-xlogin" method="post" action="https://lms.iba.edu.pk/portal/relogin" > <h1>Login Required</h1> <aside class="logo"></aside> <fieldset> <label for="eid">user id</label> <input name="eid" id="eid" value="" type="text" autocomplete="username" size="15"/> <label for="pw">password</label> <input name="pw" id="pw" value="" type="password" autocomplete="current-password" onfocus="this.passwordfocus = true; " size="15"/> <p class="buttons"> <input name="submit" type="submit" id="submit" value="Log in"/> </p> </fieldset> </form>`;

describe('parseLoginForm', () => {
  it("understands IBA's real login page", () => {
    expect(parseLoginForm(IBA_LOGIN_PAGE, 'https://lms.iba.edu.pk/portal/xlogin')).toEqual({
      action: 'https://lms.iba.edu.pk/portal/relogin',
      fields: { submit: 'Log in' },
      userField: 'eid',
      passField: 'pw',
    });
  });

  it('resolves a relative action, keeps hidden fields, and decodes entities', () => {
    const html = `<form method='POST' action='/auth/login?x=1&amp;y=2'>
      <input type="hidden" name="_csrf" value="a&amp;b">
      <input type=email name=email><input type=password name=secret>
      <button>Go</button></form>`;
    expect(parseLoginForm(html, 'https://x.edu/portal/xlogin')).toEqual({
      action: 'https://x.edu/auth/login?x=1&y=2',
      fields: { _csrf: 'a&b' },
      userField: 'email',
      passField: 'secret',
    });
  });

  it('ignores GET forms, forms without a password field, and pages without forms', () => {
    expect(
      parseLoginForm(
        '<form method="get"><input name=a type=text><input name=b type=password></form>',
        'https://x.edu/',
      ),
    ).toBeNull();
    expect(
      parseLoginForm('<form method="post"><input name=q type=text></form>', 'https://x.edu/'),
    ).toBeNull();
    expect(parseLoginForm('<html>no forms</html>', 'https://x.edu/')).toBeNull();
    expect(parseLoginForm('', 'https://x.edu/')).toBeNull();
  });

  it('picks the login form when the page has several', () => {
    const html = `<form method="post" action="/search"><input name=q type=text></form>${IBA_LOGIN_PAGE}`;
    expect(parseLoginForm(html, 'https://lms.iba.edu.pk/portal/xlogin')?.action).toBe(
      'https://lms.iba.edu.pk/portal/relogin',
    );
  });
});

describe('toIso with newer Sakai date formats', () => {
  const iso = '2026-10-06T12:00:00.500Z';
  const ms = Date.parse(iso);

  it('reads java.time.Instant as { epochSecond, nano }', () => {
    expect(toIso({ epochSecond: Math.floor(ms / 1000), nano: 500_000_000 })).toBe(iso);
    expect(toIso({ epochSecond: 1_791_288_000 })).toBe('2026-10-06T12:00:00.000Z');
  });

  it('reads java.time.Instant as decimal epoch seconds (number or string)', () => {
    expect(toIso(ms / 1000)).toBe(iso);
    expect(toIso(String(ms / 1000))).toBe(iso);
  });
});

describe('assignments and calendar on a newer Sakai', () => {
  const fx = buildFixtures(NOW);
  const ctx = { baseUrl: fx.baseUrl };

  it('accepts an Instant-style due time and a submission recorded only in `submissions`', () => {
    const all = mapAssignments(fx.assignmentsMy, ctx);
    const ps4 = all.find((d) => d.id === 'assignment:a-acf-2');
    expect(ps4?.dueAt).toBe(
      new Date(Math.floor((NOW.getTime() + 4 * 86_400_000) / 1000) * 1000).toISOString(),
    );
    expect(all.find((d) => d.id === 'assignment:a-eco-1')?.status).toBe('submitted');
  });

  it('falls back to the *TimeString fields', () => {
    const raw = {
      assignment_collection: [
        { id: 'x', context: 's', title: 'T', dueTimeString: '2026-11-01T10:00:00Z' },
      ],
    };
    expect(mapAssignments(raw, ctx)[0]?.dueAt).toBe('2026-11-01T10:00:00.000Z');
  });

  it('drops calendar copies of assignment due dates only when asked', () => {
    const raw = fx.calendar['cs201-f26'];
    const titles = (skip: boolean) =>
      mapCalendarEvents(raw, 'cs201-f26', ctx, { skipAssignmentEvents: skip }).map((d) => d.title);
    expect(titles(false)).toContain('Assignment 2: Trees');
    expect(titles(true)).not.toContain('Assignment 2: Trees');
    expect(titles(true)).toEqual(['Quiz 2', 'Lecture']);
  });

  it('uses the event’s own site for calendar/my, whatever the fallback', () => {
    const events = mapCalendarEvents(fx.calendar['acf301-f26'], '', ctx);
    expect(events.map((d) => d.courseId)).toEqual(['acf301-f26']);
    expect(
      mapCalendarEvents(
        { calendar_collection: [{ eventId: 'e', title: 't', firstTime: 1 }] },
        '',
        ctx,
      ),
    ).toEqual([]);
  });
});

describe('provider: paging, de-duplication and IBA-style login', () => {
  async function loggedIn(fetchImpl: typeof fetch) {
    const { client } = makeClient(fetchImpl);
    await client.login('demo', 'demo');
    return client;
  }

  it('fetches every page of sites even when the server caps the page size', async () => {
    const m = mockSakai({ directLogin: false });
    const many = Array.from({ length: 120 }, (_, i) => ({
      id: `site-${i}`,
      title: `Course ${i}`,
      type: 'course',
      props: { term: 'Fall' },
    }));
    const requested: string[] = [];
    const paged = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname !== '/direct/site.json') return m.fetch(input, init);
      requested.push(url.search);
      const start = Number(url.searchParams.get('_start') ?? 1);
      const limit = Math.min(Number(url.searchParams.get('_limit') ?? 50), 50); // server cap
      return new Response(
        JSON.stringify({ site_collection: many.slice(start - 1, start - 1 + limit) }),
        {
          headers: { 'content-type': 'application/json' },
        },
      );
    }) as typeof fetch;

    const courses = await new SakaiProvider(await loggedIn(paged)).listCourses();
    expect(courses).toHaveLength(120);
    expect(new Set(courses.map((c) => c.id)).size).toBe(120);
    expect(requested).toEqual([
      '?_start=1&_limit=100',
      '?_start=51&_limit=100',
      '?_start=101&_limit=100',
      '?_start=121&_limit=100',
    ]);
  });

  it('stops if the server ignores paging and keeps returning the same page', async () => {
    const m = mockSakai({ directLogin: false });
    let calls = 0;
    const ignoring = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (new URL(String(input)).pathname !== '/direct/site.json') return m.fetch(input, init);
      calls++;
      return new Response(
        JSON.stringify({ site_collection: [{ id: 'a', type: 'course', title: 'A' }] }),
        {
          headers: { 'content-type': 'application/json' },
        },
      );
    }) as typeof fetch;
    const courses = await new SakaiProvider(await loggedIn(ignoring)).listCourses();
    expect(courses.map((c) => c.id)).toEqual(['a']);
    expect(calls).toBe(2);
  });

  it('lists a deadline once: the calendar copy of an assignment is dropped', async () => {
    const provider = new SakaiProvider(await loggedIn(mockSakai({ directLogin: false }).fetch));
    const { deadlines } = await provider.fetchCourseDeadlines('cs201-f26');
    expect(deadlines.filter((d) => d.title === 'Assignment 2: Trees')).toHaveLength(1);
    expect(deadlines.find((d) => d.title === 'Assignment 2: Trees')?.source).toBe('assignment');
  });

  it('keeps the calendar copy when assignments are unavailable', async () => {
    const m = mockSakai({ directLogin: false });
    const noAssignments = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('/assignment/')
        ? new Response('{}', { status: 404 })
        : m.fetch(input, init)) as typeof fetch;
    const provider = new SakaiProvider(await loggedIn(noAssignments));
    const { deadlines, sources } = await provider.fetchCourseDeadlines('cs201-f26');
    expect(sources).not.toContain('assignment');
    expect(deadlines.find((d) => d.title === 'Assignment 2: Trees')?.source).toBe('calendar');
  });

  it('the probe checks calendar/my as well', async () => {
    const report = await runProbe(await loggedIn(mockSakai({ directLogin: false }).fetch), NOW);
    const my = report.results.find((r) => r.id === 'calendarMy');
    expect(my).toMatchObject({ ok: true, path: '/direct/calendar/my.json' });
    expect(my?.itemCount).toBeGreaterThan(0);
    expect(BASE).toBe('http://localhost:8787');
  });
});
