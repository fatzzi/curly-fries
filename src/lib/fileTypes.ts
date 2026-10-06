import type { FileKind } from '@/domain';

const PPT_EXT = new Set(['ppt', 'pptx', 'pps', 'ppsx', 'odp', 'key']);
const DOC_EXT = new Set(['doc', 'docx', 'odt', 'rtf', 'txt', 'md']);

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 && i < name.length - 1 ? name.slice(i + 1).toLowerCase() : '';
}

/** Classifies a file by MIME type first, then by file extension. */
export function classifyFile(name: string, mimeType?: string | null): FileKind {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('collection')) return 'folder';
  if (mime === 'application/pdf') return 'pdf';
  if (
    mime.includes('presentationml') ||
    mime.includes('powerpoint') ||
    mime.includes('opendocument.presentation')
  ) {
    return 'ppt';
  }
  if (
    mime.includes('wordprocessingml') ||
    mime === 'application/msword' ||
    mime.includes('opendocument.text') ||
    mime === 'text/plain'
  ) {
    return 'doc';
  }

  const ext = extensionOf(name);
  if (ext === 'pdf') return 'pdf';
  if (PPT_EXT.has(ext)) return 'ppt';
  if (DOC_EXT.has(ext)) return 'doc';
  return 'other';
}

/** "Slides only" filter in the files view. */
export function isSlideKind(kind: FileKind): boolean {
  return kind === 'pdf' || kind === 'ppt';
}
