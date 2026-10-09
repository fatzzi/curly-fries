/**
 * Realistic Sakai 11 style Entity Broker payloads, generated relative to `now` so demo data never goes
 * stale. Used by the mock server (mock-sakai/server.ts) and by demo mode inside the app, so it must
 * stay free of Node-only imports.
 *
 * Shapes are written from memory of Sakai 11 and deliberately mix timestamp formats and include odd
 * records, to exercise the zod schemas and mappers. Verify against the real instance in Phase 3.
 */

export const MOCK_BASE_URL = 'http://localhost:8787';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Sakai `yyyyMMddHHmmssSSS` time string (UTC). */
function sakaiTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}${p(d.getUTCMilliseconds(), 3)}`;
}

const timeObj = (ms: number) => ({ time: ms, display: new Date(ms).toUTCString() });

export interface CourseFixtureSpec {
  id: string;
  title: string;
  term: string;
}

export const COURSES: CourseFixtureSpec[] = [
  { id: 'cs201-f26', title: 'CS 201 - Data Structures', term: 'Fall 2026' },
  { id: 'acf301-f26', title: 'ACF 301 Corporate Finance', term: 'Fall 2026' },
  { id: 'mgt210-f26', title: 'MGT 210 - Organizational Behavior', term: 'Fall 2026' },
  { id: 'eco101-s26', title: 'ECO 101 Principles of Economics', term: 'Spring 2026' },
];

const MIME = {
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

type Json = Record<string, unknown>;

export interface Fixtures {
  baseUrl: string;
  session: Json;
  expiredSession: Json;
  user: Json;
  sites: Json;
  content: Record<string, Json>;
  assignmentsMy: Json;
  assignmentsBySite: Record<string, Json>;
  calendar: Record<string, Json>;
  announcements: Json;
  lessons: Record<string, Json>;
}

export function buildFixtures(now: Date = new Date(), baseUrl: string = MOCK_BASE_URL): Fixtures {
  const t = now.getTime();

  /** `path` is relative to the site root and ends with '/', e.g. "Lectures/Week 1/". */
  const folder = (siteId: string, path: string, modified: number): Json => {
    const parts = path.split('/').filter(Boolean);
    const name = parts[parts.length - 1];
    const parent = parts.length > 1 ? `${parts.slice(0, -1).join('/')}/` : '';
    return {
      type: 'collection',
      name,
      title: name,
      resourceId: `/group/${siteId}/${path}`,
      container: `/group/${siteId}/${parent}`,
      url: `${baseUrl}/access/content/group/${siteId}/${path}`,
      size: 0,
      modifiedDate: sakaiTime(modified),
    };
  };

  const file = (
    siteId: string,
    dir: string,
    name: string,
    mime: string,
    size: number,
    modified: number | string | null,
  ): Json => ({
    type: mime,
    name,
    title: name,
    resourceId: `/group/${siteId}/${dir}${name}`,
    container: `/group/${siteId}/${dir}`,
    url: `${baseUrl}/access/content/group/${siteId}/${dir}${encodeURIComponent(name)}`,
    size,
    modifiedDate: modified,
  });

  const siteRoot = (siteId: string): Json => ({
    type: 'collection',
    name: siteId,
    resourceId: `/group/${siteId}/`,
    container: '/group/',
    url: `${baseUrl}/access/content/group/${siteId}/`,
    size: 0,
  });

  const content: Record<string, Json> = {};
  for (const c of COURSES) {
    const s = c.id;
    const items: Json[] = [
      siteRoot(s),
      folder(s, 'Lectures/', t - 20 * DAY),
      folder(s, 'Lectures/Week 1/', t - 20 * DAY),
      file(s, 'Lectures/Week 1/', 'Intro slides.pdf', MIME.pdf, 1_245_000, sakaiTime(t - 20 * DAY)),
      file(s, 'Lectures/', 'Week 2 slides.pptx', MIME.pptx, 3_800_000, sakaiTime(t - 12 * DAY)),
      file(s, 'Lectures/', 'Week 3 slides.pdf', MIME.pdf, 2_100_000, t - 2 * DAY), // epoch millis
      folder(s, 'Assignments/', t - 15 * DAY),
      file(
        s,
        'Assignments/',
        'Assignment 1 brief.docx',
        MIME.docx,
        88_000,
        sakaiTime(t - 14 * DAY),
      ),
      file(s, '', 'Course outline.pdf', MIME.pdf, 310_000, sakaiTime(t - 30 * DAY)),
      file(s, '', 'Grading sheet.xlsx', MIME.xlsx, 54_000, sakaiTime(t - 29 * DAY)),
    ];
    if (s === 'cs201-f26') {
      // Odd records the mapper must survive:
      items.push({ type: 'collection', name: 'No resource id here' }); // unusable
      items.push({
        ...file(s, 'Lectures/', 'relative-url.pdf', MIME.pdf, 1000, '2026-09-01T10:00:00Z'),
        url: `/access/content/group/${s}/Lectures/relative-url.pdf`,
      });
      items.push({ ...file(s, 'Lectures/', 'no-size-no-date.pdf', MIME.pdf, 0, null), size: null });
      items.push(42 as unknown as Json); // not even an object
    }
    content[s] = { content_collection: items };
  }

  const sites = {
    site_collection: [
      { id: '~student-1', title: 'My Workspace', type: 'myworkspace', published: true, props: {} },
      { id: 'proj-club', title: 'Chess Club', type: 'project', published: true, props: {} },
      ...COURSES.map((c) => ({
        id: c.id,
        title: c.title,
        shortDescription: null,
        description: '<p>Course site</p>',
        type: 'course',
        published: true,
        props: { term: c.term, term_eid: c.term },
      })),
    ],
  };

  const assignment = (
    id: string,
    context: string,
    title: string,
    /** epoch millis, a Sakai time string, an object form (e.g. java.time.Instant), or no due date */
    due: number | string | Json | null,
    status: string,
    extra: Json = {},
  ): Json => ({
    id,
    context,
    title,
    status,
    instructions: `<p>Complete <b>${title}</b>.</p><script>alert(1)</script><p onclick="x()">Submit via the Assignments tool.</p>`,
    openTime: timeObj(t - 10 * DAY),
    dueTime: typeof due === 'number' ? timeObj(due) : due,
    dueTimeString: typeof due === 'number' ? new Date(due).toISOString() : undefined,
    closeTime: typeof due === 'number' ? timeObj(due + 2 * DAY) : null,
    entityURL: `${baseUrl}/direct/assignment/${id}`,
    ...extra,
  });

  const allAssignments: Json[] = [
    assignment('a-cs-1', 'cs201-f26', 'Assignment 1: Linked Lists', t - 3 * DAY, 'CLOSED', {
      submitted: true,
    }),
    assignment('a-cs-2', 'cs201-f26', 'Assignment 2: Trees', t + 20 * HOUR, 'OPEN'),
    assignment('a-cs-3', 'cs201-f26', 'Assignment 3: Graphs', t + 9 * DAY, 'OPEN'),
    assignment('a-acf-1', 'acf301-f26', 'Case Study: WACC', t + 2 * HOUR + 30 * 60_000, 'OPEN'),
    // Time as java.time.Instant serialised field by field (seen in newer Sakai).
    // IBA quirk: an untouched assignment still lists a submission with `submitted: true`.
    assignment(
      'a-acf-2',
      'acf301-f26',
      'Problem Set 4',
      { epochSecond: Math.floor((t + 4 * DAY) / 1000), nano: 0 },
      'OPEN',
      {
        submissions: [
          {
            submitted: true,
            userSubmission: false,
            draft: false,
            status: 'Not Started',
            dateSubmitted: '',
            dateSubmittedEpochSeconds: 0,
          },
        ],
      },
    ),
    assignment('a-mgt-1', 'mgt210-f26', 'Reflection Paper', t - 1 * DAY, 'OPEN'), // overdue
    assignment('a-mgt-2', 'mgt210-f26', 'Group Presentation', sakaiTime(t + 16 * DAY), 'OPEN'), // string time
    assignment('a-mgt-3', 'mgt210-f26', 'Ungraded participation', null, 'OPEN'), // no due date
    assignment('a-mgt-4', 'mgt210-f26', 'Draft assignment', t + 30 * DAY, 'DRAFT', { draft: true }),
    // Submission recorded only in the nested list (IBA shape: no top-level flag).
    assignment('a-eco-1', 'eco101-s26', 'Final essay', t - 200 * DAY, 'CLOSED', {
      submissions: [
        {
          submitted: true,
          userSubmission: true,
          draft: false,
          status: 'Submitted',
          dateSubmitted: 'Mar 1, 2026, 9:00 PM',
          dateSubmittedEpochSeconds: Math.floor((t - 201 * DAY) / 1000),
        },
      ],
    }),
  ];

  const assignmentsBySite: Record<string, Json> = {};
  for (const c of COURSES) {
    assignmentsBySite[c.id] = {
      assignment_collection: allAssignments
        .filter((a) => a.context === c.id)
        // site endpoint may omit `context`
        .map(({ context: _context, ...rest }) => rest),
    };
  }

  const calendar: Record<string, Json> = {};
  for (const c of COURSES) calendar[c.id] = { calendar_collection: [] };
  calendar['cs201-f26'] = {
    calendar_collection: [
      {
        eventId: 'ev-cs-quiz',
        siteId: 'cs201-f26',
        title: 'Quiz 2',
        type: 'Quiz',
        description: '<p>Chapters 3-5</p>',
        firstTime: timeObj(t + 3 * DAY + 3 * HOUR),
        duration: 3_600_000,
      },
      {
        // Sakai mirrors assignment due dates into the calendar; these carry `assignmentId`.
        eventId: 'ev-asg-cs-2',
        siteId: 'cs201-f26',
        title: 'Assignment 2: Trees',
        type: 'Deadline',
        assignmentId: 'a-cs-2',
        firstTime: timeObj(t + 20 * HOUR),
      },
      {
        eventId: 'ev-cs-lec',
        siteId: 'cs201-f26',
        title: 'Lecture',
        type: 'Class session',
        firstTime: timeObj(t + 1 * DAY),
      },
    ],
  };
  calendar['acf301-f26'] = {
    calendar_collection: [
      {
        eventId: 'ev-acf-mid',
        siteId: 'acf301-f26',
        title: 'Midterm Exam',
        type: 'Exam',
        firstTime: timeObj(t + 6 * DAY),
      },
      { eventId: 'ev-bad', siteId: 'acf301-f26', title: 'Broken event', type: 'Event' }, // no time: skipped
    ],
  };

  const announcements = {
    announcement_collection: [
      {
        announcementId: 'an-1',
        siteId: 'cs201-f26',
        siteTitle: 'CS 201 - Data Structures',
        title: 'Quiz 2 moved to Thursday',
        body: '<p>Quiz 2 will be held on <b>Thursday</b>.</p>',
        createdOn: t - 3 * HOUR,
      },
      {
        announcementId: 'an-2',
        siteId: 'acf301-f26',
        siteTitle: 'ACF 301 Corporate Finance',
        title: 'Office hours',
        body: '<p>Office hours this week are cancelled.</p>',
        createdOn: t - 1 * DAY,
      },
      {
        announcementId: 'an-3',
        siteId: 'mgt210-f26',
        siteTitle: 'MGT 210',
        title: 'Welcome',
        body: '<p>Welcome to the course!</p>',
        createdOn: t - 40 * DAY,
      },
    ],
  };

  const lessons: Record<string, Json> = {
    'cs201-f26': {
      lessons_collection: [
        {
          id: 101,
          name: 'Week 2 slides',
          type: 1,
          sakaiId: '/group/cs201-f26/Lectures/Week 2 slides.pptx',
          contentType: MIME.pptx,
          sequence: 1,
        }, // duplicate of a Resources file
        {
          id: 102,
          name: 'Lab 1 handout',
          type: 1,
          sakaiId: '/group/cs201-f26/Lessons/Lab 1 handout.pdf',
          contentType: MIME.pdf,
          sequence: 2,
        }, // Lessons only
        { id: 103, name: 'Week 3 overview', type: 3, html: '<p>Not a file</p>', sequence: 3 }, // page item: ignored
      ],
    },
  };

  return {
    baseUrl,
    session: {
      id: 'mock-session-id',
      entityId: 'mock-session-id',
      userId: 'student-1',
      userEid: '26001',
      active: true,
      creationTime: t - HOUR,
      lastAccessedTime: t,
      maxInactiveInterval: 1800,
    },
    expiredSession: { id: 'anon', userId: null, userEid: null, active: false },
    user: {
      id: 'student-1',
      eid: '26001',
      firstName: 'Demo',
      lastName: 'Student',
      displayName: 'Demo Student',
      email: 'demo.student@example.edu',
      type: 'registered',
    },
    sites,
    content,
    assignmentsMy: { assignment_collection: allAssignments },
    assignmentsBySite,
    calendar,
    announcements,
    lessons,
  };
}
