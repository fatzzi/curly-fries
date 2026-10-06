/** @jest-environment node */
import {
  AuthExpiredError,
  DirectLoginUnavailableError,
  HttpError,
  InvalidCredentialsError,
  NetworkError,
  ParseError,
  TimeoutError,
} from '@/sakai/errors';
import { html, json, makeClient, mockSakai } from '../test-utils/mockFetch';

describe('SakaiClient login', () => {
  it('logs in and then reads JSON with the session cookie', async () => {
    const m = mockSakai();
    const { client } = makeClient(m.fetch);
    expect(await client.checkSession()).toBe(false);
    await client.login('demo', 'demo');
    expect(await client.checkSession()).toBe(true);
    expect(await client.getJson('/direct/site.json')).toMatchObject({
      site_collection: expect.any(Array),
    });
  });

  it('rejects wrong credentials', async () => {
    const { client } = makeClient(mockSakai().fetch);
    await expect(client.login('demo', 'wrong')).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it('reports direct login as unavailable when the endpoint is missing or serves HTML', async () => {
    const missing = makeClient((async () => new Response('nope', { status: 404 })) as typeof fetch);
    await expect(missing.client.login('a', 'b')).rejects.toBeInstanceOf(
      DirectLoginUnavailableError,
    );
    const page = makeClient((async () => html()) as typeof fetch);
    await expect(page.client.login('a', 'b')).rejects.toBeInstanceOf(DirectLoginUnavailableError);
  });

  it('does not retry login on server errors or network failures', async () => {
    const fn = jest.fn(async () => new Response('x', { status: 503 }));
    await expect(
      makeClient(fn as unknown as typeof fetch).client.login('a', 'b'),
    ).rejects.toBeInstanceOf(HttpError);
    expect(fn).toHaveBeenCalledTimes(1);

    const boom = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(
      makeClient(boom as unknown as typeof fetch).client.login('a', 'b'),
    ).rejects.toBeInstanceOf(NetworkError);
    expect(boom).toHaveBeenCalledTimes(1);
  });
});

describe('SakaiClient session expiry', () => {
  it('treats an HTML page where JSON was expected as an expired session', async () => {
    const { client } = makeClient(mockSakai().fetch);
    await expect(client.getJson('/direct/site.json')).rejects.toBeInstanceOf(AuthExpiredError);
  });

  it('treats 401 and 403 as expired', async () => {
    for (const status of [401, 403]) {
      const { client } = makeClient((async () => new Response('{}', { status })) as typeof fetch);
      await expect(client.getJson('/x')).rejects.toBeInstanceOf(AuthExpiredError);
    }
  });

  it('silently re-logs in once and retries the request', async () => {
    const m = mockSakai();
    const reauth = jest.fn(async () => {
      await client.login('demo', 'demo');
      return true;
    });
    const { client } = makeClient(m.fetch, { reauth });
    await client.login('demo', 'demo');
    await m.app.request('/__mock/expire', { method: 'POST' });

    const data = await client.getJson('/direct/site.json');
    expect(data).toMatchObject({ site_collection: expect.any(Array) });
    expect(reauth).toHaveBeenCalledTimes(1);
  });

  it('shares one re-login between concurrent expired requests', async () => {
    const m = mockSakai();
    const reauth = jest.fn(async () => {
      await client.login('demo', 'demo');
      return true;
    });
    const { client } = makeClient(m.fetch, { reauth });
    await client.login('demo', 'demo');
    await m.app.request('/__mock/expire', { method: 'POST' });

    await Promise.all([
      client.getJson('/direct/site.json'),
      client.getJson('/direct/user/current.json'),
      client.getJson('/direct/announcement/user.json'),
    ]);
    expect(reauth).toHaveBeenCalledTimes(1);
  });

  it('throws AuthExpiredError when re-login fails', async () => {
    const m = mockSakai({ expired: true });
    const { client } = makeClient(m.fetch, { reauth: async () => false });
    await expect(client.getJson('/direct/site.json')).rejects.toBeInstanceOf(AuthExpiredError);
  });

  it('does not loop when re-login "succeeds" but the session is still dead', async () => {
    const m = mockSakai({ expired: true });
    const reauth = jest.fn(async () => true);
    const { client } = makeClient(m.fetch, { reauth });
    await expect(client.getJson('/direct/site.json')).rejects.toBeInstanceOf(AuthExpiredError);
    expect(reauth).toHaveBeenCalledTimes(1);
  });
});

describe('SakaiClient resilience', () => {
  it('retries 5xx with backoff, then succeeds', async () => {
    const sleep = jest.fn(async () => {});
    const fn = jest
      .fn()
      .mockResolvedValueOnce(new Response('x', { status: 503 }))
      .mockResolvedValueOnce(new Response('x', { status: 502 }))
      .mockResolvedValueOnce(json({ ok: true }));
    const { client } = makeClient(fn as unknown as typeof fetch, { sleep });
    expect(await client.getJson('/x')).toEqual({ ok: true });
    expect(fn).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('gives up after maxRetries and reports the HTTP status', async () => {
    const fn = jest.fn(async () => new Response('x', { status: 500 }));
    const { client } = makeClient(fn as unknown as typeof fetch, { maxRetries: 2 });
    await expect(client.getJson('/x')).rejects.toMatchObject({ status: 500 });
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('honours Retry-After on 429', async () => {
    const sleep = jest.fn(async () => {});
    const fn = jest
      .fn()
      .mockResolvedValueOnce(
        new Response('slow down', { status: 429, headers: { 'retry-after': '2' } }),
      )
      .mockResolvedValueOnce(json({ ok: true }));
    const { client } = makeClient(fn as unknown as typeof fetch, { sleep });
    await client.getJson('/x');
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('retries network failures, then throws NetworkError', async () => {
    const fn = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    const { client } = makeClient(fn as unknown as typeof fetch, { maxRetries: 1 });
    await expect(client.getJson('/x')).rejects.toBeInstanceOf(NetworkError);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('times out hung requests', async () => {
    const hang = ((_url: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as unknown as typeof fetch;
    const { client } = makeClient(hang, { timeoutMs: 20, maxRetries: 0 });
    await expect(client.getJson('/x')).rejects.toBeInstanceOf(TimeoutError);
  });

  it('never runs more than two requests at once', async () => {
    let active = 0;
    let peak = 0;
    const fn = (async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 15));
      active--;
      return json({ ok: true });
    }) as typeof fetch;
    const { client } = makeClient(fn);
    await Promise.all(Array.from({ length: 8 }, (_, i) => client.getJson(`/x/${i}`)));
    expect(peak).toBe(2);
  });

  it('maps 404 to HttpError and bad JSON to ParseError', async () => {
    const m404 = makeClient(
      (async () =>
        new Response('{}', {
          status: 404,
          headers: { 'content-type': 'application/json' },
        })) as typeof fetch,
    );
    await expect(m404.client.getJson('/x')).rejects.toMatchObject({ status: 404 });
    const bad = makeClient(
      (async () =>
        new Response('not json', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })) as typeof fetch,
    );
    await expect(bad.client.getJson('/x')).rejects.toBeInstanceOf(ParseError);
  });
});
