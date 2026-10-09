import { format } from 'date-fns';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth';
import { Body, Card, Title } from '@/components/ui';
import { SessionBanner } from '@/features/auth/SessionBanner';
import { SyncStatus } from '@/features/sync/SyncStatus';
import { useSyncedSummary } from '@/features/sync/useSyncedSummary';
import { getSyncEngine, useSync } from '@/sync';

/**
 * Phase 4 Home: sync status, pull-to-refresh, and a short summary of what is stored on the device.
 * The full dashboard (grouped deadlines, swipe to done, recent files) arrives in Phase 5.
 */
export default function HomeScreen() {
  const user = useAuth((s) => s.user);
  const running = useSync((s) => s.running);
  const { data } = useSyncedSummary();
  const refresh = () => void getSyncEngine().run({ reason: 'manual' });

  return (
    <SafeAreaView className="flex-1 bg-canvas dark:bg-canvas-dark" edges={['top']}>
      <ScrollView
        contentContainerClassName="gap-4 p-4 pb-8"
        refreshControl={<RefreshControl refreshing={running} onRefresh={refresh} />}
      >
        <View className="gap-1">
          <Title>{user ? `Hi, ${user.displayName.split(' ')[0]}` : 'Home'}</Title>
          <Body>{format(new Date(), 'EEEE, d MMMM')}</Body>
        </View>

        <SessionBanner />
        <SyncStatus lastSyncedAt={data?.lastSyncedAt ?? null} />

        {data ? (
          <>
            <Card>
              <Text className="text-lg font-semibold text-ink dark:text-ink-dark">Upcoming</Text>
              {data.upcoming.length === 0 ? (
                <Body>Nothing due. Pull down to sync.</Body>
              ) : (
                data.upcoming.map((d) => (
                  <View key={d.id} className="flex-row items-center gap-3 py-1">
                    <View style={{ backgroundColor: d.color }} className="h-8 w-1.5 rounded-full" />
                    <View className="flex-1">
                      <Text
                        numberOfLines={1}
                        className="text-base font-medium text-ink dark:text-ink-dark"
                      >
                        {d.title}
                      </Text>
                      <Text
                        numberOfLines={1}
                        className="text-sm text-ink-muted dark:text-ink-muted-dark"
                      >
                        {[d.course, format(new Date(d.dueAt), 'EEE d MMM, h:mm a')]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </Card>

            <Card>
              <Text className="text-lg font-semibold text-ink dark:text-ink-dark">
                On this device
              </Text>
              <Body>
                {data.courses} courses · {data.pendingCount} upcoming deadlines · {data.newFiles}{' '}
                new files · {data.unreadAnnouncements} unread announcements
              </Body>
            </Card>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
