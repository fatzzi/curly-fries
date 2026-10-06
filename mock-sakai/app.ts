import { Hono } from 'hono';

import { buildFixtures, MOCK_BASE_URL } from './fixtures';

/**
 * Mock Sakai 11 server (Entity Broker `/direct` API). Framework-level only, so it can be tested with
 * `app.request()` without opening a port. `server.ts` serves it for `npm run mock`.
 *
 * Demo login: username `demo`, password `demo`.
 * Modes: `slowMs` delays every /direct response; `expired` makes the session look logged out
 * (HTML login page instead of JSON, like a real expired Sakai session). Toggle at runtime with
 * `POST /__mock/expire` and `POST /__mock/restore`.
 */

export interface MockOptions {
  now?: () => Date;
  slowMs?: number;
  expired?: boolean;
  baseUrl?: string;
}

export interface MockState {
  slowMs: number;
  expired: boolean;
}

const SESSION_ID = 'mock-session-id';

const LOGIN_HTML = `<!DOCTYPE html><html><head><title>Login</title></head><body>
<form method="post" action="/portal/xlogin"><input name="eid"><input name="pw" type="password"><button>Login</button></form>
</body></html>`;

const MINIMAL_PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 44>>stream
BT /F1 24 Tf 40 100 Td (Curly Fries) Tj ET
endstream
endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R/Size 6>>
%%EOF`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createMockApp(options: MockOptions = {}) {
  const state: MockState = { slowMs: options.slowMs ?? 0, expired: options.expired ?? false };
  const now = options.now ?? (() => new Date());
  const fixtures = () => buildFixtures(now(), options.baseUrl ?? MOCK_BASE_URL);
  const app = new Hono();

  const isAuthed = (cookie: string | undefined) =>
    !state.expired && (cookie ?? '').split(/;\s*/).includes(`JSESSIONID=${SESSION_ID}`);

  app.post('/__mock/expire', (c) => {
    state.expired = true;
    return c.json({ expired: true });
  });
  app.post('/__mock/restore', (c) => {
    state.expired = false;
    return c.json({ expired: false });
  });

  app.get('/portal/xlogin', (c) => c.html(LOGIN_HTML));

  // Direct login: POST /direct/session with _username/_password. Returns the session id (201).
  app.post('/direct/session', async (c) => {
    if (state.slowMs) await sleep(state.slowMs);
    const form = await c.req.parseBody();
    if (form._username === 'demo' && form._password === 'demo') {
      state.expired = false;
      c.header('Set-Cookie', `JSESSIONID=${SESSION_ID}; Path=/; HttpOnly`);
      return c.text(SESSION_ID, 201);
    }
    return c.text('Unauthorized', 401);
  });

  app.get('/access/content/*', (c) => {
    if (!isAuthed(c.req.header('cookie'))) return c.html(LOGIN_HTML);
    return new Response(MINIMAL_PDF, { headers: { 'Content-Type': 'application/pdf' } });
  });

  app.get('/direct/*', async (c) => {
    if (state.slowMs) await sleep(state.slowMs);
    const path = new URL(c.req.url).pathname.replace(/^\/direct\//, '').replace(/\.json$/, '');
    const f = fixtures();

    if (path === 'session/current')
      return c.json(isAuthed(c.req.header('cookie')) ? f.session : f.expiredSession);
    if (!isAuthed(c.req.header('cookie'))) return c.html(LOGIN_HTML); // HTML where JSON was expected

    const siteMatch = (prefix: string) =>
      path.startsWith(`${prefix}/`) ? decodeURIComponent(path.slice(prefix.length + 1)) : null;
    const notFound = () => c.json({ error: 'not found' }, 404);

    if (path === 'user/current') return c.json(f.user);
    if (path === 'site') return c.json(f.sites);
    if (path === 'assignment/my') return c.json(f.assignmentsMy);
    if (path === 'announcement/user') return c.json(f.announcements);
    if (path === 'describe')
      return c.text(
        'Entity providers: session, user, site, content, assignment, calendar, announcement, lessons',
      );

    let id: string | null;
    if ((id = siteMatch('content/site'))) return f.content[id] ? c.json(f.content[id]) : notFound();
    if ((id = siteMatch('assignment/site')))
      return f.assignmentsBySite[id] ? c.json(f.assignmentsBySite[id]) : notFound();
    if ((id = siteMatch('calendar/site')))
      return f.calendar[id] ? c.json(f.calendar[id]) : notFound();
    if ((id = siteMatch('lessons/site'))) return f.lessons[id] ? c.json(f.lessons[id]) : notFound();
    return notFound();
  });

  return { app, state };
}
