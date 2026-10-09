/** Base URL validation and the WebView navigation allow-list. */

export type BaseUrlResult =
  { ok: true; baseUrl: string; host: string } | { ok: false; reason: string };

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '10.0.2.2']); // 10.0.2.2 = Android emulator -> host

export function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host) || host.endsWith('.localhost');
}

/**
 * Plain http to a local host is allowed in development builds, and in the special end-to-end web
 * build (EXPO_PUBLIC_ALLOW_LOCAL_HTTP=1, see scripts/e2e-build.js). Never in a normal release build.
 */
const devBuild = () =>
  (typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_ALLOW_LOCAL_HTTP === '1';

/**
 * Turns whatever the user typed into an origin like `https://lms.example.edu`.
 * HTTPS only; plain http is accepted only for local hosts, and only in development builds.
 */
export function normalizeBaseUrl(
  input: string,
  opts: { allowInsecureLocal?: boolean } = {},
): BaseUrlResult {
  const allowInsecureLocal = opts.allowInsecureLocal ?? devBuild();
  let raw = input.trim();
  if (!raw) return { ok: false, reason: 'Enter your university’s Sakai address.' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'That doesn’t look like a valid web address.' };
  }

  if (url.username || url.password) {
    return { ok: false, reason: 'Don’t include a username or password in the address.' };
  }
  const host = url.hostname.toLowerCase();
  const local = isLocalHost(host);

  if (url.protocol === 'http:') {
    if (!(allowInsecureLocal && local)) {
      return { ok: false, reason: 'Only secure https:// addresses are supported.' };
    }
  } else if (url.protocol !== 'https:') {
    return { ok: false, reason: 'Only secure https:// addresses are supported.' };
  }
  if (!local && !host.includes('.')) {
    return {
      ok: false,
      reason: 'That doesn’t look like a full web address (e.g. lms.university.edu).',
    };
  }

  return { ok: true, baseUrl: url.origin, host };
}

const PUBLIC_SECOND_LEVEL = new Set(['co', 'com', 'edu', 'ac', 'org', 'gov', 'net', 'or']);

/** Rough registrable domain (no public-suffix list): iba.edu.pk, example.edu, example.co.uk. */
export function registrableDomain(host: string): string {
  const labels = host.split('.');
  const tld = labels[labels.length - 1] ?? '';
  const second = labels[labels.length - 2] ?? '';
  const keep = tld.length === 2 && PUBLIC_SECOND_LEVEL.has(second) ? 3 : 2;
  return labels.slice(-keep).join('.');
}

/** Hosts the login WebView may navigate to: the university's own domain plus user-approved SSO hosts. */
export function isAllowedNavigation(
  url: string,
  baseUrl: string,
  extraHosts: string[] = [],
): boolean {
  if (url === 'about:blank') return true;
  let target: URL;
  let base: URL;
  try {
    target = new URL(url);
    base = new URL(baseUrl);
  } catch {
    return false;
  }
  const host = target.hostname.toLowerCase();
  const baseHost = base.hostname.toLowerCase();

  if (
    target.protocol !== 'https:' &&
    !(target.protocol === 'http:' && isLocalHost(host) && isLocalHost(baseHost))
  ) {
    return false;
  }
  if (host === baseHost || extraHosts.includes(host)) return true;
  if (isLocalHost(baseHost)) return false;
  const registrable = registrableDomain(baseHost);
  return host === registrable || host.endsWith(`.${registrable}`);
}

/** The page the WebView opens: Sakai's login entry point (redirects to SSO when configured). */
export const webLoginUrl = (baseUrl: string) => `${baseUrl}/portal/login`;

/**
 * True when the WebView has landed on a logged-in portal page (same host, under /portal, not a login
 * page). Only a hint: the caller must still confirm with the session endpoint.
 */
export function looksLoggedIn(url: string, baseUrl: string): boolean {
  try {
    const u = new URL(url);
    const b = new URL(baseUrl);
    if (u.hostname.toLowerCase() !== b.hostname.toLowerCase()) return false;
    return (
      u.pathname.startsWith('/portal') && !/\/(x?login|logout|relogin)(\/|$)/i.test(u.pathname)
    );
  } catch {
    return false;
  }
}
