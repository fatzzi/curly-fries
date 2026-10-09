import type { DeadlineWithCourse } from '@/db';
import { htmlToText } from '@/lib/html';
import { buildIcs, type IcsEvent } from '@/lib/ics';
import { shortCourseName } from '@/lib/courseLabel';

import { openIcs } from './exportIcs';

/** Default reminders on exported events: 24 h and 2 h before (same defaults as app notifications). */
export const DEFAULT_ALARMS_MIN = [24 * 60, 2 * 60];

export function toIcsEvent(d: DeadlineWithCourse): IcsEvent {
  const course = d.courseTitle ? shortCourseName({ title: d.courseTitle }) : null;
  const notes = htmlToText(d.description).slice(0, 1000);
  return {
    uid: d.id.replace(/[^A-Za-z0-9:_-]/g, '_'),
    title: course ? `${d.title} (${course})` : d.title,
    dueAt: d.dueAt,
    description: [course, notes].filter(Boolean).join('\n\n') || null,
    url: d.remoteUrl,
    alarmsMinutes: DEFAULT_ALARMS_MIN,
  };
}

/** Builds and opens a calendar file for the given deadlines. Returns a message on failure. */
export function exportToCalendar(items: DeadlineWithCourse[]): Promise<string | null> {
  if (items.length === 0) return Promise.resolve('Nothing to export.');
  return openIcs(buildIcs(items.map(toIcsEvent)));
}
