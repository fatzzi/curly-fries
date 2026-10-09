/**
 * Normalizes the many timestamp shapes Sakai returns into UTC ISO strings:
 *  - epoch millis (number or numeric string); values below 1e11 are treated as seconds
 *  - `{ time: <millis>, display?: string }`
 *  - Sakai Time strings `yyyyMMddHHmmss` / `yyyyMMddHHmmssSSS` (UTC)
 *  - ISO-8601 strings
 * Returns null for anything missing or unparseable.
 */
export function toIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;

  if (typeof value === 'object') {
    const o = value as { time?: unknown; epochSecond?: unknown; nano?: unknown };
    // java.time.Instant serialised field by field (newer Sakai): { epochSecond, nano }
    if (typeof o.epochSecond === 'number') {
      return safeIso(
        o.epochSecond * 1000 + (typeof o.nano === 'number' ? Math.floor(o.nano / 1e6) : 0),
      );
    }
    return o.time === undefined ? null : toIso(o.time);
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return fromEpoch(value);
  }

  if (typeof value === 'string') {
    const s = value.trim();
    if (s === '') return null;

    if (/^\d{14}(\d{3})?$/.test(s)) {
      const y = Number(s.slice(0, 4));
      const mo = Number(s.slice(4, 6));
      const d = Number(s.slice(6, 8));
      const h = Number(s.slice(8, 10));
      const mi = Number(s.slice(10, 12));
      const se = Number(s.slice(12, 14));
      const ms = s.length === 17 ? Number(s.slice(14, 17)) : 0;
      return safeIso(Date.UTC(y, mo - 1, d, h, mi, se, ms));
    }
    // Epoch millis, or epoch seconds with a fraction (java.time.Instant as a decimal number).
    if (/^\d{9,13}(\.\d+)?$/.test(s)) return fromEpoch(Number(s));

    const parsed = Date.parse(s);
    return Number.isNaN(parsed) ? null : safeIso(parsed);
  }

  return null;
}

function fromEpoch(n: number): string | null {
  return safeIso(Math.abs(n) < 1e11 ? n * 1000 : n);
}

function safeIso(ms: number): string | null {
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
