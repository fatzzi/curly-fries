import type { Announcement, Course, Deadline, DeadlineStatus, FileNode, SakaiUser } from '@/domain';
import { toIso } from '@/lib/dates';
import { classifyFile } from '@/lib/fileTypes';
import { sanitizeHtml } from '@/lib/html';
import { log } from '@/lib/logger';

import {
  announcementSchema,
  assignmentSchema,
  calendarEventSchema,
  contentItemSchema,
  extractCollection,
  lessonItemSchema,
  parseItems,
  siteSchema,
  userSchema,
  sessionSchema,
  type RawContentItem,
} from './schemas';

/** Raw Sakai JSON -> app domain models. Nothing outside src/sakai should know Sakai's shapes. */

export interface MapContext {
  /** e.g. https://lms.iba.edu.pk (no trailing slash) */
  baseUrl: string;
}

const trimSlash = (s: string) => s.replace(/\/+$/, '');

function absoluteUrl(url: string | null | undefined, baseUrl: string): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/')) return `${trimSlash(baseUrl)}${url}`;
  return null;
}

/** True when `/direct/session/current.json` describes a logged-in user (an expired session has none). */
export function sessionHasUser(raw: unknown): boolean {
  const res = sessionSchema.safeParse(raw);
  return res.success && Boolean(res.data.userId || res.data.userEid);
}

export function mapUser(raw: unknown): SakaiUser | null {
  const res = userSchema.safeParse(raw);
  if (!res.success) return null;
  const u = res.data;
  const name =
    u.displayName || [u.firstName, u.lastName].filter(Boolean).join(' ') || u.eid || u.id;
  return { id: u.id, eid: u.eid ?? u.id, displayName: name, email: u.email ?? null };
}

// ---------------------------------------------------------------- courses

const COURSE_CODE = /\b([A-Z]{2,5})[\s-]?(\d{3,4}[A-Z]?)\b/g;
const SEASON = /^(FALL|SPRING|SUMMER|WINTER)$/i;
/** IBA (and many Sakai installs) put the term only in the title, e.g. "Computer Security (...) - Fall 2026". */
const TITLE_TERM = /\b(Fall|Spring|Summer|Winter)\s+(\d{4})\b/i;

function courseCode(title: string): string | null {
  for (const m of title.matchAll(COURSE_CODE)) {
    if (m[1] && m[2] && !SEASON.test(m[1])) return `${m[1]} ${m[2]}`;
  }
  return null;
}

function titleTerm(title: string): string | null {
  const m = TITLE_TERM.exec(title);
  if (!m?.[1] || !m[2]) return null;
  return `${m[1][0]!.toUpperCase()}${m[1].slice(1).toLowerCase()} ${m[2]}`;
}

/**
 * Keeps course sites. Sakai marks them with `type: "course"` or a term property, but IBA creates every
 * class as `type: "project"` with the term only in the title, so a "Fall 2026"-style title counts too.
 * My Workspace (`~user`) and admin sites (`!...`) are always dropped. If nothing looks like a course
 * at all (an unusual install), every remaining site is kept rather than showing an empty app.
 */
export function mapSites(raw: unknown): Course[] {
  const sites = parseItems(siteSchema, raw, 'sites', 'site_collection').filter(
    (s) => !s.id.startsWith('~') && !s.id.startsWith('!'),
  );
  const toCourse = (s: (typeof sites)[number]): Course => {
    const props = s.props ?? {};
    const propTerm = props.term ?? props.term_eid;
    const title = s.title?.trim() || s.id;
    return {
      id: s.id,
      title,
      code: courseCode(title),
      term: propTerm != null ? String(propTerm) : titleTerm(title),
    };
  };
  const looksLikeCourse = (s: (typeof sites)[number]) => {
    const props = s.props ?? {};
    return (
      s.type?.toLowerCase() === 'course' ||
      props.term != null ||
      props.term_eid != null ||
      TITLE_TERM.test(s.title ?? '')
    );
  };
  const courses = sites.filter(looksLikeCourse);
  return (courses.length > 0 ? courses : sites).map(toCourse);
}

// ------------------------------------------------------------------ files

const parentPath = (rid: string) => {
  const trimmed = rid.endsWith('/') ? rid.slice(0, -1) : rid;
  const i = trimmed.lastIndexOf('/');
  return i >= 0 ? trimmed.slice(0, i + 1) : '';
};

const lastSegment = (rid: string) => {
  const parts = rid.split('/').filter(Boolean);
  const seg = parts[parts.length - 1] ?? rid;
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
};

function resourceIdOf(item: RawContentItem, baseUrl: string): string | null {
  const direct = item.resourceId || item.id || item.entityId;
  if (direct && direct.startsWith('/')) return direct;
  const path = item.url ? absoluteUrl(item.url, baseUrl) : null;
  const m = path ? /\/access\/content(\/.+)$/.exec(path) : null;
  if (m?.[1]) {
    try {
      return decodeURIComponent(m[1]);
    } catch {
      return m[1];
    }
  }
  return null;
}

/** Sakai Resources (`/direct/content/site/{siteId}.json`) -> flat folder/file list with parent links. */
export function mapContent(raw: unknown, siteId: string, ctx: MapContext): FileNode[] {
  // Flatten nested `resourceChildren` (newer Sakai) into one list; flat listings pass through.
  const flat: unknown[] = [];
  const walk = (list: unknown[] | null | undefined, depth: number) => {
    if (!list || depth > 20) return;
    for (const it of list) {
      flat.push(it);
      const kids = (it as { resourceChildren?: unknown } | null)?.resourceChildren;
      if (Array.isArray(kids)) walk(kids, depth + 1);
    }
  };
  walk(extractCollection(raw, 'content_collection'), 0);
  const items = parseItems(contentItemSchema, flat, 'content');
  const siteRoot = `/group/${siteId}/`;
  const nodes = new Map<string, FileNode>();

  for (const item of items) {
    const rid = resourceIdOf(item, ctx.baseUrl);
    if (!rid) continue;
    if (rid === siteRoot || `${rid}/` === siteRoot) continue;

    const isFolder =
      item.type?.toLowerCase() === 'collection' ||
      /\.folder$|^folder$/i.test(item.type ?? '') ||
      item.mimeType?.toLowerCase().includes('collection') === true ||
      rid.endsWith('/');
    const mimeType = isFolder
      ? null
      : (item.mimeType ?? (item.type && item.type.includes('/') ? item.type : null));
    const name = (item.name || item.title || lastSegment(rid)).trim();
    const container = item.container || parentPath(rid);
    const size = item.size != null && item.size !== '' ? Number(item.size) : null;

    nodes.set(rid, {
      id: rid,
      courseId: siteId,
      parentId: !container || container === siteRoot ? null : container,
      name,
      kind: isFolder ? 'folder' : classifyFile(name, mimeType),
      mimeType,
      size: isFolder || size === null || Number.isNaN(size) ? null : size,
      remoteUrl: isFolder
        ? null
        : (absoluteUrl(item.url, ctx.baseUrl) ??
          `${trimSlash(ctx.baseUrl)}/access/content${encodeURI(rid)}`),
      modifiedAt: toIso(item.modifiedDate),
      source: 'resources',
    });
  }

  // Keep the tree sane: a parent we never saw (hidden/filtered) becomes a root.
  for (const n of nodes.values()) {
    if (n.parentId && !nodes.has(n.parentId)) n.parentId = null;
  }
  return [...nodes.values()];
}

export const lessonsFolderId = (siteId: string) => `lessons:${siteId}`;

/** Files attached in the Lessons tool, grouped under a virtual "Lessons" folder. */
export function mapLessons(raw: unknown, siteId: string, ctx: MapContext): FileNode[] {
  const items = parseItems(lessonItemSchema, raw, 'lessons', 'lessons_collection');
  const folderId = lessonsFolderId(siteId);
  const files = new Map<string, FileNode>();

  for (const item of items) {
    const isResource =
      item.type === 1 || item.type === '1' || String(item.type).toLowerCase() === 'resource';
    if (!isResource) continue;
    const sakaiId = item.sakaiId?.startsWith('/') ? item.sakaiId : null;
    if (!sakaiId && !item.url) continue;

    const id = sakaiId ?? `${folderId}:${item.id ?? item.url}`;
    const name = (item.name || (sakaiId ? lastSegment(sakaiId) : 'Untitled')).trim();
    const mimeType = item.contentType ?? null;
    files.set(id, {
      id,
      courseId: siteId,
      parentId: folderId,
      name,
      kind: classifyFile(name, mimeType),
      mimeType,
      size: null,
      remoteUrl:
        absoluteUrl(item.url, ctx.baseUrl) ??
        (sakaiId ? `${trimSlash(ctx.baseUrl)}/access/content${encodeURI(sakaiId)}` : null),
      modifiedAt: null,
      source: 'lessons',
    });
  }

  if (files.size === 0) return [];
  const folder: FileNode = {
    id: folderId,
    courseId: siteId,
    parentId: null,
    name: 'Lessons',
    kind: 'folder',
    mimeType: null,
    size: null,
    remoteUrl: null,
    modifiedAt: null,
    source: 'lessons',
  };
  return [folder, ...files.values()];
}

/** Merges Resources and Lessons files; duplicates (same resource id) keep the Resources entry as source 'both'. */
export function mergeFiles(resources: FileNode[], lessons: FileNode[]): FileNode[] {
  const byId = new Map(resources.map((f) => [f.id, f]));
  const lessonOnly: FileNode[] = [];
  let lessonFolder: FileNode | undefined;

  for (const l of lessons) {
    if (l.kind === 'folder') {
      lessonFolder = l;
      continue;
    }
    const existing = byId.get(l.id);
    if (existing) byId.set(l.id, { ...existing, source: 'both' });
    else lessonOnly.push(l);
  }
  const merged = [...byId.values()];
  if (lessonOnly.length > 0 && lessonFolder) merged.push(lessonFolder, ...lessonOnly);
  return merged;
}

// -------------------------------------------------------------- deadlines

const portalSiteUrl = (baseUrl: string, siteId: string) =>
  `${trimSlash(baseUrl)}/portal/site/${encodeURIComponent(siteId)}`;

function assignmentStatus(
  status: string | null | undefined,
  submitted: boolean | null | undefined,
): DeadlineStatus {
  if (submitted) return 'submitted';
  switch ((status ?? '').toUpperCase()) {
    case 'OPEN':
      return 'open';
    case 'CLOSED':
    case 'CLOSE':
      return 'closed';
    default:
      return 'unknown';
  }
}

/**
 * Newer Sakai lists the signed-in student's (or group's) submissions on the assignment. Verified on
 * IBA: `submitted` is true even for "Not Started" entries, so it means nothing on its own. A real
 * submission has `dateSubmittedEpochSeconds > 0`; a saved draft has `draft: true` and no date.
 */
function hasSubmitted(submissions: unknown[] | null | undefined): boolean | undefined {
  if (!submissions || submissions.length === 0) return undefined;
  return submissions.some((s) => {
    if (!s || typeof s !== 'object') return false;
    const o = s as Record<string, unknown>;
    const epoch = Number(o.dateSubmittedEpochSeconds);
    if (Number.isFinite(epoch) && epoch > 0) return true;
    // Older shapes without the epoch field: trust only an explicit, non-draft own submission.
    if (o.dateSubmittedEpochSeconds === undefined) {
      return o.userSubmission === true && o.draft !== true && Boolean(o.dateSubmitted);
    }
    return false;
  });
}

/**
 * Assignments from `/direct/assignment/my.json` or `/direct/assignment/site/{id}.json`.
 * Items without a due date or site are skipped (nothing to remind about).
 */
export function mapAssignments(raw: unknown, ctx: MapContext, fallbackSiteId?: string): Deadline[] {
  const items = parseItems(assignmentSchema, raw, 'assignments', 'assignment_collection');
  const out: Deadline[] = [];
  let skipped = 0;
  for (const a of items) {
    const courseId = a.context || fallbackSiteId;
    // Newer Sakai also sends pre-formatted *TimeString fields; use them if the Instant is missing.
    const dueAt = toIso(a.dueTime ?? a.dueDate ?? a.dueTimeString);
    if (!courseId || !dueAt || a.draft) {
      skipped++;
      continue;
    }
    out.push({
      id: `assignment:${a.id}`,
      courseId,
      source: 'assignment',
      title: a.title?.trim() || 'Untitled assignment',
      description: sanitizeHtml(a.instructions) || null,
      dueAt,
      openAt: toIso(a.openTime ?? a.openDate ?? a.openTimeString),
      status: assignmentStatus(
        a.status,
        hasSubmitted(a.submissions) ?? a.submitted ?? a.userSubmission,
      ),
      remoteUrl: portalSiteUrl(ctx.baseUrl, courseId),
    });
  }
  if (skipped > 0) log.info(`assignments: skipped ${skipped} without due date/site`);
  return out;
}

const QUIZ_LIKE = /\b(quiz|exam|test|midterm|final)\b/i;

/**
 * Calendar events (`/direct/calendar/site/{siteId}.json` or `/direct/calendar/my.json`); quiz/exam-like
 * events get source 'quiz'. `siteId` is only a fallback for events that don't name their site.
 *
 * Sakai also puts every assignment due date into the calendar (those events carry `assignmentId`).
 * With `skipAssignmentEvents` (use it whenever assignments are fetched too) they are dropped so the
 * same deadline isn't listed twice.
 */
export function mapCalendarEvents(
  raw: unknown,
  siteId: string,
  ctx: MapContext,
  opts: { skipAssignmentEvents?: boolean } = {},
): Deadline[] {
  const items = parseItems(calendarEventSchema, raw, 'calendar', 'calendar_collection');
  const out: Deadline[] = [];
  for (const e of items) {
    const eventId = e.eventId ?? e.id;
    const dueAt = toIso(e.firstTime ?? e.startTime);
    const course = e.siteId || siteId;
    if (!eventId || !dueAt || !course) continue;
    if (opts.skipAssignmentEvents && e.assignmentId) continue;
    const title = e.title?.trim() || 'Untitled event';
    out.push({
      id: `calendar:${course}:${eventId}`,
      courseId: course,
      source: QUIZ_LIKE.test(`${e.type ?? ''} ${title}`) ? 'quiz' : 'calendar',
      title,
      description: sanitizeHtml(e.description) || null,
      dueAt,
      openAt: null,
      status: 'unknown',
      remoteUrl: portalSiteUrl(ctx.baseUrl, course),
    });
  }
  return out;
}

// ---------------------------------------------------------- announcements

export function mapAnnouncements(raw: unknown): Announcement[] {
  const items = parseItems(announcementSchema, raw, 'announcements', 'announcement_collection');
  const out: Announcement[] = [];
  for (const a of items) {
    const id = a.announcementId ?? a.id;
    const createdAt = toIso(a.createdOn ?? a.createdDate);
    if (!id || !createdAt) continue;
    out.push({
      id,
      courseId: a.siteId || null,
      title: a.title?.trim() || 'Announcement',
      body: sanitizeHtml(a.body),
      createdAt,
    });
  }
  return out;
}
