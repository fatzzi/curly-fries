import { Directory, File, Paths } from 'expo-file-system';

/**
 * Native file storage for downloads: app documents/downloads/. `localPath` in the database is the
 * file URI, so it can be handed straight to the share sheet / other apps.
 */

const dir = () => new Directory(Paths.document, 'downloads');

function safeName(fileId: string, name: string): string {
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(name)?.[0] ?? '';
  const base = name
    .replace(/\.[A-Za-z0-9]{1,8}$/, '')
    .replace(/[^A-Za-z0-9 _.-]/g, '_')
    .slice(0, 60);
  // Short hash of the id keeps two files with the same name apart.
  let h = 0;
  for (let i = 0; i < fileId.length; i++) h = (h * 31 + fileId.charCodeAt(i)) | 0;
  return `${base}-${(h >>> 0).toString(36)}${ext}`;
}

export async function saveDownload(
  fileId: string,
  name: string,
  data: ArrayBuffer,
  _mimeType: string | null,
): Promise<string> {
  const d = dir();
  if (!d.exists) d.create({ intermediates: true });
  const file = new File(d, safeName(fileId, name));
  if (file.exists) file.delete();
  file.create();
  file.write(new Uint8Array(data));
  return file.uri;
}

export async function removeDownload(localPath: string): Promise<void> {
  try {
    const f = new File(localPath);
    if (f.exists) f.delete();
  } catch {
    /* already gone */
  }
}

export async function clearDownloads(): Promise<void> {
  const d = dir();
  if (d.exists) d.delete();
}

/** Native viewers take the URI; there is no Blob to read. */
export async function readDownload(_localPath: string): Promise<Blob | null> {
  return null;
}
