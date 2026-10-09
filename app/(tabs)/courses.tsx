import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Card, Screen, Title } from '@/components/ui';
import { useCourseList, useSetCourseHidden } from '@/features/files/hooks';
import { courseLabel } from '@/lib/courseLabel';
import { useThemeColors } from '@/theme';

type CourseItem = NonNullable<ReturnType<typeof useCourseList>['data']>[number];

function CourseCard({ c, onPress }: { c: CourseItem; onPress: () => void }) {
  const colors = useThemeColors();
  const { name, section } = courseLabel(c.title);
  const badges = [
    c.upcoming ? `${c.upcoming} due` : null,
    c.newFiles ? `${c.newFiles} new file${c.newFiles > 1 ? 's' : ''}` : null,
  ].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}${section ? `, section ${section}` : ''}${badges.length ? `, ${badges.join(', ')}` : ''}`}
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-card bg-surface p-3 active:opacity-80 dark:bg-surface-dark"
    >
      <View style={{ backgroundColor: c.color }} className="w-1.5 self-stretch rounded-full" />
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={2} className="text-base font-semibold text-ink dark:text-ink-dark">
          {name}
        </Text>
        <Text numberOfLines={1} className="text-sm text-ink-muted dark:text-ink-muted-dark">
          {[section && `Section ${section}`, c.term].filter(Boolean).join(' · ')}
        </Text>
        {badges.length ? (
          <View className="mt-1 flex-row gap-2">
            {badges.map((b) => (
              <View key={b} className="rounded-full bg-fry-100 px-2 py-0.5 dark:bg-fry-700">
                <Text className="text-xs font-semibold text-ink dark:text-ink-dark">{b}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
    </Pressable>
  );
}

export default function CoursesScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { data = [] } = useCourseList();
  const [showPast, setShowPast] = useState(false);
  const setHidden = useSetCourseHidden();
  const visible = data.filter((c) => !c.isHidden);
  const hidden = data.filter((c) => c.isHidden);
  const open = (id: string) => router.push(`/course/${encodeURIComponent(id)}`);

  return (
    <Screen>
      <View className="flex-row items-center justify-between">
        <Title>Courses</Title>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search everything"
          onPress={() => router.push('/search')}
          className="h-12 w-12 items-center justify-center rounded-full bg-surface dark:bg-surface-dark"
        >
          <Ionicons name="search" size={22} color={colors.ink} />
        </Pressable>
      </View>

      {data.length === 0 ? (
        <Card>
          <Body>No courses yet. They appear after the first sync.</Body>
        </Card>
      ) : null}

      {visible.map((c) => (
        <CourseCard key={c.id} c={c} onPress={() => open(c.id)} />
      ))}

      {hidden.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showPast }}
          onPress={() => setShowPast((v) => !v)}
          className="min-h-[44px] flex-row items-center gap-2"
        >
          <Ionicons
            name={showPast ? 'chevron-down' : 'chevron-forward'}
            size={18}
            color={colors.inkMuted}
          />
          <Text className="text-base font-semibold text-ink-muted dark:text-ink-muted-dark">
            Past and hidden courses ({hidden.length})
          </Text>
        </Pressable>
      ) : null}

      {showPast
        ? hidden.map((c) => (
            <View key={c.id} className="flex-row items-center gap-2">
              <View className="flex-1 opacity-70">
                <CourseCard c={c} onPress={() => open(c.id)} />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Show ${courseLabel(c.title).name} again`}
                onPress={() => setHidden.mutate({ id: c.id, hidden: false })}
                className="h-11 items-center justify-center rounded-full border border-fry-400 px-3"
              >
                <Text className="text-sm font-semibold text-ink dark:text-ink-dark">Show</Text>
              </Pressable>
            </View>
          ))
        : null}

      {visible.length > 0 ? (
        <Text className="text-xs text-ink-muted dark:text-ink-muted-dark">
          Courses from earlier terms are hidden automatically when a new term starts.
        </Text>
      ) : null}
    </Screen>
  );
}
