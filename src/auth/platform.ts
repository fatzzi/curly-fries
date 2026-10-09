import type { ClientOptions } from '@/sakai/client';
import type { CookieJar } from '@/sakai/cookies';
import { NativeCookieJar } from '@/sakai/nativeCookieJar';

import { appSecretStore } from './secureStore';

/** Native (iOS/Android): talk to Sakai directly, cookies live in the OS networking stack. */
export const platformDeps = {
  secrets: appSecretStore,
  createJar: (baseUrl: string): CookieJar => new NativeCookieJar(baseUrl),
  clientOptions: {} as Partial<ClientOptions>,
  /** Browser login (WebView) exists on native only. */
  supportsBrowserLogin: true,
};
