/**
 * `POST /ics` echoes a calendar file back as `text/calendar`.
 *
 * Why: on an iPhone home-screen web app, Safari only offers "Add to Calendar" for a real HTTP response
 * with that content type; a file generated in the page (blob/data URL) is not reliably accepted. The
 * page builds the .ics itself and posts it here; nothing is stored or logged.
 */

const MAX_BYTES = 256 * 1024;

export async function handleIcs(request: Request): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const self = new URL(request.url);
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  // Only our own pages may use it (a form post sends Origin; "none" = typed/opened directly).
  if ((site && site !== 'same-origin') || (origin && origin !== self.origin)) {
    return new Response('Forbidden', { status: 403 });
  }
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_BYTES) return new Response('Too large', { status: 413 });

  // A plain HTML form posts application/x-www-form-urlencoded.
  let ics = '';
  try {
    ics = new URLSearchParams(await request.text()).get('ics') ?? '';
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  if (
    !ics.startsWith('BEGIN:VCALENDAR') ||
    !ics.trimEnd().endsWith('END:VCALENDAR') ||
    ics.length > MAX_BYTES
  ) {
    return new Response('Not a calendar file', { status: 400 });
  }
  return new Response(ics, {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="curly-fries-deadlines.ics"',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
