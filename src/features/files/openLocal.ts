import * as Sharing from 'expo-sharing';

import type { FileRow } from '@/db/schema';

/** In-app PDF viewing on native comes later; for now every type opens in another app. */
export const hasInAppPdfViewer = false;

/**
 * Opens a downloaded file in another app via the system sheet ("Open in…": Books/Files on iOS, a PDF
 * or Office app on Android). Returns a message to show, or null.
 */
export async function openLocal(file: FileRow): Promise<string | null> {
  if (!file.localPath) return 'This file is not downloaded yet.';
  if (!(await Sharing.isAvailableAsync())) return 'Opening files is not available on this device.';
  try {
    await Sharing.shareAsync(file.localPath, {
      mimeType: file.mimeType ?? undefined,
      dialogTitle: file.name,
    });
    return null;
  } catch {
    return 'No app could open this file.';
  }
}
