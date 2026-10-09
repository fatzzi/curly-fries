import type {
  Announcement,
  Course,
  Deadline,
  DeadlineSource,
  FileNode,
  LmsProvider,
  SakaiUser,
} from '@/domain';
import { log } from '@/lib/logger';

import type { SakaiClient } from './client';
import {
  fetchAnnouncements,
  fetchAssignmentsForSite,
  fetchAssignmentsMy,
  fetchCalendarForSite,
  fetchCalendarMy,
  fetchContent,
  fetchCurrentUser,
  fetchLessons,
  fetchSites,
} from './endpoints';
import { AuthExpiredError, HttpError, ParseError } from './errors';
import {
  mapAnnouncements,
  mapAssignments,
  mapCalendarEvents,
  mapContent,
  mapLessons,
  mapSites,
  mapUser,
  mergeFiles,
} from './mappers';
import type { Capabilities } from './probe';
import { extractCollection } from './schemas';

export interface CourseDeadlines {
  deadlines: Deadline[];
  /** Sources fetched successfully; the sync only deletes missing deadlines for these. */
  sources: Exclude<DeadlineSource, 'manual'>[];
}

/** Sakai 11 implementation of LmsProvider (Entity Broker `/direct` API). */
export class SakaiProvider implements LmsProvider {
  constructor(
    private readonly client: SakaiClient,
    /** From the capability probe: endpoints known to be missing are skipped. Unknown = try. */
    private readonly capabilities?: Partial<Capabilities>,
  ) {}

  private get ctx() {
    return { baseUrl: this.client.baseUrl };
  }

  private can(cap: keyof Capabilities) {
    return this.capabilities?.[cap] !== false;
  }

  async getCurrentUser(): Promise<SakaiUser> {
    const user = mapUser(await fetchCurrentUser(this.client));
    if (!user) throw new ParseError('Could not read your Sakai profile.');
    return user;
  }

  /** Pages through `site.json` until a page adds nothing new (the server may cap the page size). */
  async listCourses(): Promise<Course[]> {
    const LIMIT = 100;
    const MAX_PAGES = 20;
    const seen = new Set<string>();
    const all: unknown[] = [];
    let start = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const items =
        extractCollection(await fetchSites(this.client, start, LIMIT), 'site_collection') ?? [];
      const fresh = items.filter((item) => {
        const id = (item as { id?: unknown } | null)?.id;
        if (id === undefined || id === null || seen.has(String(id))) return false;
        seen.add(String(id));
        return true;
      });
      if (fresh.length === 0) break;
      all.push(...fresh);
      start += items.length;
    }
    return mapSites({ site_collection: all });
  }

  async listFiles(courseId: string): Promise<FileNode[]> {
    const resources = mapContent(await fetchContent(this.client, courseId), courseId, this.ctx);
    const lessons = this.can('lessons')
      ? await this.optional('lessons', () => fetchLessons(this.client, courseId))
      : null;
    return mergeFiles(resources, lessons ? mapLessons(lessons, courseId, this.ctx) : []);
  }

  async listDeadlines(courseId: string): Promise<Deadline[]> {
    return (await this.fetchCourseDeadlines(courseId)).deadlines;
  }

  /** Deadlines plus which sources actually answered (so a failed source can't cause deletions). */
  async fetchCourseDeadlines(courseId: string): Promise<CourseDeadlines> {
    const deadlines: Deadline[] = [];
    const sources: CourseDeadlines['sources'] = [];

    if (this.can('assignmentsSite')) {
      const raw = await this.optional('assignments', () =>
        fetchAssignmentsForSite(this.client, courseId),
      );
      if (raw) {
        deadlines.push(...mapAssignments(raw, this.ctx, courseId));
        sources.push('assignment');
      }
    }
    if (this.can('calendarSite')) {
      const raw = await this.optional('calendar', () =>
        fetchCalendarForSite(this.client, courseId),
      );
      if (raw) {
        // Calendar copies of assignment due dates are dropped when assignments were fetched too.
        const events = mapCalendarEvents(raw, courseId, this.ctx, {
          skipAssignmentEvents: sources.includes('assignment'),
        });
        deadlines.push(...events);
        sources.push('calendar', 'quiz');
      }
    }
    return { deadlines, sources };
  }

  /** User-wide assignments (alternative to per-site calls). */
  async listMyAssignments(): Promise<Deadline[]> {
    return mapAssignments(await fetchAssignmentsMy(this.client), this.ctx);
  }

  /** Per-course assignments are available (unknown counts as available). */
  get supportsSiteAssignments(): boolean {
    return this.can('assignmentsSite');
  }

  /** One course's assignments, or null if the endpoint failed (expired session still throws). */
  async fetchSiteAssignments(courseId: string): Promise<Deadline[] | null> {
    const raw = await this.optional('assignments', () =>
      fetchAssignmentsForSite(this.client, courseId),
    );
    return raw ? mapAssignments(raw, this.ctx, courseId) : null;
  }

  /**
   * All calendar deadlines for a window around `now` in one request. `withoutMirrors` drops the
   * calendar copies of assignment due dates (use it when assignments were fetched too).
   */
  async fetchCalendarWindow(
    now: Date = new Date(),
  ): Promise<{ all: Deadline[]; withoutMirrors: Deadline[] } | null> {
    if (!this.can('calendarMy')) return null;
    const day = (offset: number) =>
      new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    const raw = await this.optional('calendar', () =>
      fetchCalendarMy(this.client, day(-120), day(365)),
    );
    if (!raw) return null;
    return {
      all: mapCalendarEvents(raw, '', this.ctx),
      withoutMirrors: mapCalendarEvents(raw, '', this.ctx, { skipAssignmentEvents: true }),
    };
  }

  /** True when the user-wide endpoints can replace the per-course deadline calls. */
  get supportsBulkDeadlines(): boolean {
    return this.can('assignmentsMy');
  }

  /**
   * All deadlines in two requests (`assignment/my` + `calendar/my`) instead of two per course. On IBA
   * this is ~20x fewer requests. Calendar events are fetched for a window around `now` (Sakai's
   * default window is short); assignment copies in the calendar are dropped.
   */
  async fetchAllDeadlines(now: Date = new Date()): Promise<CourseDeadlines> {
    const deadlines: Deadline[] = [];
    const sources: CourseDeadlines['sources'] = [];
    const raw = await this.optional('assignments', () => fetchAssignmentsMy(this.client));
    if (raw) {
      deadlines.push(...mapAssignments(raw, this.ctx));
      sources.push('assignment');
    }
    if (this.can('calendarMy')) {
      const day = (offset: number) =>
        new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
      const cal = await this.optional('calendar', () =>
        fetchCalendarMy(this.client, day(-120), day(365)),
      );
      if (cal) {
        deadlines.push(
          ...mapCalendarEvents(cal, '', this.ctx, {
            skipAssignmentEvents: sources.includes('assignment'),
          }),
        );
        sources.push('calendar', 'quiz');
      }
    }
    return { deadlines, sources };
  }

  async listAnnouncements(): Promise<Announcement[]> {
    if (!this.can('announcements')) return [];
    const raw = await this.optional('announcements', () => fetchAnnouncements(this.client));
    return raw ? mapAnnouncements(raw) : [];
  }

  /**
   * Optional endpoints may be missing or erroring on some instances: that degrades to "no data"
   * (null), but an expired session still propagates so the sync can re-authenticate.
   */
  private async optional(name: string, fn: () => Promise<unknown>): Promise<unknown | null> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof AuthExpiredError) throw e;
      log.warn(`${name}: unavailable`, {
        reason: e instanceof HttpError ? e.status : (e as Error).name,
      });
      return null;
    }
  }
}
