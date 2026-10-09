import { log } from '@/lib/logger';

import type { CookieJar } from './cookies';
import {
  AuthExpiredError,
  CancelledError,
  DirectLoginUnavailableError,
  HttpError,
  InvalidCredentialsError,
  NetworkError,
  ParseError,
  SakaiError,
  SessionNotRecognizedError,
  TimeoutError,
} from './errors';
import { paths } from './endpoints/paths';
import { parseLoginForm } from './loginForm';
import { sessionHasUser } from './mappers';

export interface RawResponse {
  status: number;
  contentType: string;
  text: string;
  ms: number;
  /** Final URL after redirects (when the runtime reports it). */
  url: string;
  retryAfterMs: number | null;
  /** Proxy-only: secret-free hop trace (paths, statuses, cookie names). */
  trace?: string;
}

export interface ClientOptions {
  /** The Sakai server (identity of the session), e.g. https://lms.iba.edu.pk */
  baseUrl: string;
  /**
   * Where requests are actually sent when Sakai can't be reached directly (the web build goes through
   * the Cloudflare Worker at `${location.origin}/proxy`). The real server is named in `X-Sakai-Origin`.
   */
  fetchBase?: string;
  jar: CookieJar;
  fetch?: typeof fetch;
  /** Per-request timeout. Generous: some Sakai servers are slow. */
  timeoutMs?: number;
  /** Concurrent requests (be polite: ~2). */
  maxConcurrent?: number;
  /** Minimum gap between request starts. */
  minGapMs?: number;
  maxRetries?: number;
  retryBaseMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Called when the session expires mid-request. Return true after a successful silent re-login. */
  reauth?: () => Promise<boolean>;
}

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const isHtmlResponse = (r: Pick<RawResponse, 'contentType' | 'text'>) =>
  r.contentType.toLowerCase().includes('html') || /^\s*</.test(r.text);

/**
 * HTTP client for one Sakai instance: cookies, timeouts, polite concurrency, retries with backoff on
 * 429/5xx, and session-expiry detection (401/403 or HTML where JSON was expected), with optional
 * silent re-login and a single retry. Never logs cookies, passwords or response bodies.
 */
export class SakaiClient {
  readonly baseUrl: string;
  private readonly fetchBase: string | null;
  private readonly jar: CookieJar;
  private readonly doFetch: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxConcurrent: number;
  private readonly minGapMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private reauth?: () => Promise<boolean>;

  private active = 0;
  private waiters: (() => void)[] = [];
  private lastStart = 0;
  private reauthInFlight: Promise<boolean> | null = null;

  constructor(opts: ClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.fetchBase = opts.fetchBase ? opts.fetchBase.replace(/\/+$/, '') : null;
    this.jar = opts.jar;
    this.doFetch = opts.fetch ?? ((...args) => fetch(...args));
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.maxConcurrent = opts.maxConcurrent ?? 2;
    this.minGapMs = opts.minGapMs ?? 100;
    this.maxRetries = opts.maxRetries ?? 3;
    this.retryBaseMs = opts.retryBaseMs ?? 500;
    this.sleep = opts.sleep ?? defaultSleep;
    this.reauth = opts.reauth;
  }

  setReauth(fn: (() => Promise<boolean>) | undefined) {
    this.reauth = fn;
  }

  /**
   * Resolves a path (or an absolute URL from Sakai data) against the base URL. URLs on another origin
   * are refused so session cookies can never be sent to a different host.
   */
  absoluteUrl(path: string) {
    if (!/^https?:\/\//i.test(path))
      return `${this.baseUrl}${path.startsWith('/') ? '' : '/'}${path}`;
    if (new URL(path).origin !== new URL(this.baseUrl).origin) {
      throw new SakaiError('Refusing to send the session to a different server.', 'cross_origin');
    }
    return path;
  }

  /** Cookie header for downloads that bypass `fetch`. */
  cookieHeader() {
    return this.jar.downloadHeader();
  }

  // ------------------------------------------------------------ queueing

  private async acquire() {
    if (this.active >= this.maxConcurrent) await new Promise<void>((r) => this.waiters.push(r));
    this.active++;
    const wait = this.lastStart + this.minGapMs - Date.now();
    this.lastStart = Math.max(Date.now(), this.lastStart + this.minGapMs);
    if (wait > 0) await this.sleep(wait);
  }

  private release() {
    this.active--;
    this.waiters.shift()?.();
  }

  // ------------------------------------------------------------ requests

  /** One HTTP exchange with timeout; no auth interpretation. Throws NetworkError/TimeoutError only. */
  private async attempt(path: string, init: RequestInit): Promise<RawResponse> {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers = new Headers(init.headers);
      headers.set('Accept', headers.get('Accept') ?? 'application/json, text/html;q=0.5');
      await this.jar.attach(headers);

      const url = this.absoluteUrl(path);
      let target = url;
      if (this.fetchBase) {
        // Through the proxy: keep the Sakai path, name the real server in a header.
        const u = new URL(url);
        target = `${this.fetchBase}${u.pathname}${u.search}`;
        headers.set('X-Sakai-Origin', this.baseUrl);
      }
      const res = await this.doFetch(target, { ...init, headers, signal: controller.signal });
      this.jar.capture(res);
      const text = await res.text();
      const retryAfter = Number(res.headers.get('retry-after'));
      return {
        status: res.status,
        contentType: res.headers.get('content-type') ?? '',
        text,
        ms: Date.now() - started,
        // The proxy reports where redirects ended up; otherwise the runtime's own URL.
        url: res.headers.get('x-sakai-final-url') || (this.fetchBase ? url : res.url || url),
        // Honour Retry-After (seconds), capped so a bad value can't stall a sync.
        retryAfterMs: retryAfter > 0 ? Math.min(retryAfter, 30) * 1000 : null,
        trace: res.headers.get('x-sakai-trace') ?? undefined,
      };
    } catch (e) {
      if (controller.signal.aborted) throw new TimeoutError();
      if (e instanceof SakaiError) throw e;
      throw new NetworkError();
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Raw request with queueing and retries (GET only retries). Does not interpret auth or status:
   * used by the probe and debug screen, and as the base for `getJson`.
   */
  async request(path: string, init: RequestInit = {}): Promise<RawResponse> {
    const retryable = (init.method ?? 'GET').toUpperCase() === 'GET';
    await this.acquire();
    try {
      for (let n = 0; ; n++) {
        let res: RawResponse | null = null;
        try {
          res = await this.attempt(path, init);
        } catch (e) {
          if (!(e instanceof NetworkError) || !retryable || n >= this.maxRetries) throw e;
        }
        if (res && !(retryable && RETRY_STATUS.has(res.status) && n < this.maxRetries)) return res;

        const delay = res?.retryAfterMs ?? this.retryBaseMs * 2 ** n * (0.75 + Math.random() * 0.5);
        log.debug('retrying request', { attempt: n + 1, status: res?.status ?? 'network' });
        await this.sleep(delay);
      }
    } finally {
      this.release();
    }
  }

  async getRaw(path: string): Promise<RawResponse> {
    return this.request(path);
  }

  /**
   * GET a JSON endpoint. 401/403 or an HTML body means the session expired: attempts a silent
   * re-login once (if configured), then retries; otherwise throws AuthExpiredError.
   */
  async getJson(path: string): Promise<unknown> {
    const run = async () => {
      const res = await this.request(path);
      if (res.status === 401 || res.status === 403 || isHtmlResponse(res)) {
        return { expired: true as const };
      }
      if (res.status < 200 || res.status >= 300) throw new HttpError(res.status);
      try {
        return { expired: false as const, json: JSON.parse(res.text) as unknown };
      } catch {
        throw new ParseError();
      }
    };

    let out = await run();
    if (out.expired) {
      const recovered = await this.tryReauth();
      if (recovered) out = await run();
      if (out.expired) throw new AuthExpiredError();
    }
    return out.json;
  }

  /**
   * Downloads a file (e.g. `/access/content/...`) with the session, through the proxy on the web.
   * A login page instead of the file means the session expired: re-login once, then retry. Large files
   * get a long timeout; `signal` cancels (throws CancelledError).
   */
  async download(
    url: string,
    opts: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<{ data: ArrayBuffer; contentType: string }> {
    const once = async (): Promise<{ data: ArrayBuffer; contentType: string } | 'expired'> => {
      await this.acquire();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 180_000);
      const onAbort = () => controller.abort();
      opts.signal?.addEventListener('abort', onAbort);
      try {
        // Cancelled while waiting for a free request slot.
        if (opts.signal?.aborted) throw new CancelledError();
        const headers = new Headers({ Accept: '*/*' });
        await this.jar.attach(headers);
        const abs = this.absoluteUrl(url);
        let target = abs;
        if (this.fetchBase) {
          const u = new URL(abs);
          target = `${this.fetchBase}${u.pathname}${u.search}`;
          headers.set('X-Sakai-Origin', this.baseUrl);
        }
        if (controller.signal.aborted) throw new CancelledError();
        const res = await this.doFetch(target, { headers, signal: controller.signal });
        this.jar.capture(res);
        const contentType = res.headers.get('content-type') ?? '';
        // Sakai answers an expired session with its login page (HTML), unless an HTML file was asked for.
        const htmlExpected = /\.html?(\?|$)/i.test(new URL(abs).pathname);
        if (
          res.status === 401 ||
          res.status === 403 ||
          (contentType.includes('text/html') && !htmlExpected)
        ) {
          await res.body?.cancel();
          return 'expired';
        }
        if (!res.ok) throw new HttpError(res.status);
        return { data: await res.arrayBuffer(), contentType };
      } catch (e) {
        if (opts.signal?.aborted) throw new CancelledError();
        if (controller.signal.aborted) throw new TimeoutError();
        if (e instanceof SakaiError) throw e;
        throw new NetworkError();
      } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onAbort);
        this.release();
      }
    };

    let out = await once();
    if (out === 'expired' && (await this.tryReauth())) out = await once();
    if (out === 'expired') throw new AuthExpiredError();
    return out;
  }

  private tryReauth(): Promise<boolean> {
    const fn = this.reauth;
    if (!fn) return Promise.resolve(false);
    // Single-flight: concurrent expired requests share one re-login.
    this.reauthInFlight ??= fn()
      .catch(() => false)
      .finally(() => {
        this.reauthInFlight = null;
      });
    return this.reauthInFlight;
  }

  // ---------------------------------------------------------------- auth

  /** Is there a logged-in session right now? Never throws on expiry; only on network trouble. */
  async checkSession(): Promise<boolean> {
    return (await this.sessionState()).ok;
  }

  /** Like checkSession, plus a short secret-free reason (used to explain failed sign-ins). */
  private async sessionState(): Promise<{ ok: boolean; why: string; trace?: string }> {
    const res = await this.request(paths.sessionCurrent);
    const trace = res.trace;
    if (res.status === 401 || res.status === 403)
      return { ok: false, why: `session HTTP ${res.status}`, trace };
    if (isHtmlResponse(res)) return { ok: false, why: 'session returned a web page', trace };
    if (res.status < 200 || res.status >= 300) throw new HttpError(res.status);
    let ok = false;
    try {
      ok = sessionHasUser(JSON.parse(res.text));
    } catch {
      return { ok: false, why: 'session was not JSON', trace };
    }
    if (ok) return { ok, why: 'signed in', trace };

    // Some servers (IBA) don't report the user in the session entity even when signed in;
    // `/direct/user/current` does (anonymous gets an empty id).
    const user = await this.request(paths.userCurrent);
    if (user.status >= 200 && user.status < 300 && !isHtmlResponse(user)) {
      try {
        const j = JSON.parse(user.text) as { id?: unknown; eid?: unknown };
        if ((typeof j.id === 'string' && j.id) || (typeof j.eid === 'string' && j.eid))
          return { ok: true, why: 'signed in (user)', trace };
      } catch {
        /* fall through */
      }
    }
    return {
      ok: false,
      why: `session has no user; user/current HTTP ${user.status} without id`,
      trace: `${trace ?? ''} | ${user.trace ?? ''}`,
    };
  }

  /**
   * Strategy A: username/password sign-in. Tries the portal login form first (what a browser does:
   * it works on every Sakai that has a local login page, including IBA), then falls back to
   * `POST /direct/session`. Throws DirectLoginUnavailableError if neither exists (SSO-only servers).
   */
  async login(username: string, password: string): Promise<void> {
    try {
      await this.loginWithForm(username, password);
      return;
    } catch (e) {
      if (!(e instanceof DirectLoginUnavailableError)) throw e;
    }
    await this.loginWithDirectSession(username, password);
  }

  /** GET the login page, then POST its form (fields, action and hidden values taken from the page). */
  private async loginWithForm(username: string, password: string): Promise<void> {
    const page = await this.request(paths.loginForm);
    if (page.status !== 200 || !isHtmlResponse(page)) throw new DirectLoginUnavailableError();

    const form = parseLoginForm(page.text, page.url);
    const action = form ? new URL(form.action) : null;
    // The form must post back to the same server; never send a password anywhere else.
    if (!form || !action || action.origin !== new URL(this.baseUrl).origin) {
      throw new DirectLoginUnavailableError();
    }

    const body = new URLSearchParams({
      ...form.fields,
      [form.userField]: username,
      [form.passField]: password,
    }).toString();
    const res = await this.request(`${action.pathname}${action.search}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html, */*' },
      body,
    });
    if (res.status >= 500) throw new HttpError(res.status);

    // Success sets an authenticated session; a wrong password just shows the form again.
    const state = await this.sessionState();
    if (state.ok) return;
    // Say what the server did (no secrets), so "wrong password" can be told apart from a lost session.
    let landed = '?';
    try {
      landed = new URL(res.url).pathname;
    } catch {
      /* keep '?' */
    }
    const rejected = /invalid (login|user|credentials)|incorrect (user|password)/i.test(res.text);
    const loggedInPage = /\/portal\/logout/i.test(res.text);
    if (loggedInPage) {
      throw new SessionNotRecognizedError(
        `POST ${res.status}, landed on ${landed}, ${state.why}. Session trace: ${state.trace ?? 'n/a'}`,
      );
    }
    throw new InvalidCredentialsError(
      `POST ${res.status}, landed on ${landed}, ${rejected ? 'login error text on page' : 'no login error text'}, ${loggedInPage ? 'page had a logout link' : 'no logout link'}, ${state.why}. POST trace: ${res.trace ?? 'n/a'}. Session trace: ${state.trace ?? 'n/a'}`,
    );
  }

  /** `POST /direct/session` with `_username`/`_password` (disabled on some servers, e.g. IBA). */
  private async loginWithDirectSession(username: string, password: string): Promise<void> {
    const body = new URLSearchParams({ _username: username, _password: password }).toString();
    const res = await this.request(paths.sessionLogin, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/plain, */*' },
      body,
    });

    if (res.status === 401 || res.status === 403) throw new InvalidCredentialsError();
    if (res.status === 404 || res.status === 405 || res.status === 501)
      throw new DirectLoginUnavailableError();
    if (res.status >= 500) throw new HttpError(res.status);
    // A 200 HTML page instead of a session id means the endpoint isn't a direct login.
    if (res.status < 200 || res.status >= 300 || isHtmlResponse(res))
      throw new DirectLoginUnavailableError();

    if (!(await this.checkSession())) throw new InvalidCredentialsError();
  }
}
