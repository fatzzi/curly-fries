import type { SakaiClient } from './client';
import { isHtmlResponse } from './client';
import { paths } from './endpoints/paths';
import { NetworkError } from './errors';
import { mapSites } from './mappers';
import { extractCollection } from './schemas';

export type Capability =
  | 'session'
  | 'user'
  | 'sites'
  | 'content'
  | 'assignmentsMy'
  | 'assignmentsSite'
  | 'calendarSite'
  | 'calendarMy'
  | 'announcements'
  | 'lessons'
  | 'describe';

export type Capabilities = Record<Capability, boolean>;

export type ProbeKind = 'json' | 'html' | 'http-error' | 'network' | 'skipped';

export interface ProbeResult {
  id: Capability;
  label: string;
  path: string | null;
  ok: boolean;
  status: number | null;
  kind: ProbeKind;
  /** Items in the response's collection, when it has one. */
  itemCount: number | null;
  ms: number | null;
  note?: string;
}

export interface CapabilityReport {
  probedAt: string;
  /** The course site used for per-site endpoints. */
  siteId: string | null;
  results: ProbeResult[];
}

export const capabilitiesFrom = (report: CapabilityReport): Partial<Capabilities> =>
  Object.fromEntries(
    report.results.filter((r) => r.kind !== 'skipped').map((r) => [r.id, r.ok]),
  ) as Partial<Capabilities>;

/**
 * Records which endpoints actually work on this instance so features can degrade gracefully, and so
 * the debug screen can show what to check against `/direct/describe`.
 */
export async function runProbe(
  client: SakaiClient,
  now: Date = new Date(),
): Promise<CapabilityReport> {
  const results: ProbeResult[] = [];
  let siteId: string | null = null;
  let loggedOut = false;

  const skipped = (id: Capability, label: string, note: string): ProbeResult => ({
    id,
    label,
    path: null,
    ok: false,
    status: null,
    kind: 'skipped',
    itemCount: null,
    ms: null,
    note,
  });

  async function probe(
    id: Capability,
    label: string,
    path: string,
    opts: { anyText?: boolean } = {},
  ) {
    if (loggedOut) {
      results.push(skipped(id, label, 'Not signed in'));
      return null;
    }
    let result: ProbeResult;
    let json: unknown = null;
    try {
      const res = await client.getRaw(path);
      const base = {
        id,
        label,
        path,
        status: res.status,
        ms: res.ms,
        itemCount: null as number | null,
      };
      if (res.status === 401 || res.status === 403) {
        loggedOut = true;
        result = {
          ...base,
          ok: false,
          kind: 'http-error',
          note: 'Not authorised: session may have expired',
        };
      } else if (res.status < 200 || res.status >= 300) {
        result = { ...base, ok: false, kind: 'http-error' };
      } else if (opts.anyText) {
        result = { ...base, ok: true, kind: isHtmlResponse(res) ? 'html' : 'json' };
      } else if (isHtmlResponse(res)) {
        if (id !== 'describe') loggedOut = true; // HTML instead of JSON = logged out
        result = { ...base, ok: false, kind: 'html', note: 'HTML instead of JSON (logged out?)' };
      } else {
        try {
          json = JSON.parse(res.text);
          result = {
            ...base,
            ok: true,
            kind: 'json',
            itemCount: extractCollection(json)?.length ?? null,
          };
        } catch {
          result = { ...base, ok: false, kind: 'http-error', note: 'Not valid JSON' };
        }
      }
    } catch (e) {
      result = {
        id,
        label,
        path,
        ok: false,
        status: null,
        kind: 'network',
        itemCount: null,
        ms: null,
        note: e instanceof NetworkError ? e.message : 'Request failed',
      };
    }
    results.push(result);
    return result.ok ? json : null;
  }

  await probe('session', 'Current session', paths.sessionCurrent);
  await probe('user', 'Current user', paths.userCurrent);
  const sites = await probe('sites', 'Sites', paths.sites);
  siteId = sites ? (mapSites(sites)[0]?.id ?? null) : null;

  const perSite: [Capability, string, (id: string) => string][] = [
    ['content', 'Files (Resources)', paths.content],
    ['assignmentsSite', 'Assignments (site)', paths.assignmentsSite],
    ['calendarSite', 'Calendar (site)', paths.calendarSite],
    ['lessons', 'Files (Lessons)', paths.lessons],
  ];

  await probe('assignmentsMy', 'Assignments (mine)', paths.assignmentsMy);
  await probe('calendarMy', 'Calendar (mine)', paths.calendarMy);
  for (const [id, label, path] of perSite) {
    if (siteId) await probe(id, label, path(siteId));
    else results.push(skipped(id, label, 'No course site to test with'));
  }
  await probe('announcements', 'Announcements', paths.announcements);
  await probe('describe', 'API description (/direct/describe)', paths.describe, { anyText: true });

  return { probedAt: now.toISOString(), siteId, results };
}
