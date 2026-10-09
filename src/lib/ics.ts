/**
 * Builds an iCalendar (.ics) file for deadlines. iPhone web apps cannot schedule notifications, so
 * importing deadlines into the iOS Calendar (with alarms) is how reminders work there. Each event has a
 * stable UID so a calendar that supports updates can match re-exports.
 */

export interface IcsEvent {
  uid: string;
  title: string;
  /** UTC ISO */
  dueAt: string;
  description?: string | null;
  url?: string | null;
  /** Alarm offsets before the due time, in minutes (e.g. [1440, 120] = 24 h and 2 h before). */
  alarmsMinutes?: number[];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 2026-10-12T17:05:00.000Z -> 20261012T170500Z */
export function icsDate(iso: string): string {
  const d = new Date(iso);
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/** RFC 5545 text escaping. */
export function icsEscape(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Lines longer than 75 octets are folded (continuation lines start with a space). */
export function foldLine(line: string): string {
  const out: string[] = [];
  let rest = line;
  let first = true;
  while (new TextEncoder().encode(rest).length > (first ? 75 : 74)) {
    let cut = first ? 75 : 74;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > (first ? 75 : 74)) cut--;
    out.push((first ? '' : ' ') + rest.slice(0, cut));
    rest = rest.slice(cut);
    first = false;
  }
  out.push((first ? '' : ' ') + rest);
  return out.join('\r\n');
}

export function buildIcs(events: IcsEvent[], now: Date = new Date()): string {
  const stamp = icsDate(now.toISOString());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Curly Fries//Deadlines//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Curly Fries deadlines',
  ];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}@curlyfries`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(e.dueAt)}`,
      `DTEND:${icsDate(e.dueAt)}`,
      `SUMMARY:${icsEscape(e.title)}`,
    );
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    for (const m of e.alarmsMinutes ?? []) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${icsEscape(e.title)}`,
        `TRIGGER:-PT${m}M`,
        'END:VALARM',
      );
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
