/** @jest-environment node */
import { handleProxy } from '../proxy/handler';
import { createAuthService } from '@/auth/authService';
import { loadSession, MemorySecretStore } from '@/auth/secrets';
import { countCourses, type Db } from '@/db';
import { testConnection } from '@/sakai/detect';
import { AuthExpiredError, InvalidCredentialsError } from '@/sakai/errors';
import { ProxyCookieJar } from '@/sakai/proxyCookieJar';
import { SakaiProvider } from '@/sakai/provider';
import { BASE, FAST, NOW } from '../test-utils/mockFetch';
import { makeProxiedClient, proxiedSakai, SITE } from '../test-utils/proxyFetch';
import { createTestDb } from '../test-utils/testDb';

describe('SakaiClient through the proxy', () => {
  it('logs in, keeps the cookie in the jar, and reads JSON', async () => {
    const p = proxiedSakai();
    const { client, jar } = makeProxiedClient(p.fetch);
    await client.login('demo', 'demo');
    // Both IBA-style cookies are kept: the session and the load balancer's sticky cookie.
    expect((await jar.snapshot()).map((c) => c.name).sort()).toEqual([
      'JSESSIONID',
      'cookiesession1',
    ]);
    expect(await client.getJson('/direct/site.json')).toMatchObject({
      site_collection: expect.any(Array),
    });
    // Everything went to the proxy path on our own origin, never straight to Sakai.
    expect(p.upstreamCalls.every((c) => c.url.startsWith(BASE))).toBe(true);
  });

  it('rejects wrong passwords and detects expiry', async () => {
    const p = proxiedSakai();
    const { client } = makeProxiedClient(p.fetch);
    await expect(client.login('demo', 'nope')).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(client.getJson('/direct/site.json')).rejects.toBeInstanceOf(AuthExpiredError);
  });

  it('re-logs in silently after the server expires the session', async () => {
    const p = proxiedSakai();
    const reauth = jest.fn(async () => {
      await client.login('demo', 'demo');
      return true;
    });
    const { client } = makeProxiedClient(p.fetch, { reauth });
    await client.login('demo', 'demo');
    await p.app.request('/__mock/expire', { method: 'POST' });
    expect(await client.getJson('/direct/site.json')).toMatchObject({
      site_collection: expect.any(Array),
    });
    expect(reauth).toHaveBeenCalledTimes(1);
  });

  it('refuses to be pointed at a different server than the one it was created for', async () => {
    const { client } = makeProxiedClient(proxiedSakai().fetch);
    await expect(client.getRaw('https://evil.example/direct/site.json')).rejects.toMatchObject({
      code: 'cross_origin',
    });
  });

  it('detects the local login form and reads the provider data end to end', async () => {
    const p = proxiedSakai();
    const { client } = makeProxiedClient(p.fetch);
    expect(await testConnection(client)).toMatchObject({
      looksLikeSakai: true,
      recommended: 'direct',
    });

    await client.login('demo', 'demo');
    const provider = new SakaiProvider(client);
    expect((await provider.listCourses()).length).toBe(4);
    expect((await provider.listFiles('cs201-f26')).length).toBeGreaterThan(10);
  });

  it('recommends browser-style login (which the web app lacks) when the form redirects off-site', async () => {
    const p = proxiedSakai();
    const sso = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/portal/xlogin')) {
        const res = new Response('<form><input type="password"></form>', {
          headers: { 'content-type': 'text/html' },
        });
        Object.defineProperty(res, 'url', { value: 'https://sso.other.org/cas/login' });
        return res;
      }
      return p.upstream(input, init);
    }) as typeof fetch;
    const { client } = makeProxiedClient((async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set('sec-fetch-site', 'same-origin');
      return handleProxy(
        new Request(String(input), { ...init, headers }),
        { ALLOWED_ORIGINS: BASE, ALLOW_INSECURE_LOCAL: '1' },
        sso,
      );
    }) as typeof fetch);
    expect((await testConnection(client)).methods.direct).toBe(false);
  });
});

describe('auth service on the web wiring (proxy + proxy jar)', () => {
  let db: Db;
  let secrets: MemorySecretStore;

  beforeEach(async () => {
    db = await createTestDb();
    secrets = new MemorySecretStore();
  });

  const service = (p: ReturnType<typeof proxiedSakai>) =>
    createAuthService({
      db,
      secrets,
      createJar: () => new ProxyCookieJar(),
      fetch: p.fetch,
      clientOptions: { ...FAST, fetchBase: `${SITE}/proxy` },
      now: () => NOW,
    });

  it('signs in, persists the session, restores it, and recovers from expiry with a saved password', async () => {
    const p = proxiedSakai();
    const first = service(p);
    await first.signInDirect({ baseUrl: BASE, username: 'demo', password: 'demo', remember: true });
    await first.idle();
    expect(first.getState()).toMatchObject({
      status: 'signedIn',
      user: { displayName: 'Demo Student' },
    });
    expect((await loadSession(secrets))?.cookies.map((c) => c.name)).toContain('JSESSIONID');

    // "Reload the page": a new service restores the session from the secret store.
    const second = service(p);
    await second.init();
    expect(second.getState().status).toBe('signedIn');

    // Server-side expiry is renewed silently.
    await p.app.request('/__mock/expire', { method: 'POST' });
    expect(await second.getClient()!.getJson('/direct/site.json')).toMatchObject({
      site_collection: expect.any(Array),
    });
  });

  it('runs the probe through the proxy', async () => {
    const p = proxiedSakai();
    const auth = service(p);
    await auth.signInDirect({ baseUrl: BASE, username: 'demo', password: 'demo', remember: false });
    await auth.idle();
    const report = auth.getStoredReport();
    expect(report?.results.every((r) => r.ok)).toBe(true);
  });

  it('demo mode needs no proxy at all', async () => {
    const auth = service(proxiedSakai());
    await auth.enterDemo();
    expect(auth.getState().status).toBe('demo');
    expect(countCourses(db)).toBe(4);
  });
});
