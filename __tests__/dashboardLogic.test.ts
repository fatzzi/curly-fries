/** @jest-environment node */
import {
  countdown,
  groupDeadlines,
  groupOf,
  isUrgent,
  monthGrid,
} from '@/features/deadlines/grouping';
import { courseLabel, shortCourseName } from '@/lib/courseLabel';
import { buildIcs, foldLine, icsDate, icsEscape } from '@/lib/ics';

describe('course labels (real IBA titles)', () => {
  it.each([
    ['BUSINESS COMMUNICATION (Class No 102025) - Fall 2026', 'Business Communication', '102025'],
    ['CALCULUS - I [000391] [MTS 101] (Class: 96802 ) - Fall 2024', 'Calculus - I', '96802'],
    [
      'Civics and Community Engagement (Class: 97110 ) - Fall 2024',
      'Civics and Community Engagement',
      '97110',
    ],
    [
      'COMPUTER ARCHITECTURE & ASSEMBLY LANGUAGE(Class No.: 100497 - LAB) - Spring 2026',
      'Computer Architecture & Assembly Language',
      '100497 Lab',
    ],
    [
      'COMPUTER ARCHITECTURE & ASSEMBLY LANGUAGE(Class No.: 100497) - Spring 2026',
      'Computer Architecture & Assembly Language',
      '100497',
    ],
    ['Computer Security (Class No 101765) - Fall 2026', 'Computer Security', '101765'],
    ['DATA STRUCTURES (Class No.: 99495) - FALL 2025', 'Data Structures', '99495'],
    [
      'DATABASE SYSTEMS (Class No 101959 / Class No: 101960) - Fall 2026',
      'Database Systems',
      '101959',
    ],
    ['CS 201 - Data Structures', 'CS 201 - Data Structures', null],
  ])('%s', (title, name, section) => {
    expect(courseLabel(title)).toEqual({ name, section });
  });

  it('joins name and section for lists', () => {
    expect(shortCourseName({ title: 'BUSINESS COMMUNICATION (Class No 102026) - Fall 2026' })).toBe(
      'Business Communication · 102026',
    );
  });
});

describe('deadline grouping', () => {
  // Friday 9 Oct 2026, 15:00 local time.
  const now = new Date(2026, 9, 9, 15, 0);
  const at = (d: number, h = 12, m = 0) => new Date(2026, 9, d, h, m).toISOString();

  it('puts due dates in the right group (week starts Monday)', () => {
    expect(groupOf(at(9, 14), now)).toBe('overdue');
    expect(groupOf(at(9, 23, 55), now)).toBe('today');
    expect(groupOf(at(10, 0, 5), now)).toBe('tomorrow');
    expect(groupOf(at(11, 22), now)).toBe('week'); // Sunday
    expect(groupOf(at(12, 9), now)).toBe('later'); // next Monday
  });

  it('groups in dashboard order and drops empty groups', () => {
    const groups = groupDeadlines(
      [{ dueAt: at(8) }, { dueAt: at(9, 20) }, { dueAt: at(20) }, { dueAt: at(21) }],
      now,
    );
    expect(groups.map((g) => [g.key, g.items.length])).toEqual([
      ['overdue', 1],
      ['today', 1],
      ['later', 2],
    ]);
  });

  it('writes countdowns', () => {
    expect(countdown(at(9, 15, 30), now)).toBe('in 30 min');
    expect(countdown(at(9, 20), now)).toBe('in 5 h');
    expect(countdown(at(10, 16), now)).toBe('in 1 day');
    expect(countdown(at(12, 15), now)).toBe('in 3 days');
    expect(countdown(at(9, 12), now)).toBe('3 h ago');
    expect(countdown(at(7, 15), now)).toBe('2 days ago');
    expect(countdown(now.toISOString(), now)).toBe('now');
  });

  it('flags items due within 24 hours as urgent', () => {
    expect(isUrgent(at(10, 14), now)).toBe(true);
    expect(isUrgent(at(10, 16), now)).toBe(false);
    expect(isUrgent(at(9, 14), now)).toBe(false);
  });

  it('builds Monday-first month grids', () => {
    const weeks = monthGrid(new Date(2026, 9, 1)); // October 2026 starts on a Thursday
    expect(weeks[0]![0]!.getDate()).toBe(28); // Mon 28 Sep
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[weeks.length - 1]![6]!.getDate()).toBe(1); // Sun 1 Nov
  });
});

describe('ics', () => {
  it('formats UTC dates and escapes text', () => {
    expect(icsDate('2026-10-12T17:05:00.000Z')).toBe('20261012T170500Z');
    expect(icsEscape('a, b; c\\d\nnext')).toBe('a\\, b\\; c\\\\d\\nnext');
  });

  it('folds long lines at 75 octets', () => {
    const folded = foldLine(`SUMMARY:${'x'.repeat(200)}`);
    for (const line of folded.split('\r\n')) expect(line.length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'x'.repeat(200)}`);
  });

  it('builds a calendar with stable UIDs and alarms', () => {
    const ics = buildIcs(
      [
        {
          uid: 'assignment:abc',
          title: 'Lab 6, part 1',
          dueAt: '2026-10-16T18:55:00.000Z',
          description: 'Database Systems',
          url: 'https://lms.iba.edu.pk/portal/site/x',
          alarmsMinutes: [1440, 120],
        },
      ],
      new Date('2026-10-09T10:00:00Z'),
    );
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
    expect(ics).toContain('UID:assignment:abc@curlyfries');
    expect(ics).toContain('DTSTART:20261016T185500Z');
    expect(ics).toContain('SUMMARY:Lab 6\\, part 1');
    expect(ics).toContain('TRIGGER:-PT1440M');
    expect(ics).toContain('TRIGGER:-PT120M');
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
  });
});
