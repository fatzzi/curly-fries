import { buildFixtures } from '../mock-sakai/fixtures';
import { mapFixtures } from '@/demo/seed';
import {
  mapAnnouncements,
  mapAssignments,
  mapCalendarEvents,
  mapContent,
  mapLessons,
  mapSites,
  mapUser,
  mergeFiles,
  sessionHasUser,
} from '@/sakai/mappers';
import { extractCollection, parseItems, siteSchema } from '@/sakai/schemas';

const NOW = new Date('2026-10-06T12:00:00Z');
const fx = buildFixtures(NOW);
const ctx = { baseUrl: fx.baseUrl };
const DAY = 24 * 3_600_000;

describe('schemas', () => {
  it('extracts collections from wrapped, bare and single-array payloads', () => {
    expect(extractCollection({ site_collection: [1] }, 'site_collection')).toEqual([1]);
    expect(extractCollection([1, 2])).toEqual([1, 2]);
    expect(extractCollection({ whatever: [3] })).toEqual([3]);
    expect(extractCollection({ a: [1], b: [2] })).toBeNull();
    expect(extractCollection('<html>')).toBeNull();
  });

  it('drops invalid items instead of throwing', () => {
    const items = parseItems(
      siteSchema,
      { site_collection: [{ id: 'a' }, 42, { title: 'no id' }] },
      'x',
    );
    expect(items.map((i) => i.id)).toEqual(['a']);
  });

  it('returns an empty list for HTML (logged-out) responses', () => {
    expect(parseItems(siteSchema, '<html>login</html>', 'x')).toEqual([]);
  });
});

describe('session and user', () => {
  it('detects a logged-in vs expired session', () => {
    expect(sessionHasUser(fx.session)).toBe(true);
    expect(sessionHasUser(fx.expiredSession)).toBe(false);
    expect(sessionHasUser('<html>')).toBe(false);
  });

  it('maps the user', () => {
    expect(mapUser(fx.user)).toEqual({
      id: 'student-1',
      eid: '26001',
      displayName: 'Demo Student',
      email: 'demo.student@example.edu',
    });
    expect(mapUser({})).toBeNull();
  });
});

describe('mapSites', () => {
  const courses = mapSites(fx.sites);

  it('keeps only course sites', () => {
    expect(courses.map((c) => c.id)).toEqual([
      'cs201-f26',
      'acf301-f26',
      'mgt210-f26',
      'eco101-s26',
    ]);
  });

  it('derives code and term', () => {
    expect(courses[0]).toEqual({
      id: 'cs201-f26',
      title: 'CS 201 - Data Structures',
      code: 'CS 201',
      term: 'Fall 2026',
    });
    expect(courses[1]?.code).toBe('ACF 301');
  });
});

describe('mapContent', () => {
  const nodes = mapContent(fx.content['cs201-f26'], 'cs201-f26', ctx);
  const byName = (n: string) => nodes.find((f) => f.name === n);

  it('builds a tree, skipping the site root and unusable items', () => {
    expect(nodes.some((n) => n.id === '/group/cs201-f26/')).toBe(false);
    expect(nodes.some((n) => n.name === 'No resource id here')).toBe(false);
    expect(nodes).toHaveLength(11);
    expect(byName('Lectures')?.parentId).toBeNull();
    expect(byName('Week 1')?.parentId).toBe('/group/cs201-f26/Lectures/');
    expect(byName('Intro slides.pdf')?.parentId).toBe('/group/cs201-f26/Lectures/Week 1/');
    expect(byName('Course outline.pdf')?.parentId).toBeNull();
  });

  it('classifies files', () => {
    expect(byName('Lectures')?.kind).toBe('folder');
    expect(byName('Intro slides.pdf')?.kind).toBe('pdf');
    expect(byName('Week 2 slides.pptx')?.kind).toBe('ppt');
    expect(byName('Assignment 1 brief.docx')?.kind).toBe('doc');
    expect(byName('Grading sheet.xlsx')?.kind).toBe('other');
  });

  it('normalises dates from strings, epoch millis and ISO; tolerates missing ones', () => {
    expect(byName('Intro slides.pdf')?.modifiedAt).toBe(
      new Date(NOW.getTime() - 20 * DAY).toISOString(),
    );
    expect(byName('Week 3 slides.pdf')?.modifiedAt).toBe(
      new Date(NOW.getTime() - 2 * DAY).toISOString(),
    );
    expect(byName('relative-url.pdf')?.modifiedAt).toBe('2026-09-01T10:00:00.000Z');
    expect(byName('no-size-no-date.pdf')?.modifiedAt).toBeNull();
    expect(byName('no-size-no-date.pdf')?.size).toBeNull();
  });

  it('resolves relative URLs against the base URL and gives folders none', () => {
    expect(byName('relative-url.pdf')?.remoteUrl).toBe(
      `${fx.baseUrl}/access/content/group/cs201-f26/Lectures/relative-url.pdf`,
    );
    expect(byName('Lectures')?.remoteUrl).toBeNull();
  });
});

describe('Lessons', () => {
  const resources = mapContent(fx.content['cs201-f26'], 'cs201-f26', ctx);
  const lessons = mapLessons(fx.lessons['cs201-f26'], 'cs201-f26', ctx);
  const merged = mergeFiles(resources, lessons);

  it('maps only resource items under a virtual Lessons folder', () => {
    expect(lessons.map((l) => l.name)).toEqual(['Lessons', 'Week 2 slides', 'Lab 1 handout']);
    expect(lessons[0]?.kind).toBe('folder');
  });

  it('merges duplicates as source "both" and keeps lessons-only files', () => {
    const w2 = merged.find((f) => f.id === '/group/cs201-f26/Lectures/Week 2 slides.pptx');
    expect(w2?.source).toBe('both');
    expect(w2?.name).toBe('Week 2 slides.pptx');
    const lab = merged.find((f) => f.name === 'Lab 1 handout');
    expect(lab?.source).toBe('lessons');
    expect(lab?.parentId).toBe('lessons:cs201-f26');
    expect(merged.filter((f) => f.id === w2?.id)).toHaveLength(1);
  });

  it('adds no Lessons folder when nothing is lessons-only', () => {
    expect(mergeFiles(resources, [])).toHaveLength(resources.length);
    expect(mapLessons(undefined, 'x', ctx)).toEqual([]);
  });
});

describe('mapAssignments', () => {
  it('maps status, dates and sanitized instructions, using the site as fallback course', () => {
    const list = mapAssignments(fx.assignmentsBySite['cs201-f26'], ctx, 'cs201-f26');
    expect(list.map((d) => [d.id, d.status])).toEqual([
      ['assignment:a-cs-1', 'submitted'],
      ['assignment:a-cs-2', 'open'],
      ['assignment:a-cs-3', 'open'],
    ]);
    const a2 = list[1]!;
    expect(a2.courseId).toBe('cs201-f26');
    expect(a2.dueAt).toBe(new Date(NOW.getTime() + 20 * 3_600_000).toISOString());
    expect(a2.description).toContain('<b>Assignment 2: Trees</b>');
    expect(a2.description).not.toMatch(/script|onclick|alert/);
  });

  it('skips drafts and items without a due date, and parses string due times', () => {
    const list = mapAssignments(fx.assignmentsBySite['mgt210-f26'], ctx, 'mgt210-f26');
    expect(list.map((d) => d.id)).toEqual(['assignment:a-mgt-1', 'assignment:a-mgt-2']);
    expect(list[1]?.dueAt).toBe(new Date(NOW.getTime() + 16 * DAY).toISOString());
  });

  it("maps the user-wide list using each item's context", () => {
    const all = mapAssignments(fx.assignmentsMy, ctx);
    expect(all).toHaveLength(8);
    expect(new Set(all.map((d) => d.courseId))).toEqual(
      new Set(['cs201-f26', 'acf301-f26', 'mgt210-f26', 'eco101-s26']),
    );
  });
});

describe('mapCalendarEvents', () => {
  it('flags quiz/exam events and skips events without a time', () => {
    const cs = mapCalendarEvents(fx.calendar['cs201-f26'], 'cs201-f26', ctx, {
      skipAssignmentEvents: true,
    });
    expect(cs.map((d) => [d.title, d.source])).toEqual([
      ['Quiz 2', 'quiz'],
      ['Lecture', 'calendar'],
    ]);
    const acf = mapCalendarEvents(fx.calendar['acf301-f26'], 'acf301-f26', ctx);
    expect(acf.map((d) => [d.title, d.source])).toEqual([['Midterm Exam', 'quiz']]);
  });
});

describe('mapAnnouncements', () => {
  it('maps and sanitizes', () => {
    const list = mapAnnouncements(fx.announcements);
    expect(list).toHaveLength(3);
    expect(list[0]).toMatchObject({
      id: 'an-1',
      courseId: 'cs201-f26',
      title: 'Quiz 2 moved to Thursday',
    });
    expect(list[0]?.body).toBe('<p>Quiz 2 will be held on <b>Thursday</b>.</p>');
  });
});

describe('mapFixtures', () => {
  it('maps every course', () => {
    const data = mapFixtures(fx);
    expect(data.courses).toHaveLength(4);
    expect(data.announcements).toHaveLength(3);
    expect(data.user?.displayName).toBe('Demo Student');
  });
});
