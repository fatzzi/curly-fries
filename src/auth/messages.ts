import { SakaiError } from '@/sakai/errors';

/** User-facing text for a failed sign-in or request. Never includes server-supplied content. */
export function describeError(e: unknown): string {
  if (e instanceof SakaiError) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return 'Something went wrong. Please try again.';
}
