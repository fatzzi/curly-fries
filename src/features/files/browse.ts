import type { FileKind } from '@/domain';

export interface BrowsableFile {
  id: string;
  parentId: string | null;
  name: string;
  kind: FileKind;
  modifiedAt: string | null;
}

export type SortBy = 'name' | 'date';

/** Folders first; then by name (natural: "Week 2" before "Week 10") or newest first. */
export function sortFiles<T extends BrowsableFile>(items: T[], by: SortBy): T[] {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return [...items].sort((a, b) => {
    const fa = a.kind === 'folder' ? 0 : 1;
    const fb = b.kind === 'folder' ? 0 : 1;
    if (fa !== fb) return fa - fb;
    if (by === 'date' && a.kind !== 'folder') {
      const d = (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? '');
      if (d !== 0) return d;
    }
    return collator.compare(a.name, b.name);
  });
}

/** "Slides only": PDFs and PowerPoint files. */
export const isSlides = (f: { kind: FileKind }) => f.kind === 'pdf' || f.kind === 'ppt';

/** Path from the course root to `folderId` (excluding the root), for breadcrumbs. */
export function breadcrumbs<T extends BrowsableFile>(
  folderId: string | null,
  byId: Map<string, T>,
): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  let cur = folderId ? byId.get(folderId) : undefined;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}

/** All non-folder files inside `folderId` (null = the whole course), including subfolders. */
export function filesUnder<T extends BrowsableFile>(folderId: string | null, all: T[]): T[] {
  if (folderId === null) return all.filter((f) => f.kind !== 'folder');
  const children = new Map<string | null, T[]>();
  for (const f of all) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f]);
  const out: T[] = [];
  const stack = [folderId];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const c of children.get(id) ?? []) {
      if (c.kind === 'folder') stack.push(c.id);
      else out.push(c);
    }
  }
  return out;
}

export function formatBytes(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}
