/** Every Sakai Entity Broker path the app uses, in one place. Verify against the instance (Phase 3). */
const enc = encodeURIComponent;

export const paths = {
  sessionCurrent: '/direct/session/current.json',
  sessionLogin: '/direct/session',
  userCurrent: '/direct/user/current.json',
  sites: '/direct/site.json',
  content: (siteId: string) => `/direct/content/site/${enc(siteId)}.json`,
  assignmentsMy: '/direct/assignment/my.json',
  assignmentsSite: (siteId: string) => `/direct/assignment/site/${enc(siteId)}.json`,
  calendarSite: (siteId: string) => `/direct/calendar/site/${enc(siteId)}.json`,
  /** All of the user's calendar events across sites in one request (optional firstDate/lastDate, yyyy-MM-dd). */
  calendarMy: '/direct/calendar/my.json',
  announcements: '/direct/announcement/user.json',
  lessons: (siteId: string) => `/direct/lessons/site/${enc(siteId)}.json`,
  describe: '/direct/describe',
  loginForm: '/portal/xlogin',
} as const;
