import type { FileRow } from '@/db/schema';

import { readDownload } from './storage';

/** PDFs open in the app's own viewer (pdf.js). */
export const hasInAppPdfViewer = true;

/**
 * Non-PDF files: hand the downloaded copy to the iPhone share sheet ("Open in Word", "Save to Files"…)
 * when the browser supports sharing files; otherwise download it. Returns a message, or null.
 */
export async function openLocal(file: FileRow): Promise<string | null> {
  if (!file.localPath) return 'This file is not downloaded yet.';
  const blob = await readDownload(file.localPath);
  if (!blob) return 'The downloaded copy is missing. Download it again.';
  const asFile = new File([blob], file.name, { type: blob.type || 'application/octet-stream' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [asFile] })) {
    try {
      await nav.share({ files: [asFile], title: file.name });
      return null;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return null; // the user closed the sheet
    }
  }
  const url = URL.createObjectURL(asFile);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return null;
}
