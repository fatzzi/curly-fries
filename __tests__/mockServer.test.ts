/** @jest-environment node */
import { createMockApp } from '../mock-sakai/app';
import { sessionHasUser, mapSites } from '@/sakai/mappers';

const NOW = new Date('2026-10-06T12:00:00Z');
const COOKIE = { cookie: 'JSESSIONID=mock-session-id' };

function setup(opts: Parameters<typeof createMockApp>[0] = {}) {
  return createMockApp({ now: () => NOW, ...opts });
}

describe('mock Sakai server', () => {
  it('logs in with demo/demo and sets the session cookie', async () => {
    const { app } = setup();
    const res = await app.request('/direct/session', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: '_username=demo&_password=demo',
    });
    expect(res.status).toBe(201);
    expect(res.headers.get('set-cookie')).toContain('JSESSIONID=mock-session-id');
  });

  it('rejects bad credentials', async () => {
    const { app } = setup();
    const res = await app.request('/direct/session', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: '_username=demo&_password=nope',
    });
    expect(res.status).toBe(401);
  });

  it('serves JSON endpoints that the mappers understand', async () => {
    const { app } = setup();
    const session = await (
      await app.request('/direct/session/current.json', { headers: COOKIE })
    ).json();
    expect(sessionHasUser(session)).toBe(true);

    const sites = await (await app.request('/direct/site.json', { headers: COOKIE })).json();
    expect(mapSites(sites)).toHaveLength(4);

    for (const path of [
      '/direct/user/current.json',
      '/direct/content/site/cs201-f26.json',
      '/direct/assignment/my.json',
      '/direct/assignment/site/cs201-f26.json',
      '/direct/calendar/site/cs201-f26.json',
      '/direct/lessons/site/cs201-f26.json',
      '/direct/announcement/user.json',
    ]) {
      const res = await app.request(path, { headers: COOKIE });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/json');
    }
  });

  it('returns 404 for an unknown site', async () => {
    const { app } = setup();
    expect((await app.request('/direct/content/site/nope.json', { headers: COOKIE })).status).toBe(
      404,
    );
  });

  it('answers HTML (not JSON) without a session cookie', async () => {
    const { app } = setup();
    const res = await app.request('/direct/site.json');
    expect(res.headers.get('content-type')).toContain('text/html');
    const session = await (await app.request('/direct/session/current.json')).json();
    expect(sessionHasUser(session)).toBe(false);
  });

  it('expires and restores the session at runtime', async () => {
    const { app, state } = setup();
    expect(
      (await app.request('/direct/site.json', { headers: COOKIE })).headers.get('content-type'),
    ).toContain('json');

    await app.request('/__mock/expire', { method: 'POST' });
    expect(state.expired).toBe(true);
    expect(
      (await app.request('/direct/site.json', { headers: COOKIE })).headers.get('content-type'),
    ).toContain('html');

    await app.request('/__mock/restore', { method: 'POST' });
    expect(
      (await app.request('/direct/site.json', { headers: COOKIE })).headers.get('content-type'),
    ).toContain('json');
  });

  it('can start in expired mode, and logging in recovers it', async () => {
    const { app } = setup({ expired: true });
    expect(
      (await app.request('/direct/site.json', { headers: COOKIE })).headers.get('content-type'),
    ).toContain('html');
    await app.request('/direct/session', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: '_username=demo&_password=demo',
    });
    expect((await app.request('/direct/site.json', { headers: COOKIE })).status).toBe(200);
  });

  it('slow mode delays responses', async () => {
    const { app } = setup({ slowMs: 120 });
    const start = Date.now();
    await app.request('/direct/site.json', { headers: COOKIE });
    expect(Date.now() - start).toBeGreaterThanOrEqual(100);
  });

  it('serves a PDF for authenticated downloads only', async () => {
    const { app } = setup();
    const url = '/access/content/group/cs201-f26/Lectures/Week%203%20slides.pdf';
    const ok = await app.request(url, { headers: COOKIE });
    expect(ok.headers.get('content-type')).toBe('application/pdf');
    expect((await ok.text()).startsWith('%PDF-')).toBe(true);
    expect((await app.request(url)).headers.get('content-type')).toContain('html');
  });
});
