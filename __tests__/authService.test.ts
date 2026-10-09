/** @jest-environment node */
import { MemorySecretStore, loadCredentials, loadSession } from '@/auth/secrets';
import { createAuthService } from '@/auth/authService';
import { countCourses, getSetting, listCourses, schema, upsertCourses, type Db } from '@/db';
import { MemoryCookieJar } from '@/sakai/cookies';
import { DirectLoginUnavailableError, InvalidCredentialsError } from '@/sakai/errors';
import { BASE, FAST, mockSakai, NOW } from '../test-utils/mockFetch';
import { createTestDb } from '../test-utils/testDb';

let db: Db;
let secrets: MemorySecretStore;
let m: ReturnType<typeof mockSakai>;

const makeService = (
  over: {
    fetch?: typeof fetch;
    jar?: () => MemoryCookieJar;
    db?: Db;
    secrets?: MemorySecretStore;
  } = {},
) =>
  createAuthService({
    db: over.db ?? db,
    secrets: over.secrets ?? secrets,
    createJar: over.jar ?? (() => new MemoryCookieJar()),
    fetch: over.fetch ?? m.fetch,
    clientOptions: FAST,
    now: () => NOW,
  });

const creds = { baseUrl: BASE, username: 'demo', password: 'demo', remember: false };

beforeEach(async () => {
  db = await createTestDb();
  secrets = new MemorySecretStore();
  m = mockSakai();
});

describe('connect', () => {
  it('validates the address and tests the connection', async () => {
    const auth = makeService();
    expect(await auth.connect('')).toMatchObject({ ok: false });
    expect(await auth.connect('http://lms.example.edu')).toMatchObject({ ok: false });

    const ok = await auth.connect(BASE);
    expect(ok).toMatchObject({ ok: true, baseUrl: BASE, recommended: 'direct' });
  });

  it('returns a friendly message when the host is unreachable', async () => {
    const down = (async () => {
      throw new TypeError('offline');
    }) as typeof fetch;
    const result = await createAuthService({
      db,
      secrets,
      createJar: () => new MemoryCookieJar(),
      fetch: down,
      clientOptions: { ...FAST, maxRetries: 0 },
    }).connect(BASE);
    expect(result).toEqual({ ok: false, message: expect.stringMatching(/could not reach/i) });
  });
});

describe('direct sign-in', () => {
  it('signs in, stores the session securely, and probes capabilities', async () => {
    const auth = makeService();
    await auth.signInDirect(creds);
    await auth.idle();

    expect(auth.getState()).toMatchObject({
      status: 'signedIn',
      baseUrl: BASE,
      user: { displayName: 'Demo Student' },
      canSilentRelogin: false,
    });
    const session = await loadSession(secrets);
    expect(session?.cookies.map((c) => c.name)).toContain('JSESSIONID');
    expect(await loadCredentials(secrets)).toBeNull(); // password not stored by default
    expect(getSetting(db, 'baseUrl')).toBe(BASE);
    expect(auth.getStoredReport()?.results.length).toBeGreaterThan(5);
  });

  it('keeps the password out of SQLite and out of the session record', async () => {
    const auth = makeService();
    await auth.signInDirect({ ...creds, remember: true });
    await auth.idle();
    // Non-secret settings (SQLite) must hold neither the password key nor the session cookie value.
    const settingsDump = JSON.stringify(db.select().from(schema.settings).all());
    expect(settingsDump).not.toContain('password');
    expect(settingsDump).not.toContain('mock-session-id');
    // The session record holds cookies but never the password.
    expect(JSON.stringify(await loadSession(secrets))).not.toContain('password');
    // The saved password exists only in the secret store, under the credentials key.
    expect(await loadCredentials(secrets)).toEqual({ username: 'demo', password: 'demo' });
  });

  it('rejects bad credentials without changing state or storing anything', async () => {
    const auth = makeService();
    await auth.init();
    await expect(auth.signInDirect({ ...creds, password: 'nope' })).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
    expect(auth.getState().status).toBe('signedOut');
    expect(secrets.data.size).toBe(0);
  });

  it('reports when the server has no direct login', async () => {
    const auth = makeService({
      fetch: (async () => new Response('x', { status: 404 })) as typeof fetch,
    });
    await expect(auth.signInDirect(creds)).rejects.toBeInstanceOf(DirectLoginUnavailableError);
  });

  it('refuses insecure or malformed base URLs', async () => {
    const auth = makeService();
    await expect(
      auth.signInDirect({ ...creds, baseUrl: 'http://lms.example.edu' }),
    ).rejects.toThrow(/https/);
  });
});

describe('silent re-login', () => {
  it('renews an expired session mid-request when credentials were saved', async () => {
    const auth = makeService();
    await auth.signInDirect({ ...creds, remember: true });
    await auth.idle();
    expect(auth.getState().canSilentRelogin).toBe(true);

    await m.app.request('/__mock/expire', { method: 'POST' });
    const data = await auth.getClient()!.getJson('/direct/site.json');
    expect(data).toMatchObject({ site_collection: expect.any(Array) });
    expect(auth.getState().status).toBe('signedIn');
  });

  it('marks the session expired (keeping data) when there are no saved credentials', async () => {
    const auth = makeService();
    await auth.signInDirect(creds);
    await auth.idle();
    upsertCourses(db, [{ id: 'c1', title: 'Keep me', code: null, term: null }]);

    await m.app.request('/__mock/expire', { method: 'POST' });
    await expect(auth.getClient()!.getJson('/direct/site.json')).rejects.toMatchObject({
      code: 'auth_expired',
    });
    expect(auth.getState().status).toBe('sessionExpired');
    expect(countCourses(db)).toBe(1);
  });

  it('forgets a saved password the server no longer accepts', async () => {
    const auth = makeService();
    await auth.signInDirect({ ...creds, remember: true });
    await auth.idle();
    // Password changed server-side: replace the stored one with a wrong one.
    secrets.data.set(
      'curlyfries.credentials',
      JSON.stringify({ username: 'demo', password: 'old' }),
    );
    await m.app.request('/__mock/expire', { method: 'POST' });

    expect(await auth.reauth()).toBe(false);
    expect(await loadCredentials(secrets)).toBeNull();
    expect(auth.getState()).toMatchObject({ status: 'sessionExpired', canSilentRelogin: false });
  });
});

describe('restoring at launch', () => {
  it('starts signed out with nothing saved', async () => {
    const auth = makeService();
    await auth.init();
    expect(auth.getState().status).toBe('signedOut');
  });

  it('restores a saved session without a password', async () => {
    const first = makeService();
    await first.signInDirect(creds);
    await first.idle();

    const second = makeService({ jar: () => new MemoryCookieJar() });
    await second.init();
    expect(second.getState()).toMatchObject({
      status: 'signedIn',
      user: { displayName: 'Demo Student' },
    });
  });

  it('goes offline-first: a network failure keeps the cached session', async () => {
    const first = makeService();
    await first.signInDirect(creds);
    await first.idle();

    const offline = (async () => {
      throw new TypeError('offline');
    }) as typeof fetch;
    const second = createAuthService({
      db,
      secrets,
      createJar: () => new MemoryCookieJar(),
      fetch: offline,
      clientOptions: { ...FAST, maxRetries: 0 },
    });
    await second.init();
    expect(second.getState()).toMatchObject({
      status: 'signedIn',
      user: { displayName: 'Demo Student' },
    });
  });

  it('re-logs in silently at launch if the saved session died and credentials exist', async () => {
    const first = makeService();
    await first.signInDirect({ ...creds, remember: true });
    await first.idle();
    await m.app.request('/__mock/expire', { method: 'POST' });

    const second = makeService();
    await second.init();
    expect(second.getState().status).toBe('signedIn');
  });

  it('reports an expired session at launch when it cannot be renewed', async () => {
    const first = makeService();
    await first.signInDirect(creds);
    await first.idle();
    await m.app.request('/__mock/expire', { method: 'POST' });

    const second = makeService();
    await second.init();
    expect(second.getState()).toMatchObject({ status: 'sessionExpired', baseUrl: BASE });
  });
});

describe('browser (WebView) sign-in', () => {
  const jarWithSession = () => {
    const jar = new MemoryCookieJar();
    void jar.restore([{ name: 'JSESSIONID', value: 'mock-session-id' }]);
    return jar;
  };

  it('completes when the WebView session is valid, and forgets any saved password', async () => {
    await secrets.set(
      'curlyfries.credentials',
      JSON.stringify({ username: 'old', password: 'old' }),
    );
    const auth = makeService({ jar: jarWithSession });
    expect(await auth.completeWebViewLogin(BASE)).toBe(true);
    await auth.idle();
    expect(auth.getState()).toMatchObject({
      status: 'signedIn',
      user: { displayName: 'Demo Student' },
    });
    expect(await loadCredentials(secrets)).toBeNull();
    expect((await loadSession(secrets))?.cookies.map((c) => c.name)).toContain('JSESSIONID');
  });

  it('returns false while the WebView is not logged in yet', async () => {
    const auth = makeService();
    expect(await auth.completeWebViewLogin(BASE)).toBe(false);
    expect(auth.getState().status).not.toBe('signedIn');
  });
});

describe('sign-out, demo mode and switching', () => {
  it('signs out, wiping secrets but keeping synced data by default', async () => {
    const auth = makeService();
    await auth.signInDirect({ ...creds, remember: true });
    await auth.idle();
    upsertCourses(db, [{ id: 'c1', title: 'Keep me', code: null, term: null }]);

    await auth.signOut({ clearData: false });
    expect(auth.getState().status).toBe('signedOut');
    expect(secrets.data.size).toBe(0);
    expect(countCourses(db)).toBe(1);
  });

  it('can also clear local data', async () => {
    const auth = makeService();
    await auth.signInDirect(creds);
    await auth.idle();
    upsertCourses(db, [{ id: 'c1', title: 'Gone', code: null, term: null }]);
    await auth.signOut({ clearData: true });
    expect(countCourses(db)).toBe(0);
    expect(getSetting(db, 'baseUrl')).toBeNull();
  });

  it('demo mode seeds data, persists across launches, and is wiped on sign-out', async () => {
    const auth = makeService();
    await auth.enterDemo();
    expect(auth.getState().status).toBe('demo');
    expect(listCourses(db)).toHaveLength(4);

    const relaunch = makeService();
    await relaunch.init();
    expect(relaunch.getState().status).toBe('demo');

    await relaunch.signOut({ clearData: false });
    expect(countCourses(db)).toBe(0); // demo data never lingers
    expect(relaunch.getState().status).toBe('signedOut');
  });

  it('signing in from demo mode replaces the demo data', async () => {
    const auth = makeService();
    await auth.enterDemo();
    await auth.signInDirect(creds);
    await auth.idle();
    expect(countCourses(db)).toBe(0);
    expect(auth.getState().status).toBe('signedIn');
  });

  it('switching to a different server clears the previous server’s data', async () => {
    const auth = makeService();
    await auth.signInDirect(creds);
    await auth.idle();
    upsertCourses(db, [{ id: 'old', title: 'Old uni course', code: null, term: null }]);

    await auth.signInDirect({ ...creds, baseUrl: 'http://127.0.0.1:8787' });
    await auth.idle();
    expect(countCourses(db)).toBe(0);
    expect(getSetting(db, 'baseUrl')).toBe('http://127.0.0.1:8787');
  });
});
