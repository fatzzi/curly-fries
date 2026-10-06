import type { SakaiClient } from './client';
import { isHtmlResponse } from './client';
import { paths } from './endpoints/paths';

export interface ConnectionTest {
  reachable: boolean;
  /** Heuristic: the server answers like a Sakai Entity Broker. */
  looksLikeSakai: boolean;
  methods: {
    /** The local login form is served by this host (so in-app password login is likely to work). */
    direct: boolean;
    /** Browser login (WebView) always works for password and SSO logins. */
    browser: true;
  };
  recommended: 'direct' | 'browser';
}

/**
 * Pre-login checks: is the server reachable, does it look like Sakai, and does it offer a local
 * username/password form? SSO-only instances redirect `/portal/xlogin` elsewhere or have no form.
 * Throws NetworkError/TimeoutError when the host can't be reached at all.
 */
export async function testConnection(client: SakaiClient): Promise<ConnectionTest> {
  const session = await client.getRaw(paths.sessionCurrent);
  let looksLikeSakai = false;
  if (!isHtmlResponse(session) && session.status >= 200 && session.status < 300) {
    try {
      const j = JSON.parse(session.text) as unknown;
      looksLikeSakai =
        typeof j === 'object' && j !== null && ('active' in j || 'userId' in j || 'id' in j);
    } catch {
      /* not JSON */
    }
  }

  let direct = false;
  try {
    const form = await client.getRaw(paths.loginForm);
    const sameHost = new URL(form.url).hostname === new URL(client.baseUrl).hostname;
    direct = form.status === 200 && sameHost && /type=["']?password/i.test(form.text);
    looksLikeSakai ||= form.status === 200 && /sakai/i.test(form.text);
  } catch {
    /* the form is optional */
  }

  return {
    reachable: true,
    looksLikeSakai,
    methods: { direct, browser: true },
    recommended: direct ? 'direct' : 'browser',
  };
}
