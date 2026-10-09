import { icsLink } from './icsLink';

/** Links longer than this risk being cut off by browsers or servers. */
const MAX_URL = 12_000;

/**
 * Web: open a link to the Worker's `/ics` route with the calendar packed into the link. On iPhone,
 * Safari recognises the `text/calendar` response and offers "Add All" to the Calendar app (the alerts
 * act as reminders, since web apps cannot schedule notifications). Nothing is stored on the server.
 */
export async function openIcs(ics: string): Promise<string | null> {
  if (typeof document === 'undefined') return 'Not available here.';
  const href = await icsLink(ics);
  if (href.length > MAX_URL) return 'Too many deadlines to export at once.';
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  return null;
}
