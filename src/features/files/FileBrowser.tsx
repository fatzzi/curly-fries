import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import type { FileRow } from '@/db/schema';
import type { FileKind } from '@/domain';
import { useThemeColors } from '@/theme';

import { breadcrumbs, filesUnder, formatBytes, isSlides, sortFiles, type SortBy } from './browse';
import { getDownloadManager, useDownloads } from './index';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export const KIND_ICON: Record<FileKind, IconName> = {
  folder: 'folder-outline',
  pdf: 'document-text-outline',
  ppt: 'easel-outline',
  doc: 'document-outline',
  other: 'document-attach-outline',
};

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={`min-h-[36px] justify-center rounded-full border px-3 ${
        selected
          ? 'border-fry-500 bg-fry-100 dark:bg-fry-700'
          : 'border-[#EADFCB] dark:border-[#3A3126]'
      }`}
    >
      <Text className="text-sm text-ink dark:text-ink-dark">{label}</Text>
    </Pressable>
  );
}

/** Download state button on a file row: download, in progress (tap to cancel), or on the device. */
function DownloadButton({ file }: { file: FileRow }) {
  const colors = useThemeColors();
  const job = useDownloads((s) => s.jobs.find((j) => j.fileId === file.id));
  const busy = job?.status === 'queued' || job?.status === 'downloading';
  const dm = getDownloadManager();
  if (file.localPath) {
    return (
      <View accessibilityLabel="Downloaded" className="h-11 w-11 items-center justify-center">
        <Ionicons name="checkmark-circle" size={22} color="#2F9E44" />
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy ? `Cancel download of ${file.name}` : `Download ${file.name}`}
      onPress={() => (busy ? dm.cancel(file.id) : dm.enqueue([file.id]))}
      hitSlop={6}
      className="h-11 w-11 items-center justify-center"
    >
      {busy ? (
        <ActivityIndicator />
      ) : job?.status === 'failed' ? (
        <Ionicons name="alert-circle-outline" size={22} color="#D8392B" />
      ) : (
        <Ionicons name="cloud-download-outline" size={22} color={colors.inkMuted} />
      )}
    </Pressable>
  );
}

function FileRowView({
  file,
  onOpen,
  isNew,
}: {
  file: FileRow;
  onOpen: () => void;
  isNew: boolean;
}) {
  const colors = useThemeColors();
  const folder = file.kind === 'folder';
  const meta = folder
    ? null
    : [
        formatBytes(file.size),
        file.modifiedAt ? format(new Date(file.modifiedAt), 'd MMM yyyy') : null,
        file.source === 'lessons' || file.source === 'both' ? 'Lessons' : null,
      ]
        .filter(Boolean)
        .join(' · ');
  return (
    <View className="flex-row items-center gap-2 rounded-card bg-surface pl-3 dark:bg-surface-dark">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${folder ? 'Folder' : 'File'} ${file.name}${isNew ? ', new' : ''}${file.localPath ? ', downloaded' : ''}`}
        onPress={onOpen}
        className="min-h-[56px] flex-1 flex-row items-center gap-3 py-2 active:opacity-70"
      >
        <Ionicons name={KIND_ICON[file.kind]} size={24} color={colors.inkMuted} />
        <View className="flex-1">
          <View className="flex-row items-center gap-1.5">
            {isNew ? <View className="h-2 w-2 rounded-full bg-fry-500" /> : null}
            <Text numberOfLines={2} className="flex-1 text-base text-ink dark:text-ink-dark">
              {file.name}
            </Text>
          </View>
          {meta ? (
            <Text className="text-xs text-ink-muted dark:text-ink-muted-dark">{meta}</Text>
          ) : null}
        </View>
        {folder ? <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} /> : null}
      </Pressable>
      {folder ? <View className="w-2" /> : <DownloadButton file={file} />}
    </View>
  );
}

/**
 * A course's files as a folder tree. Opening a file goes to the viewer (which downloads it if needed);
 * the round button downloads without opening. Badges show files new since the last visit.
 */
export function FileBrowser({ files }: { files: FileRow[] }) {
  const router = useRouter();
  // Files that were new when the course was opened keep their badge for this visit.
  const [newIds] = useState(() => new Set(files.filter((f) => f.isNew).map((f) => f.id)));
  const colors = useThemeColors();
  const [folderId, setFolderId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('name');
  const [slidesOnly, setSlidesOnly] = useState(false);
  const jobs = useDownloads((s) => s.jobs);
  const dm = getDownloadManager();

  const byId = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);
  const crumbs = breadcrumbs(folderId, byId);
  const q = query.trim().toLowerCase();

  const visible = useMemo(() => {
    let list = q
      ? files.filter((f) => f.kind !== 'folder' && f.name.toLowerCase().includes(q))
      : files.filter((f) => f.parentId === folderId);
    if (slidesOnly) list = list.filter((f) => f.kind === 'folder' || isSlides(f));
    return sortFiles(list, sortBy);
  }, [files, folderId, q, slidesOnly, sortBy]);

  // "Download all" covers this folder and its subfolders (respecting the slides filter).
  const scope = useMemo(() => {
    const all = q ? visible.filter((f) => f.kind !== 'folder') : filesUnder(folderId, files);
    return slidesOnly ? all.filter(isSlides) : all;
  }, [files, folderId, q, slidesOnly, visible]);
  const missing = scope.filter((f) => !f.localPath);
  const scopeIds = new Set(scope.map((f) => f.id));
  const active = jobs.filter(
    (j) => scopeIds.has(j.fileId) && (j.status === 'queued' || j.status === 'downloading'),
  );

  if (files.length === 0) {
    return (
      <Text className="text-base text-ink-muted dark:text-ink-muted-dark">
        No files in this course yet.
      </Text>
    );
  }

  return (
    <View className="gap-3">
      <TextInput
        accessibilityLabel="Search files in this course"
        placeholder="Search files"
        placeholderTextColor={colors.inkMuted}
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        autoCapitalize="none"
        className="min-h-[44px] rounded-card border border-[#EADFCB] bg-surface px-3 text-base text-ink dark:border-[#3A3126] dark:bg-surface-dark dark:text-ink-dark"
      />
      <View className="flex-row flex-wrap gap-2">
        <Chip label="Name" selected={sortBy === 'name'} onPress={() => setSortBy('name')} />
        <Chip label="Newest" selected={sortBy === 'date'} onPress={() => setSortBy('date')} />
        <Chip label="Slides only" selected={slidesOnly} onPress={() => setSlidesOnly((v) => !v)} />
      </View>

      {!q ? (
        <View className="flex-row flex-wrap items-center gap-1">
          <Pressable accessibilityRole="button" onPress={() => setFolderId(null)} hitSlop={6}>
            <Text className="text-sm font-semibold text-fry-600 dark:text-fry-300">All files</Text>
          </Pressable>
          {crumbs.map((c, i) => (
            <View key={c.id} className="flex-row items-center gap-1">
              <Ionicons name="chevron-forward" size={14} color={colors.inkMuted} />
              <Pressable
                accessibilityRole="button"
                onPress={() => setFolderId(c.id)}
                disabled={i === crumbs.length - 1}
                hitSlop={6}
              >
                <Text
                  numberOfLines={1}
                  className={`max-w-[180px] text-sm ${
                    i === crumbs.length - 1
                      ? 'text-ink dark:text-ink-dark'
                      : 'font-semibold text-fry-600 dark:text-fry-300'
                  }`}
                >
                  {c.name}
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {active.length > 0 ? (
        <View className="flex-row items-center justify-between gap-3 rounded-card bg-fry-100 px-4 py-2 dark:bg-fry-700">
          <Text className="flex-1 text-sm text-ink dark:text-ink-dark">
            Downloading {active.length} file{active.length > 1 ? 's' : ''}…
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel downloads"
            onPress={() => active.forEach((j) => dm.cancel(j.fileId))}
            hitSlop={8}
          >
            <Text className="text-sm font-semibold text-fry-600 dark:text-fry-300">Cancel</Text>
          </Pressable>
        </View>
      ) : missing.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => dm.enqueue(missing.map((f) => f.id))}
          className="min-h-[44px] flex-row items-center justify-center gap-2 rounded-card border border-fry-400 px-4"
        >
          <Ionicons name="cloud-download-outline" size={18} color={colors.ink} />
          <Text className="text-sm font-semibold text-ink dark:text-ink-dark">
            Download {missing.length === scope.length ? 'all' : 'the rest'} ({missing.length})
            {q ? ' found' : folderId ? ' in this folder' : ''}
          </Text>
        </Pressable>
      ) : scope.length > 0 ? (
        <Text className="text-sm text-ink-muted dark:text-ink-muted-dark">
          ✓ All {scope.length} files here are on this device.
        </Text>
      ) : null}

      {visible.length === 0 ? (
        <Text className="text-base text-ink-muted dark:text-ink-muted-dark">
          {q ? 'No files match.' : 'This folder is empty.'}
        </Text>
      ) : (
        <View className="gap-2">
          {visible.map((f) => (
            <FileRowView
              key={f.id}
              file={f}
              isNew={newIds.has(f.id)}
              onOpen={() =>
                f.kind === 'folder'
                  ? (setFolderId(f.id), setQuery(''))
                  : router.push(`/file/${encodeURIComponent(f.id)}`)
              }
            />
          ))}
        </View>
      )}
    </View>
  );
}
