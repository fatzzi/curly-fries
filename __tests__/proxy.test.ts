/** @jest-environment node */
import { handleProxy } from '../proxy/handler';
import { PROXY_COOKIE_HEADER, PROXY_SET_COOKIE_HEADER } from '@/sakai/proxyCookieJar';
import { BASE } from '../test-utils/mockFetch';
import { PROXY_ENV, proxiedSakai, SITE } from '../test-utils/proxyFetch';

const call = (
  path: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
  env = PROXY_ENV,
  upstream?: typeof fetch,
) => {
  const m = proxiedSakai();
  return handleProxy(
    new Request(`${SITE}/proxy${path}`, {
      ...init,
      headers: { 'sec-fetch-site': 'same-origin', 'x-sakai-origin': BASE, ...init.headers },
    }),
    env,
    upstream ?? m.upstream,
  );
};

describe('proxy access control', () => {
  it('only serves /proxy/ paths', async () => {
    const res = await handleProxy(new Request(`${SITE}/other`), PROXY_ENV);
    expect(res.status).toBe(404);
  });

  it('refuses methods other than GET, HEAD and POST', async () => {
    for (const method of ['PUT', 'DELETE', 'PATCH']) {
      expect((await call('/direct/site.json', { method })).status).toBe(405);
    }
  });

  it('refuses requests from other sites, but allows same-origin and metadata-less same-origin', async () => {
    expect(
      (await call('/direct/site.json', { headers: { 'sec-fetch-site': 'cross-site' } })).status,
    ).toBe(403);
    expect(
      (await call('/direct/site.json', { headers: { 'sec-fetch-site': 'same-site' } })).status,
    ).toBe(403);
    expect((await call('/direct/site.json')).status).toBe(200);

    // No fetch metadata: the Origin header decides.
    const noMeta = (origin?: string) =>
      handleProxy(
        new Request(`${SITE}/proxy/direct/site.json`, {
          headers: { 'x-sakai-origin': BASE, ...(origin ? { origin } : {}) },
        }),
        PROXY_ENV,
        proxiedSakai().upstream,
      );
    expect((await noMeta('https://evil.example')).status).toBe(403);
    expect((await noMeta(SITE)).status).toBe(200);
  });

  it('is not an open proxy: unlisted, malformed, missing and insecure Sakai origins are refused', async () => {
    expect(
      (await call('/direct/site.json', { headers: { 'x-sakai-origin': 'https://evil.example' } }))
        .status,
    ).toBe(403);
    expect(
      (await call('/direct/site.json', { headers: { 'x-sakai-origin': 'not a url' } })).status,
    ).toBe(400);
    expect((await call('/direct/site.json', { headers: { 'x-sakai-origin': '' } })).status).toBe(
      400,
    );
    // Empty allow-list reaches nothing.
    expect((await call('/direct/site.json', {}, { ALLOWED_ORIGINS: '' })).status).toBe(403);
    // http only works for local dev when explicitly enabled.
    expect((await call('/direct/site.json', {}, { ALLOWED_ORIGINS: BASE })).status).toBe(403);
    expect(
      (
        await call(
          '/direct/site.json',
          { headers: { 'x-sakai-origin': 'http://lms.example.edu' } },
          { ALLOWED_ORIGINS: 'http://lms.example.edu', ALLOW_INSECURE_LOCAL: '1' },
        )
      ).status,
    ).toBe(403);
  });

  it('only forwards Sakai path prefixes', async () => {
    for (const path of ['/admin/x', '/etc/passwd', '/direct', '/']) {
      expect((await call(path)).status).toBe(403);
    }
    expect((await call('/portal/xlogin')).status).toBe(200);
  });
});

describe('proxy forwarding', () => {
  it('turns the cookie header around in both directions and hides the real Set-Cookie', async () => {
    const m = proxiedSakai();
    const login = await handleProxy(
      new Request(`${SITE}/proxy/direct/session`, {
        method: 'POST',
        headers: {
          'sec-fetch-site': 'same-origin',
          'x-sakai-origin': BASE,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: '_username=demo&_password=demo',
      }),
      PROXY_ENV,
      m.upstream,
    );
    expect(login.status).toBe(201);
    expect(login.headers.get('set-cookie')).toBeNull();
    expect(JSON.parse(login.headers.get(PROXY_SET_COOKIE_HEADER)!)).toEqual([
      'JSESSIONID=mock-session-id',
      'cookiesession1=MOCKLB0123456789',
    ]);
    expect(login.headers.get('cache-control')).toBe('no-store');
    // The browser's cookie header is not what Sakai sees; the form body and content type are forwarded.
    expect(m.upstreamCalls[0]!.headers.get('content-type')).toBe(
      'application/x-www-form-urlencoded',
    );

    const json = await call('/direct/site.json', {
      headers: { [PROXY_COOKIE_HEADER]: 'JSESSIONID=mock-session-id' },
    });
    expect(json.headers.get('content-type')).toContain('json');
    const html = await call('/direct/site.json');
    expect(html.headers.get('content-type')).toContain('html');
  });

  it('does not leak browser identity headers upstream', async () => {
    const m = proxiedSakai();
    await handleProxy(
      new Request(`${SITE}/proxy/direct/site.json`, {
        headers: {
          'sec-fetch-site': 'same-origin',
          'x-sakai-origin': BASE,
          origin: SITE,
          referer: `${SITE}/courses`,
          cookie: 'proxy_site_cookie=1',
          authorization: 'Bearer nope',
        },
      }),
      PROXY_ENV,
      m.upstream,
    );
    const sent = m.upstreamCalls[0]!.headers;
    for (const h of ['origin', 'referer', 'cookie', 'authorization', 'x-sakai-origin']) {
      expect(sent.has(h)).toBe(false);
    }
  });

  it('signals cookie deletion with an empty value', async () => {
    const upstream = (async () => {
      const res = new Response('{}', { headers: { 'content-type': 'application/json' } });
      res.headers.append(
        'set-cookie',
        'JSESSIONID=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/',
      );
      res.headers.append('set-cookie', 'other=1; Path=/');
      return res;
    }) as typeof fetch;
    const res = await call('/direct/session/current.json', {}, PROXY_ENV, upstream);
    expect(JSON.parse(res.headers.get(PROXY_SET_COOKIE_HEADER)!)).toEqual([
      'JSESSIONID=',
      'other=1',
    ]);
  });

  it('streams binary downloads with their content type', async () => {
    const res = await call('/access/content/group/cs201-f26/Lectures/x.pdf', {
      headers: { [PROXY_COOKIE_HEADER]: 'JSESSIONID=mock-session-id' },
    });
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect((await res.text()).startsWith('%PDF-')).toBe(true);
  });

  it('passes upstream error statuses and Retry-After through', async () => {
    const upstream = (async () =>
      new Response('slow down', { status: 429, headers: { 'retry-after': '3' } })) as typeof fetch;
    const res = await call('/direct/site.json', {}, PROXY_ENV, upstream);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('3');
  });

  it('reports an unreachable upstream as 502', async () => {
    const upstream = (async () => {
      throw new TypeError('connect failed');
    }) as typeof fetch;
    expect((await call('/direct/site.json', {}, PROXY_ENV, upstream)).status).toBe(502);
  });

  it('does not follow a redirect to another site (SSO) and says where it went', async () => {
    const upstream = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://sso.other.org/cas/login' },
      })) as typeof fetch;
    const res = await call('/portal/xlogin', {}, PROXY_ENV, upstream);
    expect(res.status).toBe(502);
    expect(res.headers.get('x-sakai-final-url')).toBe('https://sso.other.org/cas/login');
    expect(await res.text()).not.toContain('sso.other');
  });

  it('refuses an upstream that already ended up on another origin', async () => {
    const upstream = (async () => {
      const res = new Response('<html>sso</html>', { headers: { 'content-type': 'text/html' } });
      Object.defineProperty(res, 'url', { value: 'https://sso.other.org/cas/login' });
      return res;
    }) as typeof fetch;
    expect((await call('/portal/xlogin', {}, PROXY_ENV, upstream)).status).toBe(502);
  });
});

describe('proxy redirects (login sets cookies on a redirect hop)', () => {
  const hop = (status: number, location: string, setCookies: string[] = []): Response => {
    const res = new Response(null, { status, headers: { location } });
    for (const c of setCookies) res.headers.append('set-cookie', c);
    return res;
  };

  it('keeps cookies from every hop, sends them on the next hop, and turns POST into GET', async () => {
    const seen: { url: string; method: string; cookie: string | null; body: boolean }[] = [];
    const upstream = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      seen.push({
        url,
        method: init?.method ?? 'GET',
        cookie: headers.get('cookie'),
        body: init?.body !== undefined,
      });
      if (url.endsWith('/portal/relogin'))
        return hop(302, '/portal', ['JSESSIONID=authed; Path=/', 'extra=1; Path=/']);
      return new Response('<html>portal</html>', {
        headers: { 'content-type': 'text/html', 'set-cookie': 'final=2; Path=/' },
      });
    }) as typeof fetch;

    const res = await call(
      '/portal/relogin',
      {
        method: 'POST',
        headers: {
          [PROXY_COOKIE_HEADER]: 'JSESSIONID=anon; cookiesession1=lb',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'eid=a&pw=b',
      },
      PROXY_ENV,
      upstream,
    );

    expect(res.status).toBe(200);
    expect(seen[0]).toMatchObject({
      method: 'POST',
      body: true,
      cookie: 'JSESSIONID=anon; cookiesession1=lb',
    });
    // Second hop: GET without a body, carrying the cookies the first hop set (JSESSIONID replaced).
    expect(seen[1]).toMatchObject({ method: 'GET', body: false });
    expect(seen[1]!.url).toBe(`${BASE}/portal`);
    expect(seen[1]!.cookie).toContain('JSESSIONID=authed');
    expect(seen[1]!.cookie).toContain('cookiesession1=lb');
    expect(seen[1]!.cookie).toContain('extra=1');
    // The browser is told about every cookie, including the one from the redirect hop.
    expect(JSON.parse(res.headers.get(PROXY_SET_COOKIE_HEADER)!)).toEqual([
      'JSESSIONID=authed',
      'extra=1',
      'final=2',
    ]);
    expect(res.headers.get('x-sakai-final-url')).toBe(`${BASE}/portal`);
  });

  it('keeps the method for 307/308 redirects', async () => {
    const methods: string[] = [];
    const upstream = (async (input: RequestInfo | URL, init?: RequestInit) => {
      methods.push(init?.method ?? 'GET');
      return methods.length === 1 ? hop(307, '/direct/x') : new Response('{}', { status: 200 });
    }) as typeof fetch;
    await call('/direct/y', { method: 'POST', body: 'a=b' }, PROXY_ENV, upstream);
    expect(methods).toEqual(['POST', 'POST']);
  });

  it('gives up on redirect loops', async () => {
    let calls = 0;
    const upstream = (async () => {
      calls++;
      return hop(302, '/direct/loop');
    }) as typeof fetch;
    const res = await call('/direct/loop', {}, PROXY_ENV, upstream);
    expect(res.status).toBe(502);
    expect(calls).toBeLessThanOrEqual(10);
  });
});
