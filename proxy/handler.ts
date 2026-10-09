import { parseSetCookie } from '../src/sakai/cookies';

/**
 * Pass-through proxy for the web build (runs as a Cloudflare Worker you deploy yourself).
 *
 * Browsers cannot call a Sakai server directly (no CORS headers, cookies are HttpOnly and cross-site),
 * so the web app calls `/proxy/<sakai path>` on its own origin and this handler forwards the request.
 *
 * Design rules:
 *  - Only the Sakai origins you list in ALLOWED_ORIGINS can be reached (never an open proxy), and only
 *    a few Sakai path prefixes.
 *  - Stateless: Sakai's cookies are handed to the browser in `X-Sakai-Set-Cookie` and come back in
 *    `X-Sakai-Cookie`; the real `Set-Cookie` is never forwarded to the browser.
 *  - Never logs headers, bodies, credentials or cookies.
 */

export interface ProxyEnv {
  /** Comma-separated Sakai origins, e.g. "https://lms.iba.edu.pk". Empty = nothing is reachable. */
  ALLOWED_ORIGINS?: string;
  /** "1" lets http://localhost style origins through (local development only). */
  ALLOW_INSECURE_LOCAL?: string;
}

const PREFIX = '/proxy';
const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST']);
const ALLOWED_PATHS = ['/direct/', '/portal/', '/access/'];
const UPSTREAM_TIMEOUT_MS = 25_000;
const MAX_REDIRECTS = 8;
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|10\.0\.2\.2)$/;

function json(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
  });
}

function allowedOrigins(env: ProxyEnv): Set<string> {
  const out = new Set<string>();
  for (const raw of (env.ALLOWED_ORIGINS ?? '').split(',')) {
    try {
      if (raw.trim()) out.add(new URL(raw.trim()).origin);
    } catch {
      /* ignore malformed entries */
    }
  }
  return out;
}

/** Same-site check: browsers always send Sec-Fetch-Site; reject anything not from our own origin. */
function isSameOriginRequest(request: Request, self: URL): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  // No fetch metadata (non-browser client or very old browser): fall back to the Origin header.
  const origin = request.headers.get('origin');
  return origin === null || origin === self.origin;
}

/** Turns upstream Set-Cookie lines into `name=value` strings (an empty value means "delete"). */
function collectCookies(res: Response): string[] {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  const lines = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  const out: string[] = [];
  for (const line of lines) {
    const c = parseSetCookie(line);
    if (!c) continue;
    const expired = c.expires !== undefined && Date.parse(c.expires) <= Date.now();
    out.push(`${c.name}=${expired ? '' : c.value}`);
  }
  return out;
}

export async function handleProxy(
  request: Request,
  env: ProxyEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const self = new URL(request.url);
  if (!self.pathname.startsWith(`${PREFIX}/`)) return json(404, { error: 'not_found' });

  if (!ALLOWED_METHODS.has(request.method)) return json(405, { error: 'method_not_allowed' });
  if (!isSameOriginRequest(request, self)) return json(403, { error: 'forbidden_origin' });

  // Which Sakai server?
  let origin: URL;
  try {
    origin = new URL(request.headers.get('x-sakai-origin') ?? '');
  } catch {
    return json(400, { error: 'missing_sakai_origin' });
  }
  const insecureOk = env.ALLOW_INSECURE_LOCAL === '1' && LOCAL.test(origin.hostname);
  if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && insecureOk)) {
    return json(403, { error: 'https_required' });
  }
  if (!allowedOrigins(env).has(origin.origin)) return json(403, { error: 'origin_not_allowed' });

  const path = self.pathname.slice(PREFIX.length); // keeps the leading "/"
  if (!ALLOWED_PATHS.some((p) => path.startsWith(p)))
    return json(403, { error: 'path_not_allowed' });
  const target = `${origin.origin}${path}${self.search}`;

  // Forward only what Sakai needs. Browser identity headers (Origin, Referer, Cookie) are not passed on.
  const baseHeaders = new Headers();
  // The browser's User-Agent is passed on: Sakai records it when it starts a logged-in session.
  for (const name of ['accept', 'accept-language', 'content-type', 'user-agent']) {
    const v = request.headers.get(name);
    if (v) baseHeaders.set(name, v);
  }
  // A form POST from a browser carries Sakai's own Origin/Referer (as if typed on Sakai's login page).
  if (request.method === 'POST') {
    baseHeaders.set('origin', origin.origin);
    baseHeaders.set('referer', `${origin.origin}/portal/xlogin`);
  }

  // Redirects are followed here, by hand, so cookies set on intermediate hops (Sakai's login does this)
  // are not lost, and so a redirect to another site can be refused. The cookie jar travels with us.
  const cookies = new Map<string, string>();
  for (const pair of (request.headers.get('x-sakai-cookie') ?? '').split(/;\s*/)) {
    const eq = pair.indexOf('=');
    if (eq > 0) cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  const setCookies: string[] = [];
  const trace: string[] = [];

  let method = request.method;
  let body: ArrayBuffer | undefined =
    request.method === 'POST' ? await request.arrayBuffer() : undefined;
  let url = target;
  let upstream: Response | null = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const headers = new Headers(baseHeaders);
    if (cookies.size) headers.set('cookie', [...cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    if (!body) headers.delete('content-type');

    try {
      upstream = await fetchImpl(url, {
        method,
        headers,
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch {
      return json(502, { error: 'upstream_unreachable' });
    }

    const hopCookies = collectCookies(upstream);
    // Secret-free trace for diagnosing sign-in problems: method, path, status, cookie NAMES only.
    trace.push(
      `${method} ${new URL(url).pathname} ${upstream.status} sent[${[...cookies.keys()].join(',')}] set[${hopCookies.map((l) => l.slice(0, l.indexOf('=')) + (l.endsWith('=') ? '(del)' : '')).join(',')}]`,
    );
    for (const line of hopCookies) {
      setCookies.push(line);
      const eq = line.indexOf('=');
      const name = line.slice(0, eq);
      const value = line.slice(eq + 1);
      if (value === '') cookies.delete(name);
      else cookies.set(name, value);
    }

    const location = upstream.headers.get('location');
    if (!REDIRECT_STATUS.has(upstream.status) || !location) break;

    let next: URL;
    try {
      next = new URL(location, url);
    } catch {
      return json(502, { error: 'bad_redirect' });
    }
    // A redirect to another site (e.g. an SSO provider) is not proxied; report where it went instead.
    if (next.origin !== origin.origin) {
      return json(502, { error: 'redirected_off_origin' }, { 'x-sakai-final-url': next.href });
    }
    // Browsers turn POST into GET for 301/302/303.
    if (
      upstream.status === 303 ||
      ((upstream.status === 301 || upstream.status === 302) && method === 'POST')
    ) {
      method = 'GET';
      body = undefined;
    }
    url = next.href;
    await upstream.body?.cancel();
    upstream = null;
  }
  if (!upstream) return json(502, { error: 'too_many_redirects' });

  // If the runtime reports a different final origin anyway, treat it the same way.
  const finalUrl = upstream.url && upstream.url !== '' ? upstream.url : url;
  try {
    if (new URL(finalUrl).origin !== origin.origin) {
      return json(502, { error: 'redirected_off_origin' }, { 'x-sakai-final-url': finalUrl });
    }
  } catch {
    /* keep going with the requested origin */
  }

  const out = new Headers({
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-sakai-final-url': finalUrl,
    'x-sakai-set-cookie': JSON.stringify(setCookies),
    'x-sakai-trace': trace.join(' > '),
  });
  // No content-length: the runtime may have decompressed the body, so a stale length would corrupt it.
  for (const name of ['content-type', 'content-disposition', 'last-modified']) {
    const v = upstream.headers.get(name);
    if (v) out.set(name, v);
  }
  const retryAfter = upstream.headers.get('retry-after');
  if (retryAfter) out.set('retry-after', retryAfter);

  // Streamed through: large PDFs never sit in memory.
  return new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers: out,
  });
}
