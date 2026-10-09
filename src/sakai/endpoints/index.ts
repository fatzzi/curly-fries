import type { SakaiClient } from '../client';
import { paths } from './paths';

/** Thin typed wrappers: each returns the raw JSON for one Sakai tool. Mapping happens in mappers.ts. */
export { paths };

export const fetchCurrentUser = (c: SakaiClient) => c.getJson(paths.userCurrent);
/**
 * Sakai pages `site.json`: `_start` is 0-based (per IBA's /direct/describe) and the server may cap
 * `_limit` (IBA returns 10 sites without paging parameters).
 */
export const fetchSites = (c: SakaiClient, start?: number, limit?: number) =>
  c.getJson(
    start === undefined && limit === undefined
      ? paths.sites
      : `${paths.sites}?_start=${start ?? 0}&_limit=${limit ?? 100}`,
  );
export const fetchCalendarMy = (c: SakaiClient, firstDate?: string, lastDate?: string) => {
  const q = [firstDate && `firstDate=${firstDate}`, lastDate && `lastDate=${lastDate}`].filter(
    Boolean,
  );
  return c.getJson(q.length ? `${paths.calendarMy}?${q.join('&')}` : paths.calendarMy);
};
export const fetchContent = (c: SakaiClient, siteId: string) => c.getJson(paths.content(siteId));
export const fetchAssignmentsMy = (c: SakaiClient) => c.getJson(paths.assignmentsMy);
export const fetchAssignmentsForSite = (c: SakaiClient, siteId: string) =>
  c.getJson(paths.assignmentsSite(siteId));
export const fetchCalendarForSite = (c: SakaiClient, siteId: string) =>
  c.getJson(paths.calendarSite(siteId));
/** Sakai defaults to n=3 announcements from the last d=10 days, so ask for a useful window. */
export const fetchAnnouncements = (c: SakaiClient, n = 50, days = 60) =>
  c.getJson(`${paths.announcements}?n=${n}&d=${days}`);
export const fetchLessons = (c: SakaiClient, siteId: string) => c.getJson(paths.lessons(siteId));
