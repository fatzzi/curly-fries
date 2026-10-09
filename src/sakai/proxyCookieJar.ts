import { MemoryCookieJar } from './cookies';

/** Header the web client sends with the Sakai cookies (browsers cannot set `Cookie` themselves). */
export const PROXY_COOKIE_HEADER = 'X-Sakai-Cookie';
/** Header the proxy answers with: a JSON array of `name=value` strings (empty value = deleted). */
export const PROXY_SET_COOKIE_HEADER = 'X-Sakai-Set-Cookie';

/**
 * Cookie jar for the web build. The browser never sees Sakai's real cookies: the Cloudflare Worker
 * proxy turns `X-Sakai-Set-Cookie` into the upstream `Set-Cookie` bookkeeping and `X-Sakai-Cookie`
 * into the upstream `Cookie` header. The cookie values are secrets: they are persisted only via
 * `snapshot()` into the secret store, never logged.
 */
export class ProxyCookieJar extends MemoryCookieJar {
  async attach(headers: Headers) {
    const value = this.header();
    if (value) headers.set(PROXY_COOKIE_HEADER, value);
  }

  capture(response: Response) {
    const raw = response.headers.get(PROXY_SET_COOKIE_HEADER);
    if (!raw) return;
    try {
      const lines: unknown = JSON.parse(raw);
      if (Array.isArray(lines)) for (const l of lines) if (typeof l === 'string') this.apply(l);
    } catch {
      /* malformed header from the proxy: ignore */
    }
  }

  /** The browser has no WebView login, and the proxy manages the real cookie jar. */
  async syncFromWebView() {}
}
