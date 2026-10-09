import { format, formatDistanceToNowStrict } from 'date-fns';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { useAuth } from '@/auth';
import { Body, Button, Card, Screen } from '@/components/ui';
import { SOURCE_ICON } from '@/features/deadlines/DeadlineCard';
import { useNow } from '@/features/deadlines/hooks';
import { FileBrowser } from '@/features/files/FileBrowser';
import {
  useCourse,
  useMarkCourseFilesSeen,
  useSetCourseColor,
  useSetCourseHidden,
} from '@/features/files/hooks';
import { courseLabel } from '@/lib/courseLabel';
import { htmlToText } from '@/lib/html';
import { tokens, useThemeColors } from '@/theme';
import { Ionicons } from '@expo/vector-icons';

type Tab = 'files' | 'deadlines' | 'announcements' | 'options';
const TABS: { key: Tab; label: string }[] = [
  { key: 'files', label: 'Files' },
  { key: 'deadlines', label: 'Deadlines' },
  { key: 'announcements', label: 'News' },
  { key: 'options', label: 'Options' },
];

export default function CourseScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = decodeURIComponent(raw ?? '');
  const router = useRouter();
  const colors = useThemeColors();
  const { data } = useCourse(id);
  const [tab, setTab] = useState<Tab>('files');
  const markSeen = useMarkCourseFilesSeen();
  const setHidden = useSetCourseHidden();
  const setColor = useSetCourseColor();
  const [openNews, setOpenNews] = useState<string | null>(null);
  const baseUrl = useAuth((s) => s.baseUrl);

  // "New" badges stay visible during this visit (FileBrowser captures them); leaving marks them seen.
  useEffect(() => () => markSeen.mutate(id), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const nowDate = useNow();

  if (!data) return <Screen edges={['bottom']}>{null}</Screen>;
  const { course, files, deadlines, announcements } = data;
  if (!course) {
    return (
      <Screen edges={['bottom']}>
        <Body>This course is no longer on your Sakai site list.</Body>
      </Screen>
    );
  }
  const label = courseLabel(course.title);
  const now = nowDate.getTime();
  const upcoming = deadlines.filter((d) => Date.parse(d.dueAt) >= now);
  const past = deadlines.filter((d) => Date.parse(d.dueAt) < now).reverse();

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: label.name }} />
      <View className="flex-row items-center gap-2">
        <View style={{ backgroundColor: course.color }} className="h-3 w-3 rounded-full" />
        <Text className="flex-1 text-sm text-ink-muted dark:text-ink-muted-dark">
          {[label.section && `Section ${label.section}`, course.term].filter(Boolean).join(' · ')}
        </Text>
      </View>

      <View
        accessibilityRole="tablist"
        className="flex-row rounded-card bg-surface p-1 dark:bg-surface-dark"
      >
        {TABS.map((t) => (
          <Pressable
            key={t.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.key }}
            onPress={() => setTab(t.key)}
            className={`min-h-[40px] flex-1 items-center justify-center rounded-xl ${
              tab === t.key ? 'bg-fry-100 dark:bg-fry-700' : ''
            }`}
          >
            <Text className="text-sm font-semibold text-ink dark:text-ink-dark">{t.label}</Text>
          </Pressable>
        ))}
      </View>

      {tab === 'files' ? <FileBrowser files={files} key={id} /> : null}

      {tab === 'deadlines' ? (
        <View className="gap-2">
          {deadlines.length === 0 ? <Body>No deadlines in this course.</Body> : null}
          {[
            ['Upcoming', upcoming],
            ['Past', past],
          ].map(([title, list]) =>
            (list as typeof deadlines).length ? (
              <View key={title as string} className="gap-2">
                <Text className="mt-2 text-sm font-semibold uppercase tracking-wide text-ink-muted dark:text-ink-muted-dark">
                  {title as string}
                </Text>
                {(list as typeof deadlines).map((d) => {
                  const done = d.isCompletedLocally || d.status === 'submitted';
                  return (
                    <Pressable
                      key={d.id}
                      accessibilityRole="button"
                      onPress={() => router.push(`/deadline/${encodeURIComponent(d.id)}`)}
                      className="flex-row items-center gap-3 rounded-card bg-surface p-3 active:opacity-80 dark:bg-surface-dark"
                    >
                      <Ionicons name={SOURCE_ICON[d.source]} size={18} color={colors.inkMuted} />
                      <View className="flex-1">
                        <Text
                          numberOfLines={2}
                          className={`text-base text-ink dark:text-ink-dark ${done ? 'line-through opacity-60' : ''}`}
                        >
                          {d.title}
                        </Text>
                        <Text className="text-sm text-ink-muted dark:text-ink-muted-dark">
                          {format(new Date(d.dueAt), 'EEE d MMM yyyy, h:mm a')}
                          {d.status === 'submitted' ? ' · submitted' : ''}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : null,
          )}
        </View>
      ) : null}

      {tab === 'announcements' ? (
        <View className="gap-2">
          {announcements.length === 0 ? (
            <Body>No announcements synced for this course.</Body>
          ) : null}
          {announcements.map((a) => {
            const open = openNews === a.id;
            return (
              <Pressable
                key={a.id}
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                onPress={() => setOpenNews(open ? null : a.id)}
                className="gap-1 rounded-card bg-surface p-3 dark:bg-surface-dark"
              >
                <Text className="text-base font-medium text-ink dark:text-ink-dark">{a.title}</Text>
                <Text className="text-xs text-ink-muted dark:text-ink-muted-dark">
                  {formatDistanceToNowStrict(new Date(a.createdAt), { addSuffix: true })}
                </Text>
                {open ? (
                  <Text selectable className="text-sm text-ink dark:text-ink-dark">
                    {htmlToText(a.body)}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {tab === 'options' ? (
        <View className="gap-4">
          <Card>
            <Text className="text-base font-semibold text-ink dark:text-ink-dark">Colour</Text>
            <View className="flex-row flex-wrap gap-3">
              {tokens.course.map((c) => (
                <Pressable
                  key={c}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: course.color === c }}
                  accessibilityLabel={`Colour ${c}`}
                  onPress={() => setColor.mutate({ id: course.id, color: c })}
                  style={{ backgroundColor: c }}
                  className={`h-11 w-11 rounded-full ${course.color === c ? 'border-4 border-white' : ''}`}
                />
              ))}
            </View>
          </Card>
          <Button
            title={course.isHidden ? 'Show this course again' : 'Hide this course'}
            variant="secondary"
            onPress={() => setHidden.mutate({ id: course.id, hidden: !course.isHidden })}
          />
          <Body>
            Hidden courses stay out of Home, the calendar and syncing. Their downloaded files stay
            on this device.
          </Body>
          {baseUrl ? (
            <Button
              title="Open course in Sakai"
              variant="secondary"
              onPress={() =>
                void Linking.openURL(`${baseUrl}/portal/site/${encodeURIComponent(course.id)}`)
              }
            />
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}
