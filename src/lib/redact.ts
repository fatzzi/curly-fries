/**
 * Masks personal data in raw Sakai responses before the user shares them from the debug screen.
 * Structure, keys, ids and types stay intact so the shapes can still be checked.
 */
const SENSITIVE_KEYS =
  /^(email|displayName|firstName|lastName|userEid|eid|userId|createdByDisplayName|creator|owner|siteOwner|sortName|password|token|cookie|jsessionid)$/i;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
export const REDACTED = '«redacted»';

function walk(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(walk);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        SENSITIVE_KEYS.test(k) && typeof v === 'string' ? REDACTED : walk(v),
      ]),
    );
  }
  return typeof value === 'string' ? value.replace(EMAIL, REDACTED) : value;
}

export function redact(text: string): string {
  try {
    return JSON.stringify(walk(JSON.parse(text)), null, 2);
  } catch {
    return text.replace(EMAIL, REDACTED); // HTML / plain text: emails only
  }
}
