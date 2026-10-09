import { createStore } from 'zustand/vanilla';

import {
  countCourses,
  finishSyncRun,
  getSetting,
  lastSuccessfulSyncAt,
  listCourses,
  markAllAnnouncementsRead,
  markCourseSynced,
  setCourseHidden,
  setSetting,
  startSyncRun,
  syncCourseDeadlines,
  syncCourseFiles,
  upsertAnnouncements,
  upsertCourses,
  type Db,
} from '@/db';
import type { DeadlineRow, FileRow } from '@/db/schema';
import type { Deadline, DeadlineSource } from '@/domain';
import { log } from '@/lib/logger';
import { mapPool } from '@/lib/pool';
import { AuthExpiredError, NetworkError } from '@/sakai/errors';
import type { SakaiProvider } from '@/sakai/provider';

export type SyncReason = 'signIn' | 'launch' | 'foreground' | 'manual' | 'background';
export type SyncPhase = 'idle' | 'courses' | 'deadlines' | 'files' | 'announcements';
export type SyncErrorKind = 'auth' | 'network' | 'other';

export interface SyncOutcome {
  status: 'success' | 'partial' | 'failed';
  /** Safe to show; never contains server data. */
  error: string | null;
  errorKind: SyncErrorKind | null;
  counts: { courses: number; deadlines: number; files: number; announcements: number };
  /** Titles of courses whose files could not be fetched. */
  failedCourses: string[];
  finishedAt: string;
}

export interface SyncState {
  running: boolean;
  phase: SyncPhase;
  /** Progress within the current phase (files: courses done / total). */
  done: number;
  total: number;
  /** e.g. the course being fetched. */
  label: string | null;
  last: SyncOutcome | null;
  /** Bumped whenever synced data changed, so queries can refetch. */
  dataVersion: number;
}

export interface SyncChanges {
  /** Deadlines deleted because they vanished from Sakai (their reminders must be cancelled). */
  removedDeadlines: DeadlineRow[];
  /** Files deleted from Sakai (their local downloads can be removed). */
  removedFiles: FileRow[];
}

export interface SyncDeps {
  db: Db;
  /** The signed-in provider, or null when signed out. */
  getProvider: () => SakaiProvider | null;
  /** Demo mode: syncing re-seeds the fixtures instead of calling a server. */
  isDemo: () => boolean;
  reseedDemo: () => void;
  /** Phase 7 hooks reminders in here; downloads cleanup in Phase 6. */
  onChanges?: (changes: SyncChanges) => void | Promise<void>;
  now?: () => Date;
}

export interface SyncOptions {
  reason: SyncReason;
  /** Also refresh files of older-term courses (first sync, or user asked for everything). */
  full?: boolean;
}

const SEASONS: Record<string, number> = { winter: 0, spring: 1, summer: 2, fall: 3 };

/** Up to this many visible courses, deadlines are fetched per course instead of user-wide. */
const PER_COURSE_LIMIT = 12;

/** "Fall 2026" -> sortable number; unknown formats -> null. */
export function termRank(term: string | null): number | null {
  const m = term ? /\b(winter|spring|summer|fall)\s+(\d{4})\b/i.exec(term) : null;
  if (!m?.[1] || !m[2]) return null;
  return Number(m[2]) * 10 + SEASONS[m[1].toLowerCase()]!;
}

function describeError(e: unknown): { kind: SyncErrorKind; message: string } {
  if (e instanceof AuthExpiredError) {
    return { kind: 'auth', message: 'Your Sakai session expired. Sign in again to sync.' };
  }
  if (e instanceof NetworkError) return { kind: 'network', message: e.message };
  return { kind: 'other', message: 'Sync failed. Your saved data is still available.' };
}

const INITIAL: SyncState = {
  running: false,
  phase: 'idle',
  done: 0,
  total: 0,
  label: null,
  last: null,
  dataVersion: 0,
};

/**
 * Pulls everything from Sakai into SQLite: courses, then deadlines (two user-wide requests when the
 * server supports them), then file listings per course, then announcements. Each step reconciles
 * (insert / update / delete what vanished) through the repositories, which keep local state such as
 * downloads, "done" flags and colours.
 *
 * Incremental by default: files of courses from older terms are only refreshed on a full sync or if
 * they were never synced, since past semesters rarely change. A failure in one course's files makes
 * the run "partial" but never stops the others; an expired session or no network stops the run.
 */
export function createSyncEngine(deps: SyncDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const store = createStore<SyncState>(() => INITIAL);
  const set = (patch: Partial<SyncState>) => store.setState(patch);
  let inFlight: Promise<SyncOutcome> | null = null;

  const bump = () => set({ dataVersion: store.getState().dataVersion + 1 });

  async function execute(opts: SyncOptions): Promise<SyncOutcome> {
    const counts = { courses: 0, deadlines: 0, files: 0, announcements: 0 };
    const failedCourses: string[] = [];
    const changes: SyncChanges = { removedDeadlines: [], removedFiles: [] };

    if (deps.isDemo()) {
      deps.reseedDemo();
      bump();
      return {
        status: 'success',
        error: null,
        errorKind: null,
        counts: { ...counts, courses: countCourses(db) },
        failedCourses,
        finishedAt: now().toISOString(),
      };
    }

    const provider = deps.getProvider();
    if (!provider) {
      return {
        status: 'failed',
        error: 'Not signed in.',
        errorKind: 'auth',
        counts,
        failedCourses,
        finishedAt: now().toISOString(),
      };
    }

    const startedAt = now().toISOString();
    const runId = startSyncRun(db, startedAt);
    let partial = false;

    try {
      // 1. Courses. An empty answer never wipes existing courses (it is more likely a server hiccup).
      set({ phase: 'courses', done: 0, total: 0, label: null });
      const incoming = await provider.listCourses();
      upsertCourses(db, incoming, { removeMissing: incoming.length > 0 });
      let all = listCourses(db, { includeHidden: true });
      counts.courses = all.length;
      const known = new Set(all.map((c) => c.id));

      const ranks = all.map((c) => termRank(c.term)).filter((r): r is number => r !== null);
      const current = ranks.length ? Math.max(...ranks) : null;

      // When a new term shows up (or on the first sync), hide courses from earlier terms once. The
      // user can unhide any of them; that choice sticks until the next term starts.
      if (current !== null) {
        const currentTerm = all.find((c) => termRank(c.term) === current)?.term ?? null;
        if (currentTerm && getSetting(db, 'currentTerm') !== currentTerm) {
          for (const c of all) {
            const r = termRank(c.term);
            if (r !== null && r < current && !c.isHidden) setCourseHidden(db, c.id, true);
          }
          setSetting(db, 'currentTerm', currentTerm);
          all = listCourses(db, { includeHidden: true });
        }
      }
      bump();

      // Which courses get their files refreshed this time.
      const fileTargets = all.filter(
        (c) =>
          !c.isHidden &&
          (opts.full ||
            c.lastSyncedAt === null ||
            current === null ||
            termRank(c.term) === null ||
            termRank(c.term) === current),
      );

      // 2. Deadlines.
      set({ phase: 'deadlines', done: 0, total: 0, label: null });
      const applyDeadlines = (
        courseId: string,
        list: Deadline[],
        sources: Exclude<DeadlineSource, 'manual'>[],
      ) => {
        if (sources.length === 0) return;
        const r = syncCourseDeadlines(db, courseId, list, sources);
        counts.deadlines += list.length;
        changes.removedDeadlines.push(...r.removed);
      };

      // Prefer asking only the visible (current-term) courses: `assignment/my` returns every past
      // term too (on IBA ~900 KB). With many visible courses the single user-wide call is cheaper.
      const visible = all.filter((c) => !c.isHidden);
      let deadlinesDone = false;
      if (
        provider.supportsSiteAssignments &&
        visible.length > 0 &&
        visible.length <= PER_COURSE_LIMIT
      ) {
        const cal = await provider.fetchCalendarWindow(now());
        if (!cal) partial = true;
        set({ total: visible.length });
        let n = 0;
        let failed = 0;
        const results = await mapPool(visible, 2, async (c) => {
          const assignments = await provider.fetchSiteAssignments(c.id);
          if (!assignments) failed++;
          set({ done: ++n, label: c.title });
          return { c, assignments };
        });
        // If the per-course endpoint fails everywhere, it is probably unsupported: use the bulk path.
        if (failed < visible.length) {
          for (const { c, assignments } of results) {
            const sources: Exclude<DeadlineSource, 'manual'>[] = [];
            const list: Deadline[] = [];
            if (assignments) {
              sources.push('assignment');
              list.push(...assignments);
            }
            if (cal) {
              sources.push('calendar', 'quiz');
              const events = assignments ? cal.withoutMirrors : cal.all;
              list.push(...events.filter((d) => d.courseId === c.id));
            }
            applyDeadlines(c.id, list, sources);
          }
          if (failed > 0) partial = true;
          deadlinesDone = true;
        }
      }

      if (deadlinesDone) {
        // Handled per course above.
      } else if (provider.supportsBulkDeadlines) {
        const { deadlines, sources } = await provider.fetchAllDeadlines(now());
        if (!sources.includes('assignment')) partial = true;
        const byCourse = new Map<string, Deadline[]>();
        let orphans = 0;
        for (const d of deadlines) {
          if (!d.courseId || !known.has(d.courseId)) {
            orphans++;
            continue;
          }
          byCourse.set(d.courseId, [...(byCourse.get(d.courseId) ?? []), d]);
        }
        if (orphans) log.info(`sync: ${orphans} deadlines belong to sites that are not courses`);
        for (const c of all) applyDeadlines(c.id, byCourse.get(c.id) ?? [], sources);
      } else {
        set({ total: fileTargets.length });
        await mapPool(fileTargets, 2, async (c, i) => {
          const { deadlines, sources } = await provider.fetchCourseDeadlines(c.id);
          if (sources.length === 0) partial = true;
          applyDeadlines(c.id, deadlines, sources);
          set({ done: i + 1, label: c.title });
        });
      }
      bump();

      // 3. File listings (metadata only; downloads are on demand).
      set({ phase: 'files', done: 0, total: fileTargets.length, label: null });
      let done = 0;
      await mapPool(fileTargets, 2, async (c) => {
        set({ label: c.title });
        try {
          const list = await provider.listFiles(c.id);
          const r = syncCourseFiles(db, c.id, list, { markNew: c.lastSyncedAt !== null });
          markCourseSynced(db, c.id, startedAt);
          counts.files += list.length;
          changes.removedFiles.push(...r.removed);
        } catch (e) {
          if (e instanceof AuthExpiredError || e instanceof NetworkError) throw e;
          partial = true;
          failedCourses.push(c.title);
          log.warn('sync: files failed for a course', { reason: (e as Error).name });
        }
        set({ done: ++done });
      });
      bump();

      // 4. Announcements (nice to have: a failure only makes the run partial).
      set({ phase: 'announcements', done: 0, total: 0, label: null });
      try {
        const list = await provider.listAnnouncements();
        upsertAnnouncements(db, list);
        counts.announcements = list.length;
        // The first sync brings weeks of backlog; only announcements after it count as unread.
        if (!getSetting(db, 'announcementsBaseline')) {
          markAllAnnouncementsRead(db);
          setSetting(db, 'announcementsBaseline', now().toISOString());
        }
      } catch (e) {
        if (e instanceof AuthExpiredError || e instanceof NetworkError) throw e;
        partial = true;
      }
      bump();

      try {
        await deps.onChanges?.(changes);
      } catch (e) {
        log.warn('sync: change handler failed', { reason: (e as Error).name });
      }

      const finishedAt = now().toISOString();
      const status = partial ? 'partial' : 'success';
      const error = failedCourses.length
        ? `Couldn't refresh files for ${failedCourses.length} course${failedCourses.length > 1 ? 's' : ''}.`
        : partial
          ? 'Some information could not be refreshed.'
          : null;
      finishSyncRun(db, runId, finishedAt, status, error);
      bump(); // after the run is recorded, so "Synced just now" is visible to the refetch
      return { status, error, errorKind: null, counts, failedCourses, finishedAt };
    } catch (e) {
      const { kind, message } = describeError(e);
      const finishedAt = now().toISOString();
      finishSyncRun(db, runId, finishedAt, 'failed', message);
      log.warn('sync failed', { reason: (e as Error).name, kind, trigger: opts.reason });
      bump();
      return {
        status: 'failed',
        error: message,
        errorKind: kind,
        counts,
        failedCourses,
        finishedAt,
      };
    }
  }

  return {
    store,
    getState: () => store.getState(),

    /** Starts a sync, or joins the one already running. Never throws. */
    run(opts: SyncOptions): Promise<SyncOutcome> {
      inFlight ??= (async () => {
        set({ running: true, phase: 'idle', done: 0, total: 0, label: null });
        try {
          const outcome = await execute(opts);
          set({ last: outcome });
          return outcome;
        } finally {
          set({ running: false, phase: 'idle', done: 0, total: 0, label: null });
          inFlight = null;
        }
      })();
      return inFlight;
    },

    /** When the last good sync is older than `maxAgeMs` (or there was none). */
    isStale(maxAgeMs: number): boolean {
      const last = lastSuccessfulSyncAt(db);
      return !last || now().getTime() - Date.parse(last) > maxAgeMs;
    },

    /** No successful sync ever: the first one should be a full sync. */
    neverSynced: () => lastSuccessfulSyncAt(db) === null,
  };
}

export type SyncEngine = ReturnType<typeof createSyncEngine>;
