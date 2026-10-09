import { handleProxy, type ProxyEnv } from '../proxy/handler';
import { createMockApp, type MockOptions } from '../mock-sakai/app';
import { ProxyCookieJar } from '@/sakai/proxyCookieJar';
import { SakaiClient, type ClientOptions } from '@/sakai/client';
import { BASE, FAST, NOW } from './mockFetch';

export const SITE = 'https://app.example.test';
export const PROXY_ENV: ProxyEnv = { ALLOWED_ORIGINS: BASE, ALLOW_INSECURE_LOCAL: '1' };

/**
 * The web app's view of the world, in-process: browser fetch -> Worker `handleProxy` -> mock Sakai.
 * The wrapper adds `Sec-Fetch-Site: same-origin` like a real browser would for same-origin calls.
 */
export function proxiedSakai(opts: MockOptions = {}, env: ProxyEnv = PROXY_ENV) {
  const mock = createMockApp({ now: () => NOW, ...opts });
  const upstreamCalls: { url: string; headers: Headers }[] = [];

  const upstream = (async (input: RequestInfo | URL, init?: RequestInit) => {
    upstreamCalls.push({ url: String(input), headers: new Headers(init?.headers) });
    return mock.app.request(String(input), init);
  }) as typeof fetch;

  const browserFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (!headers.has('sec-fetch-site')) headers.set('sec-fetch-site', 'same-origin');
    return handleProxy(new Request(String(input), { ...init, headers }), env, upstream);
  }) as typeof fetch;

  return { ...mock, upstream, upstreamCalls, fetch: browserFetch };
}

export function makeProxiedClient(fetchImpl: typeof fetch, extra: Partial<ClientOptions> = {}) {
  const jar = new ProxyCookieJar();
  const client = new SakaiClient({
    baseUrl: BASE,
    fetchBase: `${SITE}/proxy`,
    jar,
    fetch: fetchImpl,
    ...FAST,
    ...extra,
  });
  return { client, jar };
}
