import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Body, Screen } from '@/components/ui';
import { SOURCE_ICON } from '@/features/deadlines/DeadlineCard';
import { KIND_ICON } from '@/features/files/FileBrowser';
import { useSearch } from '@/features/files/hooks';
import { shortCourseName } from '@/lib/courseLabel';
import { htmlToText } from '@/lib/html';
import { useThemeColors } from '@/theme';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-2">
      <Text
        accessibilityRole="header"
        className="mt-2 text-sm font-semibold uppercase tracking-wide text-ink-muted dark:text-ink-muted-dark"
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

function Row({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle: string;
  onPress?: () => void;
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={!onPress}
      className="flex-row items-center gap-3 rounded-card bg-surface p-3 active:opacity-80 dark:bg-surface-dark"
    >
      <Ionicons name={icon} size={20} color={colors.inkMuted} />
      <View className="flex-1">
        <Text numberOfLines={2} className="text-base text-ink dark:text-ink-dark">
          {title}
        </Text>
        <Text numberOfLines={2} className="text-sm text-ink-muted dark:text-ink-muted-dark">
          {subtitle}
        </Text>
      </View>
    </Pressable>
  );
}

/** Searches file names, deadline titles and announcements across all courses (on the device). */
export default function SearchScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const [query, setQuery] = useState('');
  const { data } = useSearch(query);
  const course = (id: string | null) => {
    const c = id ? data?.courses.get(id) : undefined;
    return c ? shortCourseName(c) : null;
  };
  const empty = data && !data.files.length && !data.deadlines.length && !data.announcements.length;

  return (
    <Screen edges={['bottom']}>
      <TextInput
        accessibilityLabel="Search"
        placeholder="Files, deadlines, announcements"
        placeholderTextColor={colors.inkMuted}
        value={query}
        onChangeText={setQuery}
        autoFocus
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        className="min-h-[48px] rounded-card border border-[#EADFCB] bg-surface px-3 text-base text-ink dark:border-[#3A3126] dark:bg-surface-dark dark:text-ink-dark"
      />
      {query.trim().length < 2 ? <Body>Type at least two letters.</Body> : null}
      {empty ? <Body>Nothing found.</Body> : null}

      {data?.files.length ? (
        <Section title="Files">
          {data.files.map((f) => (
            <Row
              key={f.id}
              icon={KIND_ICON[f.kind]}
              title={f.name}
              subtitle={course(f.courseId) ?? ''}
              onPress={() => router.push(`/file/${encodeURIComponent(f.id)}`)}
            />
          ))}
        </Section>
      ) : null}
      {data?.deadlines.length ? (
        <Section title="Deadlines">
          {data.deadlines.map((d) => (
            <Row
              key={d.id}
              icon={SOURCE_ICON[d.source]}
              title={d.title}
              subtitle={[course(d.courseId), format(new Date(d.dueAt), 'd MMM yyyy, h:mm a')]
                .filter(Boolean)
                .join(' · ')}
              onPress={() => router.push(`/deadline/${encodeURIComponent(d.id)}`)}
            />
          ))}
        </Section>
      ) : null}
      {data?.announcements.length ? (
        <Section title="Announcements">
          {data.announcements.map((a) => (
            <Row
              key={a.id}
              icon="megaphone-outline"
              title={a.title}
              subtitle={htmlToText(a.body).slice(0, 140)}
              onPress={
                a.courseId
                  ? () => router.push(`/course/${encodeURIComponent(a.courseId!)}`)
                  : undefined
              }
            />
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}
