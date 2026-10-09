/**
 * Finds the username/password form on a Sakai login page (`/portal/xlogin`) so the app can sign in
 * the way a browser does: POST the form's fields to its action URL. Regex-based on purpose (no DOM
 * on React Native); it only needs to cope with a plain, server-rendered form.
 */
export interface LoginForm {
  /** Absolute URL the form posts to. */
  action: string;
  /** Hidden fields and the submit button, to be sent back unchanged. */
  fields: Record<string, string>;
  userField: string;
  passField: string;
}

const ATTR = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(ATTR)) {
    out[(m[1] ?? '').toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

export function parseLoginForm(html: string, pageUrl: string): LoginForm | null {
  for (const formMatch of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const form = attributes(formMatch[1] ?? '');
    if ((form.method ?? 'get').toLowerCase() !== 'post') continue;

    const fields: Record<string, string> = {};
    let userField: string | null = null;
    let passField: string | null = null;
    let submitTaken = false;

    for (const inputMatch of (formMatch[2] ?? '').matchAll(/<input\b[^>]*>/gi)) {
      const input = attributes(inputMatch[0]);
      const name = input.name;
      if (!name) continue;
      const type = (input.type ?? 'text').toLowerCase();
      if (type === 'password') passField ??= name;
      else if (type === 'hidden') fields[name] = input.value ?? '';
      else if (type === 'submit') {
        if (!submitTaken) fields[name] = input.value ?? '';
        submitTaken = true;
      } else if (['text', 'email', 'tel', 'search'].includes(type)) userField ??= name;
    }

    if (!userField || !passField) continue;
    try {
      return {
        action: new URL(form.action || pageUrl, pageUrl).href,
        fields,
        userField,
        passField,
      };
    } catch {
      return null;
    }
  }
  return null;
}
