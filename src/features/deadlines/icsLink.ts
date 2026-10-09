/** Base64url without padding. */
export function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function deflate(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * The `/ics` link carrying the calendar itself: `?d=` compressed (raw DEFLATE), or `?r=` uncompressed
 * where CompressionStream is missing. A month of deadlines compresses to a couple of kilobytes.
 */
export async function icsLink(ics: string, base = ''): Promise<string> {
  if (typeof CompressionStream !== 'undefined') {
    return `${base}/ics?d=${toBase64Url(await deflate(ics))}`;
  }
  return `${base}/ics?r=${toBase64Url(new TextEncoder().encode(ics))}`;
}
