/** @jest-environment node */
import { buildFixtures } from '../mock-sakai/fixtures';
import { toIso } from '@/lib/dates';
import { parseLoginForm } from '@/sakai/loginForm';
import { mapAnnouncements, mapAssignments, mapCalendarEvents, mapSites } from '@/sakai/mappers';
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

/** Shapes copied from real IBA responses (Oct 2026), with ids and names replaced. */
describe('real IBA response shapes', () => {
  const ctx = { baseUrl: 'https://lms.iba.edu.pk' };

  it('treats "project" sites with a term in the title as courses', () => {
    const raw = {
      entityPrefix: 'site',
      site_collection: [
        {
          id: 's1',
          title: 'Computer Security (Class No 101765) - Fall 2026',
          type: 'project',
          props: { 'contact-name': 'X' },
        },
        {
          id: 's2',
          title: 'CALCULUS - I [000391] [MTS 101] (Class: 96802 ) - Fall 2024',
          type: 'project',
          props: {},
        },
        { id: 's3', title: 'DATA STRUCTURES (Class No.: 99495) - FALL 2025', type: 'project' },
        { id: '~me', title: 'My Workspace', type: null },
        { id: 'club', title: 'Robotics Club', type: 'project' },
      ],
    };
    expect(mapSites(raw)).toEqual([
      {
        id: 's1',
        title: 'Computer Security (Class No 101765) - Fall 2026',
        code: null,
        term: 'Fall 2026',
      },
      {
        id: 's2',
        title: 'CALCULUS - I [000391] [MTS 101] (Class: 96802 ) - Fall 2024',
        code: 'MTS 101',
        term: 'Fall 2024',
      },
      {
        id: 's3',
        title: 'DATA STRUCTURES (Class No.: 99495) - FALL 2025',
        code: null,
        term: 'Fall 2025',
      },
    ]);
  });

  it('falls back to every non-personal site when none looks like a course', () => {
    const raw = {
      site_collection: [
        { id: '~me', title: 'Home' },
        { id: 'p', title: 'Project' },
      ],
    };
    expect(mapSites(raw).map((c) => c.id)).toEqual(['p']);
  });

  const submission = (o: Record<string, unknown>) => ({
    submitted: true,
    userSubmission: false,
    draft: false,
    dateSubmitted: '',
    dateSubmittedEpochSeconds: 0,
    ...o,
  });
  const assignment = (id: string, status: string, submissions: unknown) => ({
    id,
    context: 'site-1',
    title: id,
    status,
    draft: false,
    dueTime: { epochSecond: 1791824700, nano: 0 },
    dueTimeString: '2026-10-12T17:05:00Z',
    openTime: { epochSecond: 1791219900, nano: 0 },
    submissions,
  });

  it('reads submission state the way IBA reports it', () => {
    const raw = {
      assignment_collection: [
        assignment('not-started', 'OPEN', [submission({ status: 'Not Started' })]),
        assignment('submitted', 'OPEN', [
          submission({
            userSubmission: true,
            status: 'Submitted Oct 3, 2026, 12:15 PM',
            dateSubmitted: 'Oct 3, 2026, 12:15 PM',
            dateSubmittedEpochSeconds: 1791011744,
          }),
        ]),
        assignment('draft', 'CLOSED', [
          submission({
            submitted: false,
            userSubmission: true,
            draft: true,
            status: 'In progress',
            dateSubmitted: null,
            dateSubmittedEpochSeconds: null,
          }),
        ]),
        assignment('graded-without-submission', 'CLOSED', [
          submission({ status: 'Returned', graded: true, grade: '3.00', returned: true }),
        ]),
        assignment('honor-pledge', 'CLOSED', [submission({ status: 'Honor Pledge Accepted' })]),
        assignment('no-submissions', 'CLOSED', null),
      ],
    };
    const byId = Object.fromEntries(
      mapAssignments(raw, ctx).map((d) => [d.id.replace('assignment:', ''), d]),
    );
    expect(byId['not-started']?.status).toBe('open');
    expect(byId.submitted?.status).toBe('submitted');
    expect(byId.draft?.status).toBe('closed');
    expect(byId['graded-without-submission']?.status).toBe('closed');
    expect(byId['honor-pledge']?.status).toBe('closed');
    expect(byId['no-submissions']?.status).toBe('closed');
    expect(byId.submitted?.dueAt).toBe('2026-10-12T17:05:00.000Z');
    expect(byId.submitted?.openAt).toBe('2026-10-05T17:05:00.000Z');
  });

  it('keeps Tests & Quizzes events (empty assignmentId) and drops assignment mirrors', () => {
    const raw = {
      calendar_collection: [
        {
          assignmentId: 'a1',
          eventId: 'e1',
          firstTime: { display: 'Oct 12, 2026, 10:05 pm', time: 1791824700000 },
          siteId: 'site-1',
          title: 'Due Bad News Presentation',
          type: 'Deadline',
          duration: 0,
        },
        {
          assignmentId: '',
          eventId: 'e2',
          firstTime: { display: 'Oct 8, 2026, 2:15 pm', time: 1791450900000 },
          siteId: 'site-2',
          title: 'Due: Quiz #3',
          type: 'Deadline',
          description: '<b>Quiz #3</b> is available…',
        },
      ],
    };
    const events = mapCalendarEvents(raw, '', ctx, { skipAssignmentEvents: true });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      courseId: 'site-2',
      source: 'quiz',
      dueAt: '2026-10-08T09:15:00.000Z',
    });
  });

  it('reads announcements (createdOn in ms, siteTitle is just "Home")', () => {
    const raw = {
      announcement_collection: [
        {
          announcementId: 'n1',
          body: '<p>Quiz #3 will be on Thursday.</p>',
          createdOn: 1791012532439,
          id: 'site-1:main:n1',
          siteId: 'site-1',
          siteTitle: 'Home',
          title: 'Quiz #3 on Thursday',
        },
      ],
    };
    expect(mapAnnouncements(raw)).toEqual([
      {
        id: 'n1',
        courseId: 'site-1',
        title: 'Quiz #3 on Thursday',
        body: '<p>Quiz #3 will be on Thursday.</p>',
        createdAt: '2026-10-03T07:28:52.439Z',
      },
    ]);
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
      const start = Number(url.searchParams.get('_start') ?? 0); // 0-based, as on IBA
      const limit = Math.min(Number(url.searchParams.get('_limit') ?? 50), 50); // server cap
      return new Response(JSON.stringify({ site_collection: many.slice(start, start + limit) }), {
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    const courses = await new SakaiProvider(await loggedIn(paged)).listCourses();
    expect(courses).toHaveLength(120);
    expect(new Set(courses.map((c) => c.id)).size).toBe(120);
    expect(requested).toEqual([
      '?_start=0&_limit=100',
      '?_start=50&_limit=100',
      '?_start=100&_limit=100',
      '?_start=120&_limit=100',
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
