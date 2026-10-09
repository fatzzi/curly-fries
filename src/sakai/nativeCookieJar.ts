import CookieManager from '@preeternal/react-native-cookie-manager';
import { Platform } from 'react-native';

import type { CookieJar, StoredCookie } from './cookies';

/**
 * The app's cookie jar. React Native's networking layer stores cookies natively and attaches them to
 * `fetch` automatically, so `attach()` does nothing. This jar only reads and writes that native
 * store: to persist the session in SecureStore, restore it at launch, copy cookies out of the login
 * WebView on iOS (WKWebView keeps its own store), and build a header for file downloads.
 *
 * NOT exercised by unit tests (needs a device); verify with a real login in Phase 3.
 */
export class NativeCookieJar implements CookieJar {
  constructor(private readonly baseUrl: string) {}

  /** Native networking attaches cookies itself. */
  async attach() {}

  capture() {}

  async downloadHeader() {
    const header = await CookieManager.getCookieHeader(this.baseUrl);
    return header || null;
  }

  async snapshot(): Promise<StoredCookie[]> {
    const cookies = await CookieManager.getAsArray(this.baseUrl);
    return cookies.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      expires: c.expires,
      secure: c.secure,
      httpOnly: c.httpOnly,
    }));
  }

  async restore(cookies: StoredCookie[]) {
    const host = new URL(this.baseUrl).hostname;
    for (const c of cookies) {
      await CookieManager.set(this.baseUrl, {
        name: c.name,
        value: c.value,
        domain: c.domain || host,
        path: c.path || '/',
        expires: c.expires,
        secure: c.secure ?? this.baseUrl.startsWith('https:'),
        httpOnly: c.httpOnly,
      });
    }
  }

  /** iOS: copy cookies from the WebView's WebKit store into the Foundation store `fetch` uses. */
  async syncFromWebView() {
    if (Platform.OS !== 'ios') return; // Android: WebView and fetch share one cookie store
    const webKit = await CookieManager.getAsArray(this.baseUrl, { iosCookieStore: 'webKit' });
    await this.restore(
      webKit.map((c) => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        expires: c.expires,
        secure: c.secure,
        httpOnly: c.httpOnly,
      })),
    );
  }

  async clear() {
    await CookieManager.clearAllStores();
  }
}
