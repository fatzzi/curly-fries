/**
 * Cookie handling is behind an interface so the HTTP client can be tested in Node.
 *  - MemoryCookieJar (here): parses Set-Cookie itself and attaches a Cookie header. Used in tests.
 *  - NativeCookieJar (nativeCookieJar.ts): the app's jar; React Native's networking stack stores and
 *    sends cookies natively, and this jar reads/writes that store.
 * Cookie values are secrets: never log them.
 */
export interface StoredCookie {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  expires?: string;
  secure?: boolean;
  httpOnly?: boolean;
}

export interface CookieJar {
  /** Cookie header the client must attach itself, or null when native networking attaches cookies. */
  requestHeader(): Promise<string | null>;
  /** Called with every response (the memory jar parses Set-Cookie here). */
  capture(response: Response): void;
  /** Cookies to persist in SecureStore. */
  snapshot(): Promise<StoredCookie[]>;
  /** Re-installs persisted cookies (app start). */
  restore(cookies: StoredCookie[]): Promise<void>;
  /** After a WebView login: make cookies set inside the WebView visible to `fetch`. */
  syncFromWebView(): Promise<void>;
  clear(): Promise<void>;
  /** Cookie header for requests made outside `fetch` (file downloads). */
  downloadHeader(): Promise<string | null>;
}

/** Splits a combined Set-Cookie header on commas that start a new cookie (not inside `Expires=`). */
export function splitSetCookie(header: string): string[] {
  return header
    .split(/,(?=\s*[^;,=\s]+=)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseSetCookie(line: string): StoredCookie | null {
  const [pair, ...attrs] = line.split(';').map((s) => s.trim());
  if (!pair) return null;
  const eq = pair.indexOf('=');
  if (eq <= 0) return null;
  const cookie: StoredCookie = { name: pair.slice(0, eq), value: pair.slice(eq + 1) };
  for (const a of attrs) {
    const [k = '', ...v] = a.split('=');
    const key = k.toLowerCase();
    const val = v.join('=');
    if (key === 'path') cookie.path = val;
    else if (key === 'domain') cookie.domain = val;
    else if (key === 'expires') cookie.expires = val;
    else if (key === 'secure') cookie.secure = true;
    else if (key === 'httponly') cookie.httpOnly = true;
    else if (key === 'max-age' && Number(val) <= 0) cookie.expires = new Date(0).toUTCString();
  }
  return cookie;
}

export class MemoryCookieJar implements CookieJar {
  private cookies = new Map<string, StoredCookie>();

  async requestHeader() {
    return this.header();
  }
  async downloadHeader() {
    return this.header();
  }

  private header(): string | null {
    const parts = [...this.cookies.values()].map((c) => `${c.name}=${c.value}`);
    return parts.length ? parts.join('; ') : null;
  }

  capture(response: Response) {
    const headers = response.headers as Headers & { getSetCookie?: () => string[] };
    const lines =
      typeof headers.getSetCookie === 'function'
        ? headers.getSetCookie()
        : splitSetCookie(headers.get('set-cookie') ?? '');
    for (const line of lines) {
      const c = parseSetCookie(line);
      if (!c) continue;
      const expired = c.expires !== undefined && Date.parse(c.expires) <= Date.now();
      if (expired || c.value === '') this.cookies.delete(c.name);
      else this.cookies.set(c.name, c);
    }
  }

  async snapshot() {
    return [...this.cookies.values()];
  }
  async restore(cookies: StoredCookie[]) {
    for (const c of cookies) this.cookies.set(c.name, c);
  }
  async syncFromWebView() {}
  async clear() {
    this.cookies.clear();
  }
}
