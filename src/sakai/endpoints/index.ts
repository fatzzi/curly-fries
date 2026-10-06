import type { SakaiClient } from '../client';
import { paths } from './paths';

/** Thin typed wrappers: each returns the raw JSON for one Sakai tool. Mapping happens in mappers.ts. */
export { paths };

export const fetchCurrentUser = (c: SakaiClient) => c.getJson(paths.userCurrent);
export const fetchSites = (c: SakaiClient) => c.getJson(paths.sites);
export const fetchContent = (c: SakaiClient, siteId: string) => c.getJson(paths.content(siteId));
export const fetchAssignmentsMy = (c: SakaiClient) => c.getJson(paths.assignmentsMy);
export const fetchAssignmentsForSite = (c: SakaiClient, siteId: string) =>
  c.getJson(paths.assignmentsSite(siteId));
export const fetchCalendarForSite = (c: SakaiClient, siteId: string) =>
  c.getJson(paths.calendarSite(siteId));
export const fetchAnnouncements = (c: SakaiClient) => c.getJson(paths.announcements);
export const fetchLessons = (c: SakaiClient, siteId: string) => c.getJson(paths.lessons(siteId));
