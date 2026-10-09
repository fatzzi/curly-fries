import type { ClientOptions } from '@/sakai/client';
import type { CookieJar } from '@/sakai/cookies';
import { ProxyCookieJar } from '@/sakai/proxyCookieJar';

import { appSecretStore } from './secureStore';

/**
 * Web: Sakai can't be called from a browser directly, so every request goes through the Worker proxy
 * on this site's own origin (`/proxy/...`), and the session cookie travels in a header the jar manages.
 */
export const platformDeps = {
  secrets: appSecretStore,
  createJar: (_baseUrl: string): CookieJar => new ProxyCookieJar(),
  clientOptions: { fetchBase: `${window.location.origin}/proxy` } as Partial<ClientOptions>,
  supportsBrowserLogin: false,
};
