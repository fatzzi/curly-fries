import { createStore } from 'zustand/vanilla';

import { deleteSetting, getBooleanSetting, getSetting, setSetting, type Db } from '@/db';
import { seedDemoData, clearAllData } from '@/demo/seed';
import type { SakaiUser } from '@/domain';
import { log } from '@/lib/logger';
import { SakaiClient, type ClientOptions } from '@/sakai/client';
import type { CookieJar } from '@/sakai/cookies';
import { testConnection, type ConnectionTest } from '@/sakai/detect';
import { fetchCurrentUser } from '@/sakai/endpoints';
import { InvalidCredentialsError, NetworkError } from '@/sakai/errors';
import { normalizeBaseUrl } from '@/sakai/config';
import { mapUser } from '@/sakai/mappers';
import { runProbe, type CapabilityReport } from '@/sakai/probe';

import {
  deleteCredentials,
  deleteSession,
  loadCredentials,
  loadSession,
  saveCredentials,
  saveSession,
  type SecretStore,
} from './secrets';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'sessionExpired' | 'demo';

export interface AuthState {
  status: AuthStatus;
  baseUrl: string | null;
  user: SakaiUser | null;
  /** Saved credentials exist, so an expired session can be renewed silently. */
  canSilentRelogin: boolean;
}

export interface AuthDeps {
  db: Db;
  secrets: SecretStore;
  createJar: (baseUrl: string) => CookieJar;
  fetch?: typeof fetch;
  clientOptions?: Partial<ClientOptions>;
  now?: () => Date;
}

export type ConnectResult =
  ({ ok: true; baseUrl: string } & ConnectionTest) | { ok: false; message: string };

const INITIAL: AuthState = {
  status: 'loading',
  baseUrl: null,
  user: null,
  canSilentRelogin: false,
};

/**
 * Owns the Sakai session: restore at launch, direct and WebView sign-in, silent re-login when the
 * user opted in to saved credentials, sign-out, and demo mode. Secrets live only in the SecretStore
 * (SecureStore); SQLite holds non-secret settings.
 */
export function createAuthService(deps: AuthDeps) {
  const { db, secrets } = deps;
  const now = deps.now ?? (() => new Date());
  const store = createStore<AuthState>(() => INITIAL);
  const set = (patch: Partial<AuthState>) => store.setState(patch);

  let client: SakaiClient | null = null;
  let jar: CookieJar | null = null;
  let reauthInFlight: Promise<boolean> | null = null;
  let probePromise: Promise<unknown> = Promise.resolve();

  function attach(baseUrl: string): SakaiClient {
    if (client && client.baseUrl === baseUrl) return client;
    jar = deps.createJar(baseUrl);
    client = new SakaiClient({
      ...deps.clientOptions,
      baseUrl,
      jar,
      fetch: deps.fetch,
      reauth: () => service.reauth(),
    });
    return client;
  }

  async function persistSession(user: SakaiUser | null) {
    if (!client || !jar) return;
    await saveSession(secrets, {
      baseUrl: client.baseUrl,
      cookies: await jar.snapshot(),
      user,
      savedAt: now().toISOString(),
    });
  }

  async function readUser(c: SakaiClient): Promise<SakaiUser | null> {
    try {
      return mapUser(await fetchCurrentUser(c));
    } catch (e) {
      log.warn('could not read user profile', { reason: (e as Error).name });
      return null;
    }
  }

  /** Switching university (or leaving demo mode) must not mix old data with the new account. */
  function resetDataIfSwitching(newBaseUrl: string | null) {
    const prev = getSetting(db, 'baseUrl');
    const wasDemo = getBooleanSetting(db, 'demoMode');
    if (wasDemo || (prev && newBaseUrl && prev !== newBaseUrl)) clearAllData(db);
  }

  async function finishSignIn(c: SakaiClient, user: SakaiUser | null) {
    await persistSession(user);
    setSetting(db, 'baseUrl', c.baseUrl);
    set({
      status: 'signedIn',
      baseUrl: c.baseUrl,
      user,
      canSilentRelogin: (await loadCredentials(secrets)) !== null,
    });
    probePromise = service
      .probeNow()
      .catch((e) => log.warn('probe failed', { reason: (e as Error).name }));
  }

  const service = {
    store,
    getState: () => store.getState(),
    getClient: () => client,
    /** Resolves when a background capability probe (started by sign-in) has finished. */
    idle: () => probePromise,

    /** Launch: restore demo mode or a saved session. Offline launches trust the cached session. */
    async init() {
      try {
        if (getBooleanSetting(db, 'demoMode')) {
          set({ status: 'demo', baseUrl: null, user: null, canSilentRelogin: false });
          return;
        }
        const session = await loadSession(secrets);
        if (!session) {
          set({ ...INITIAL, status: 'signedOut' });
          return;
        }
        const c = attach(session.baseUrl);
        await jar?.restore(session.cookies);
        const canSilentRelogin = (await loadCredentials(secrets)) !== null;
        const signedIn = {
          status: 'signedIn' as const,
          baseUrl: session.baseUrl,
          user: session.user,
          canSilentRelogin,
        };

        let active: boolean;
        try {
          active = await c.checkSession();
        } catch {
          set(signedIn); // offline or server down: everything synced stays readable
          return;
        }
        if (active) set(signedIn);
        else if (await service.reauth()) return;
        else set({ ...signedIn, status: 'sessionExpired' });
      } catch (e) {
        log.error('auth init failed', { reason: (e as Error).name });
        set({ ...INITIAL, status: 'signedOut' });
      }
    },

    /** Onboarding: validate the address and test the connection. Never throws. */
    async connect(input: string): Promise<ConnectResult> {
      const norm = normalizeBaseUrl(input);
      if (!norm.ok) return { ok: false, message: norm.reason };
      try {
        const test = await testConnection(attach(norm.baseUrl));
        return { ok: true, baseUrl: norm.baseUrl, ...test };
      } catch (e) {
        return {
          ok: false,
          message:
            e instanceof NetworkError
              ? e.message
              : 'Could not connect to that address. Check it and try again.',
        };
      }
    },

    /** Strategy A. Throws InvalidCredentialsError / DirectLoginUnavailableError / NetworkError. */
    async signInDirect(input: {
      baseUrl: string;
      username: string;
      password: string;
      remember: boolean;
    }) {
      const norm = normalizeBaseUrl(input.baseUrl);
      if (!norm.ok) throw new Error(norm.reason);
      const c = attach(norm.baseUrl);
      await c.login(input.username.trim(), input.password);

      resetDataIfSwitching(c.baseUrl);
      if (input.remember)
        await saveCredentials(secrets, {
          username: input.username.trim(),
          password: input.password,
        });
      else await deleteCredentials(secrets);
      await finishSignIn(c, await readUser(c));
    },

    /** Strategy B: call when the login WebView reaches a logged-in page. Returns whether it worked. */
    async completeWebViewLogin(baseUrl: string): Promise<boolean> {
      const c = attach(baseUrl);
      await jar?.syncFromWebView();
      if (!(await c.checkSession())) return false;
      resetDataIfSwitching(c.baseUrl);
      await deleteCredentials(secrets); // no password is involved in browser login
      await finishSignIn(c, await readUser(c));
      return true;
    },

    /** Renews an expired session with saved credentials; otherwise marks the session expired. */
    reauth(): Promise<boolean> {
      reauthInFlight ??= (async () => {
        try {
          const creds = await loadCredentials(secrets);
          if (!client || !creds) {
            set({ status: 'sessionExpired' });
            return false;
          }
          await client.login(creds.username, creds.password);
          await persistSession(store.getState().user);
          set({ status: 'signedIn' });
          return true;
        } catch (e) {
          if (e instanceof InvalidCredentialsError) await deleteCredentials(secrets); // password changed
          set({
            status: 'sessionExpired',
            canSilentRelogin: (await loadCredentials(secrets)) !== null,
          });
          return false;
        } finally {
          reauthInFlight = null;
        }
      })();
      return reauthInFlight;
    },

    async enterDemo() {
      clearAllData(db);
      seedDemoData(db, now());
      set({ status: 'demo', baseUrl: null, user: null, canSilentRelogin: false });
    },

    /** Clears the session and saved credentials; local data stays unless `clearData` is true. */
    async signOut(opts: { clearData: boolean }) {
      await jar?.clear();
      await deleteSession(secrets);
      await deleteCredentials(secrets);
      if (opts.clearData || getBooleanSetting(db, 'demoMode')) clearAllData(db);
      else deleteSetting(db, 'capabilities');
      client = null;
      jar = null;
      set({ ...INITIAL, status: 'signedOut' });
    },

    /** Runs the capability probe against the signed-in instance and stores the report. */
    async probeNow(): Promise<CapabilityReport> {
      if (!client) throw new Error('Not connected to a Sakai server.');
      const report = await runProbe(client, now());
      setSetting(db, 'capabilities', JSON.stringify(report));
      return report;
    },

    getStoredReport(): CapabilityReport | null {
      const raw = getSetting(db, 'capabilities');
      try {
        return raw ? (JSON.parse(raw) as CapabilityReport) : null;
      } catch {
        return null;
      }
    },
  };

  return service;
}

export type AuthService = ReturnType<typeof createAuthService>;
