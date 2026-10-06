/**
 * Minimal logger. Never pass cookies, passwords, file contents or raw API values:
 * log shapes (field paths, counts), not data.
 */
type Level = 'debug' | 'info' | 'warn' | 'error';

type Sink = (level: Level, message: string, meta?: Record<string, unknown>) => void;

let sink: Sink = (level, message, meta) => {
  if (level === 'debug') return;
  const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.info;
  if (meta) fn(`[curly-fries] ${message}`, meta);
  else fn(`[curly-fries] ${message}`);
};

export function setLogSink(next: Sink) {
  sink = next;
}

export const log = {
  debug: (m: string, meta?: Record<string, unknown>) => sink('debug', m, meta),
  info: (m: string, meta?: Record<string, unknown>) => sink('info', m, meta),
  warn: (m: string, meta?: Record<string, unknown>) => sink('warn', m, meta),
  error: (m: string, meta?: Record<string, unknown>) => sink('error', m, meta),
};
