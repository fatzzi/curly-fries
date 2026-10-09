import { Ionicons } from '@expo/vector-icons';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth';
import { Body, Card, Title } from '@/components/ui';
import type { DeadlineWithCourse } from '@/db';
import { SessionBanner } from '@/features/auth/SessionBanner';
import { DeadlineCard } from '@/features/deadlines/DeadlineCard';
import { groupDeadlines } from '@/features/deadlines/grouping';
import {
  useDashboard,
  useMarkAnnouncementRead,
  useNow,
  useSetDone,
} from '@/features/deadlines/hooks';
import { SyncStatus } from '@/features/sync/SyncStatus';
import { shortCourseName } from '@/lib/courseLabel';
import { htmlToText } from '@/lib/html';
import { getSyncEngine, useSync } from '@/sync';
import { tokens, useThemeColors } from '@/theme';

export default function HomeScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const user = useAuth((s) => s.user);
  const running = useSync((s) => s.running);
  const now = useNow();
  const { data } = useDashboard(now);
  const setDone = useSetDone();
  const [undo, setUndo] = useState<DeadlineWithCourse | null>(null);

  // The "Undo" bar disappears after a few seconds.
  useEffect(() => {
    if (!undo) return;
    const id = setTimeout(() => setUndo(null), 5000);
    return () => clearTimeout(id);
  }, [undo]);

  const markDone = (item: DeadlineWithCourse) => {
    setDone.mutate({ id: item.id, done: true });
    setUndo(item);
  };
  const groups = data ? groupDeadlines(data.deadlines, now) : [];

  return (
    <SafeAreaView className="flex-1 bg-canvas dark:bg-canvas-dark" edges={['top']}>
      <ScrollView
        contentContainerClassName="gap-4 p-4 pb-24"
        refreshControl={
          <RefreshControl
            refreshing={running}
            onRefresh={() => void getSyncEngine().run({ reason: 'manual' })}
          />
        }
      >
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1 gap-1">
            <Title>{user ? `Hi, ${user.displayName.split(' ')[0]}` : 'Home'}</Title>
            <Body>{format(now, 'EEEE, d MMMM')}</Body>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search everything"
            onPress={() => router.push('/search')}
            className="h-12 w-12 items-center justify-center rounded-full bg-surface active:opacity-80 dark:bg-surface-dark"
          >
            <Ionicons name="search" size={22} color={colors.ink} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add your own deadline"
            onPress={() => router.push('/deadline/new')}
            className="h-12 w-12 items-center justify-center rounded-full bg-fry-400 active:opacity-80"
          >
            <Ionicons name="add" size={26} color={tokens.light.ink} />
          </Pressable>
        </View>

        <SessionBanner />
        <SyncStatus lastSyncedAt={data?.lastSyncedAt ?? null} />

        {data && groups.length === 0 ? (
          <Card>
            <Text className="text-lg font-semibold text-ink dark:text-ink-dark">
              You&apos;re all caught up
            </Text>
            <Body>
              Nothing is due in your current courses. Pull down to sync, or tap + to add your own
              deadline.
            </Body>
          </Card>
        ) : null}

        {groups.map((g) => (
          <View key={g.key} accessibilityRole="list">
            <Text
              accessibilityRole="header"
              className={`mb-1 text-sm font-semibold uppercase tracking-wide ${
                g.key === 'overdue' ? 'text-ketchup' : 'text-ink-muted dark:text-ink-muted-dark'
              }`}
            >
              {g.title} · {g.items.length}
            </Text>
            {g.items.map((d) => (
              <DeadlineCard key={d.id} item={d} now={now} onDone={markDone} />
            ))}
          </View>
        ))}

        {data && data.newFiles.length > 0 ? (
          <View className="gap-2">
            <Text
              accessibilityRole="header"
              className="text-sm font-semibold uppercase tracking-wide text-ink-muted dark:text-ink-muted-dark"
            >
              Recently added files
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View className="flex-row gap-2">
                {data.newFiles.map((f) => (
                  <Pressable
                    key={f.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${f.name}`}
                    onPress={() => router.push(`/file/${encodeURIComponent(f.id)}`)}
                    className="w-44 gap-1 rounded-card bg-surface p-3 active:opacity-80 dark:bg-surface-dark"
                  >
                    <Ionicons name="document-outline" size={20} color={colors.inkMuted} />
                    <Text
                      numberOfLines={2}
                      className="text-sm font-medium text-ink dark:text-ink-dark"
                    >
                      {f.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </View>
        ) : null}

        {data && data.announcements.length > 0 ? (
          <Announcements items={data.announcements} />
        ) : null}
      </ScrollView>

      {undo ? (
        <View className="absolute inset-x-4 bottom-4 flex-row items-center justify-between gap-3 rounded-card bg-[#2B2118] px-4 py-3 dark:bg-[#FBF4E6]">
          <Text
            numberOfLines={1}
            accessibilityLiveRegion="polite"
            className="flex-1 text-sm text-white dark:text-[#2B2118]"
          >
            Marked “{undo.title}” done
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Undo"
            hitSlop={8}
            onPress={() => {
              setDone.mutate({ id: undo.id, done: false });
              setUndo(null);
            }}
          >
            <Text className="text-sm font-bold text-fry-300 dark:text-fry-600">Undo</Text>
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

type AnnouncementItem = NonNullable<
  ReturnType<typeof useDashboard>['data']
>['announcements'][number];

/** Latest announcements, collapsed; tapping one expands it and marks it read. */
function Announcements({ items }: { items: AnnouncementItem[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const markRead = useMarkAnnouncementRead();
  const unread = items.filter((a) => !a.isRead).length;
  return (
    <Card>
      <Text
        accessibilityRole="header"
        className="text-lg font-semibold text-ink dark:text-ink-dark"
      >
        Announcements{unread ? ` · ${unread} new` : ''}
      </Text>
      {items.map((a) => {
        const expanded = open === a.id;
        const course = a.courseTitle ? shortCourseName({ title: a.courseTitle }) : null;
        return (
          <Pressable
            key={a.id}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={`${a.isRead ? '' : 'New: '}${a.title}`}
            onPress={() => {
              setOpen(expanded ? null : a.id);
              if (!a.isRead) markRead.mutate(a.id);
            }}
            className="gap-1 border-t border-[#EADFCB] py-2 dark:border-[#3A3126]"
          >
            <View className="flex-row items-center gap-2">
              {!a.isRead ? <View className="h-2 w-2 rounded-full bg-fry-500" /> : null}
              <Text
                numberOfLines={expanded ? undefined : 1}
                className={`flex-1 text-base text-ink dark:text-ink-dark ${a.isRead ? '' : 'font-semibold'}`}
              >
                {a.title}
              </Text>
            </View>
            <Text className="text-xs text-ink-muted dark:text-ink-muted-dark">
              {[course, formatDistanceToNowStrict(new Date(a.createdAt), { addSuffix: true })]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {expanded ? (
              <Text selectable className="text-sm text-ink dark:text-ink-dark">
                {htmlToText(a.body)}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </Card>
  );
}
