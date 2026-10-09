import { handleProxy, type ProxyEnv } from './handler';
import { handleIcs } from './ics';

interface Env extends ProxyEnv {
  /** Static assets binding (the exported web app in dist/). */
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/**
 * Cloudflare Worker entry. `/proxy/*` goes to the Sakai proxy; everything else is the static web app
 * (normally served by the assets layer without invoking this code at all).
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/proxy/')) return handleProxy(request, env);
    if (pathname === '/ics') return handleIcs(request);
    return env.ASSETS.fetch(request);
  },
};
