import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/**
 * Native: write the .ics to the cache and open the share sheet (Android: pick Google Calendar or
 * another calendar app; iOS: "Add to Calendar"). Returns a message to show, or null on success.
 */
export async function openIcs(
  ics: string,
  fileName = 'curly-fries-deadlines.ics',
): Promise<string | null> {
  if (!(await Sharing.isAvailableAsync())) return 'Sharing is not available on this device.';
  const file = new File(Paths.cache, fileName);
  if (file.exists) file.delete();
  file.create();
  file.write(ics);
  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/calendar',
    UTI: 'com.apple.ical.ics',
    dialogTitle: 'Add to calendar',
  });
  return null;
}
