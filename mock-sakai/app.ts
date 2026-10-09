import { Hono } from 'hono';

import { buildFixtures, MOCK_BASE_URL } from './fixtures';

/**
 * Mock Sakai server (Entity Broker `/direct` API), modelled on what was observed on IBA's server:
 *  - portal form login (`/portal/xlogin` -> POST `/portal/relogin`, fields eid/pw/submit);
 *  - an anonymous JSESSIONID on the first request, replaced by an authenticated one at login;
 *  - a second "sticky" load-balancer cookie (`cookiesession1`) on every response;
 *  - `POST /direct/session` disabled (the default; see `directLogin`);
 *  - paged `site.json` (`_start`/`_limit`) and `calendar/my.json`.
 * Framework-level only, so it can be tested with `app.request()` without opening a port.
 * `server.ts` serves it for `npm run mock`.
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
  /** `POST /direct/session` login works (default true). IBA-like servers have it disabled. */
  directLogin?: boolean;
  /** The `/portal/xlogin` form login works (default true). SSO-only servers don't have it. */
  formLogin?: boolean;
  /** The session entity never reports the user (seen on IBA); `/direct/user/current` still does. */
  sessionHidesUser?: boolean;
}

export interface MockState {
  slowMs: number;
  expired: boolean;
}

const SESSION_ID = 'mock-session-id';
const STICKY = 'cookiesession1=MOCKLB0123456789; Path=/; HttpOnly';

function loginPage(origin: string, error = false) {
  return `<!DOCTYPE html><html><head><title>Login Required - Sakai</title></head><body>
${error ? '<div class="alert">Invalid login</div>' : ''}
<form id="Mrphs-xlogin" method="post" action="${origin}/portal/relogin" >
<h1>Login Required</h1><fieldset>
<label for="eid">user id</label><input name="eid" id="eid" value="" type="text" autocomplete="username" size="15"/>
<label for="pw">password</label><input name="pw" id="pw" value="" type="password" autocomplete="current-password" size="15"/>
<p class="buttons"><input name="submit" type="submit" id="submit" value="Log in"/></p>
</fieldset></form></body></html>`;
}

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
  const directLogin = options.directLogin ?? true;
  const formLogin = options.formLogin ?? true;
  const now = options.now ?? (() => new Date());
  const fixtures = () => buildFixtures(now(), options.baseUrl ?? MOCK_BASE_URL);
  const app = new Hono();
  let anonymous = 0;

  const cookieNames = (cookie: string | undefined) => (cookie ?? '').split(/;\s*/).filter(Boolean);
  const isAuthed = (cookie: string | undefined) =>
    !state.expired && cookieNames(cookie).includes(`JSESSIONID=${SESSION_ID}`);

  // Every response carries the sticky load-balancer cookie; a first-time visitor also gets an
  // anonymous session cookie (as a real Sakai does), which login later replaces.
  app.use('*', async (c, next) => {
    await next();
    c.res.headers.append('Set-Cookie', STICKY);
    const hasSession = cookieNames(c.req.header('cookie')).some((p) => p.startsWith('JSESSIONID='));
    if (!hasSession && !c.res.headers.getSetCookie().some((l) => l.startsWith('JSESSIONID='))) {
      c.res.headers.append(
        'Set-Cookie',
        `JSESSIONID=anon-${++anonymous}; Path=/; Secure; HttpOnly; SameSite=None`,
      );
    }
  });

  app.post('/__mock/expire', (c) => {
    state.expired = true;
    return c.json({ expired: true });
  });
  app.post('/__mock/restore', (c) => {
    state.expired = false;
    return c.json({ expired: false });
  });

  // ---- portal form login (what a browser does)
  app.get('/portal/xlogin', (c) =>
    formLogin ? c.html(loginPage(new URL(c.req.url).origin)) : c.text('Not found', 404),
  );

  app.post('/portal/relogin', async (c) => {
    if (!formLogin) return c.text('Not found', 404);
    const form = await c.req.parseBody();
    const origin = new URL(c.req.url).origin;
    if (form.eid === 'demo' && form.pw === 'demo') {
      state.expired = false;
      // The session id changes at login; the redirect to the portal is a separate hop.
      c.header('Set-Cookie', `JSESSIONID=${SESSION_ID}; Path=/; Secure; HttpOnly; SameSite=None`);
      return c.redirect('/portal', 302);
    }
    return c.html(loginPage(origin, true));
  });

  app.get('/portal', (c) =>
    isAuthed(c.req.header('cookie'))
      ? c.html(
          '<html><body class="portalBody">My Workspace <a href="/portal/logout">Log out</a></body></html>',
        )
      : c.redirect('/portal/xlogin', 302),
  );

  // ---- direct login: POST /direct/session with _username/_password (disabled on IBA-like servers)
  app.post('/direct/session', async (c) => {
    if (state.slowMs) await sleep(state.slowMs);
    if (!directLogin) return c.text('Not found', 404);
    const form = await c.req.parseBody();
    if (form._username === 'demo' && form._password === 'demo') {
      state.expired = false;
      c.header('Set-Cookie', `JSESSIONID=${SESSION_ID}; Path=/; HttpOnly`);
      return c.text(SESSION_ID, 201);
    }
    return c.text('Unauthorized', 401);
  });

  app.get('/access/content/*', (c) => {
    if (!isAuthed(c.req.header('cookie'))) return c.html(loginPage(new URL(c.req.url).origin));
    return new Response(MINIMAL_PDF, { headers: { 'Content-Type': 'application/pdf' } });
  });

  app.get('/direct/*', async (c) => {
    if (state.slowMs) await sleep(state.slowMs);
    const url = new URL(c.req.url);
    const path = url.pathname.replace(/^\/direct\//, '').replace(/\.json$/, '');
    const f = fixtures();

    if (path === 'session/current')
      return c.json(
        isAuthed(c.req.header('cookie')) && !options.sessionHidesUser
          ? f.session
          : f.expiredSession,
      );
    // HTML where JSON was expected (what an expired session looks like).
    if (!isAuthed(c.req.header('cookie'))) return c.html(loginPage(url.origin));

    const siteMatch = (prefix: string) =>
      path.startsWith(`${prefix}/`) ? decodeURIComponent(path.slice(prefix.length + 1)) : null;
    const notFound = () => c.json({ error: 'not found' }, 404);

    if (path === 'user/current') return c.json(f.user);
    if (path === 'site') {
      // Paging like Sakai: _start is 1-based, _limit may be capped by the server (here: 50).
      const all = (f.sites.site_collection ?? []) as unknown[];
      const limit = Math.min(
        Number(url.searchParams.get('_limit') ?? all.length) || all.length,
        50,
      );
      const start = Math.max(Number(url.searchParams.get('_start') ?? 1) || 1, 1);
      return c.json({ site_collection: all.slice(start - 1, start - 1 + limit) });
    }
    if (path === 'assignment/my') return c.json(f.assignmentsMy);
    if (path === 'announcement/user') return c.json(f.announcements);
    if (path === 'calendar/my') {
      const events = Object.values(f.calendar).flatMap(
        (c2) =>
          ((c2 as { calendar_collection?: unknown[] }).calendar_collection ?? []) as unknown[],
      );
      return c.json({ calendar_collection: events });
    }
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
