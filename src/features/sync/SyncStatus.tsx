import { formatDistanceToNowStrict } from 'date-fns';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth';
import { getSyncEngine, useSync, type SyncState } from '@/sync';

const PHASE_LABEL: Record<SyncState['phase'], string> = {
  idle: 'Starting sync…',
  courses: 'Fetching courses…',
  deadlines: 'Fetching deadlines…',
  files: 'Fetching files',
  announcements: 'Fetching announcements…',
};

export function progressText(s: Pick<SyncState, 'phase' | 'done' | 'total' | 'label'>): string {
  if (s.phase === 'files' && s.total > 0) {
    return `${PHASE_LABEL.files} ${Math.min(s.done + 1, s.total)}/${s.total}${s.label ? ` · ${s.label}` : ''}`;
  }
  return PHASE_LABEL[s.phase];
}

/** Re-renders every minute so "Synced 5 min ago" stays true. */
function useMinuteTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);
}

/**
 * Sync state in one line: progress while running, "Synced 5 min ago" when idle, and a non-blocking
 * error with Retry when the last run failed or was partial. Session expiry is handled by SessionBanner.
 */
export function SyncStatus({ lastSyncedAt }: { lastSyncedAt: string | null }) {
  useMinuteTick();
  const status = useAuth((s) => s.status);
  const s = useSync((x) => x);
  const retry = () => void getSyncEngine().run({ reason: 'manual' });

  if (s.running) {
    return (
      <View
        accessibilityLiveRegion="polite"
        className="flex-row items-center gap-2 rounded-card bg-fry-100 px-4 py-3 dark:bg-fry-700"
      >
        <ActivityIndicator />
        <Text numberOfLines={1} className="flex-1 text-sm text-ink dark:text-ink-dark">
          {progressText(s)}
        </Text>
      </View>
    );
  }

  const failed = s.last && s.last.status !== 'success' && s.last.errorKind !== 'auth';
  return (
    <View className="gap-2">
      <Text className="text-sm text-ink-muted dark:text-ink-muted-dark">
        {status === 'demo'
          ? 'Demo data'
          : lastSyncedAt
            ? `Synced ${formatDistanceToNowStrict(new Date(lastSyncedAt), { addSuffix: true })}`
            : 'Not synced yet'}
      </Text>
      {failed && s.last?.error ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${s.last.error} Retry`}
          onPress={retry}
          className="min-h-[44px] flex-row items-center justify-between gap-3 rounded-card bg-fry-100 px-4 py-2 dark:bg-fry-700"
        >
          <Text className="flex-1 text-sm text-ink dark:text-ink-dark">{s.last.error}</Text>
          <Text className="text-sm font-semibold text-fry-600 dark:text-fry-300">Retry</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
