/**
 * Web: post the .ics to the Worker's `/ics` echo and open the response in a new view. On iPhone,
 * Safari recognises the `text/calendar` response and offers "Add All" to the Calendar app (with the
 * alarms, which act as reminders since web apps cannot schedule notifications). Desktop browsers
 * download or open the file. Nothing is stored on the server.
 */
export async function openIcs(ics: string): Promise<string | null> {
  if (typeof document === 'undefined') return 'Not available here.';
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = '/ics';
  form.target = '_blank';
  form.style.display = 'none';
  const field = document.createElement('textarea');
  field.name = 'ics';
  field.value = ics;
  form.appendChild(field);
  document.body.appendChild(form);
  form.submit();
  form.remove();
  return null;
}
