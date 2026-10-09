import { Platform, Share } from 'react-native';

/**
 * Shares text via the OS share sheet. In browsers without the Web Share API (desktop) it copies the
 * text to the clipboard instead. Returns a short message describing what happened.
 */
export async function shareText(text: string): Promise<string> {
  if (Platform.OS !== 'web') {
    await Share.share({ message: text });
    return 'Shared.';
  }
  const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
  if (typeof nav.share === 'function') {
    try {
      await nav.share({ text });
      return 'Shared.';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'Cancelled.';
      // fall through to the clipboard
    }
  }
  await navigator.clipboard.writeText(text);
  return 'Copied to the clipboard.';
}
