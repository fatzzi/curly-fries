/**
 * `GET /ics?d=<data>` turns calendar data carried in the link back into a `text/calendar` response.
 *
 * Why: on an iPhone home-screen web app, Safari only offers "Add to Calendar" for a real HTTP
 * response with that content type, and the in-app browser it opens for links does not carry form
 * posts. So the page puts the whole (compressed) .ics into a plain link. `d` is the .ics compressed
 * with raw DEFLATE and base64url-encoded; `r` is the same without compression (older browsers).
 * Nothing is stored or logged.
 */

const MAX_ICS = 256 * 1024;

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function inflate(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_ICS) throw new Error('too large'); // no decompression bombs
    chunks.push(value);
  }
  return new TextDecoder().decode(
    chunks.reduce((acc, c) => {
      const out = new Uint8Array(acc.length + c.length);
      out.set(acc);
      out.set(c, acc.length);
      return out;
    }, new Uint8Array()),
  );
}

export async function handleIcs(request: Request): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 });
  }
  // A link opened from another website is refused; our own pages and opened links are fine.
  const site = request.headers.get('sec-fetch-site');
  if (site === 'cross-site') return new Response('Forbidden', { status: 403 });

  const url = new URL(request.url);
  let ics = '';
  try {
    const d = url.searchParams.get('d');
    const r = url.searchParams.get('r');
    if (d) ics = await inflate(fromBase64Url(d));
    else if (r) ics = new TextDecoder().decode(fromBase64Url(r));
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  if (
    ics.length > MAX_ICS ||
    !ics.startsWith('BEGIN:VCALENDAR') ||
    !ics.trimEnd().endsWith('END:VCALENDAR')
  ) {
    return new Response('Not a calendar file', { status: 400 });
  }
  return new Response(request.method === 'HEAD' ? null : ics, {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="curly-fries-deadlines.ics"',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
