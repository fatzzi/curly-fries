/**
 * Allow-list HTML sanitizer for Sakai descriptions and announcements.
 * Output keeps only simple formatting tags with no attributes (links keep a validated http(s) href),
 * so it is safe to feed into a rich-text renderer. Everything else is dropped; text is kept.
 */
const ALLOWED = new Set([
  'p',
  'br',
  'b',
  'strong',
  'i',
  'em',
  'u',
  'ul',
  'ol',
  'li',
  'a',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'code',
  'pre',
  'blockquote',
]);
const DROP_WITH_CONTENT =
  /<(script|style|iframe|object|embed|noscript|template)\b[\s\S]*?<\/\1\s*>/gi;
const COMMENTS = /<!--[\s\S]*?-->/g;
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
const HREF = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i;

export function sanitizeHtml(input: string | null | undefined): string {
  if (!input) return '';
  let html = input.replace(COMMENTS, '').replace(DROP_WITH_CONTENT, '');
  // Unterminated script/style: drop everything from the opening tag on.
  html = html.replace(/<(script|style|iframe|object|embed)\b[\s\S]*$/i, '');

  html = html.replace(TAG, (_m, closing: string, rawName: string, attrs: string) => {
    const name = rawName.toLowerCase();
    if (!ALLOWED.has(name)) return '';
    if (closing) return `</${name}>`;
    if (name === 'a') {
      const m = HREF.exec(attrs);
      const href = (m?.[2] ?? m?.[3] ?? m?.[4] ?? '').trim();
      return /^https?:\/\//i.test(href) ? `<a href="${href.replace(/"/g, '&quot;')}">` : '<a>';
    }
    return `<${name}>`;
  });

  // Any '<' left over is not part of a recognised tag; neutralise it.
  return html.replace(/<(?![/a-zA-Z])/g, '&lt;').trim();
}

/** Plain-text preview (for search and notification bodies). */
export function htmlToText(input: string | null | undefined): string {
  return sanitizeHtml(input)
    .replace(/<\/(p|li|h[1-6]|blockquote|pre)>|<br>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
