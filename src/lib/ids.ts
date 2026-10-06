/** Short random id for local-only records (manual deadlines). Not for security use. */
export function newId(prefix: string): string {
  return `${prefix}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
