import { createMockApp, type MockOptions } from '../mock-sakai/app';
import { MOCK_BASE_URL } from '../mock-sakai/fixtures';
import { MemoryCookieJar } from '@/sakai/cookies';
import { SakaiClient, type ClientOptions } from '@/sakai/client';

export const BASE = MOCK_BASE_URL;
export const NOW = new Date('2026-10-06T12:00:00Z');

/** A `fetch` that talks straight to the in-process mock Sakai app (no network). */
export function mockSakai(opts: MockOptions = {}) {
  const { app, state } = createMockApp({ now: () => NOW, ...opts });
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(String(input));
    return app.request(String(input), init);
  }) as typeof fetch;
  return { app, state, fetch: fetchImpl, calls };
}

/** Client options that never sleep, so retry/backoff tests run instantly. */
export const FAST: Partial<ClientOptions> = {
  minGapMs: 0,
  retryBaseMs: 1,
  sleep: async () => {},
};

export function makeClient(fetchImpl: typeof fetch, extra: Partial<ClientOptions> = {}) {
  const jar = new MemoryCookieJar();
  const client = new SakaiClient({ baseUrl: BASE, jar, fetch: fetchImpl, ...FAST, ...extra });
  return { client, jar };
}

export const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });

export const html = (body = '<html>login</html>', init: ResponseInit = {}) =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html' }, ...init });
