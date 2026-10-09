import {
  addDays,
  differenceInCalendarDays,
  differenceInHours,
  differenceInMinutes,
  endOfDay,
  endOfMonth,
  endOfWeek,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';

export type DeadlineGroupKey = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later';

export const GROUP_TITLES: Record<DeadlineGroupKey, string> = {
  overdue: 'Overdue',
  today: 'Today',
  tomorrow: 'Tomorrow',
  week: 'This week',
  later: 'Later',
};

const ORDER: DeadlineGroupKey[] = ['overdue', 'today', 'tomorrow', 'week', 'later'];

/** Which dashboard group a due date falls in, in the device's time zone. The week starts on Monday. */
export function groupOf(dueAt: string, now: Date): DeadlineGroupKey {
  const due = new Date(dueAt);
  if (due < now) return 'overdue';
  if (due <= endOfDay(now)) return 'today';
  const days = differenceInCalendarDays(due, startOfDay(now));
  if (days === 1) return 'tomorrow';
  if (due <= endOfWeek(now, { weekStartsOn: 1 })) return 'week';
  return 'later';
}

/** Items (already sorted by due date) split into non-empty groups in dashboard order. */
export function groupDeadlines<T extends { dueAt: string }>(
  items: T[],
  now: Date,
): { key: DeadlineGroupKey; title: string; items: T[] }[] {
  const buckets = new Map<DeadlineGroupKey, T[]>();
  for (const it of items) {
    const k = groupOf(it.dueAt, now);
    buckets.set(k, [...(buckets.get(k) ?? []), it]);
  }
  return ORDER.filter((k) => buckets.has(k)).map((k) => ({
    key: k,
    title: GROUP_TITLES[k],
    items: buckets.get(k)!,
  }));
}

/** "in 45 min", "in 5 h", "in 2 days", "3 h ago", "2 days ago". */
export function countdown(dueAt: string, now: Date): string {
  const due = new Date(dueAt);
  const past = due < now;
  const [a, b] = past ? [now, due] : [due, now];
  const mins = differenceInMinutes(a, b);
  const hours = differenceInHours(a, b);
  const days = Math.floor(hours / 24);
  const text =
    mins < 1
      ? 'now'
      : mins < 60
        ? `${mins} min`
        : hours < 24
          ? `${hours} h`
          : days === 1
            ? '1 day'
            : `${days} days`;
  if (text === 'now') return past ? 'just now' : 'now';
  return past ? `${text} ago` : `in ${text}`;
}

/** Monday-first weeks covering the whole month (for the calendar grid). */
export function monthGrid(month: Date): Date[][] {
  const first = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
  const last = endOfWeek(endOfMonth(month), { weekStartsOn: 1 });
  const weeks: Date[][] = [];
  for (let d = first; d <= last; d = addDays(d, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
  }
  return weeks;
}

/** Due within the next 24 hours (cards get an accent). */
export function isUrgent(dueAt: string, now: Date): boolean {
  const ms = Date.parse(dueAt) - now.getTime();
  return ms >= 0 && ms <= 24 * 3_600_000;
}
