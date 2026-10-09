import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';

import type { DeadlineWithCourse } from '@/db';
import type { DeadlineSource } from '@/domain';
import { shortCourseName } from '@/lib/courseLabel';
import { tokens, useThemeColors } from '@/theme';

import { countdown, isUrgent } from './grouping';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export const SOURCE_ICON: Record<DeadlineSource, IconName> = {
  assignment: 'document-text-outline',
  quiz: 'help-circle-outline',
  calendar: 'calendar-outline',
  manual: 'create-outline',
};

export const SOURCE_LABEL: Record<DeadlineSource, string> = {
  assignment: 'Assignment',
  quiz: 'Quiz or exam',
  calendar: 'Calendar event',
  manual: 'Your deadline',
};

interface Props {
  item: DeadlineWithCourse;
  now: Date;
  onDone: (item: DeadlineWithCourse) => void;
}

/** Deadline row: course color, title, course, due time and countdown. Swipe left (or tap ✓) for done. */
export function DeadlineCard({ item, now, onDone }: Props) {
  const router = useRouter();
  const colors = useThemeColors();
  const swipe = useRef<SwipeableMethods>(null);
  const course = item.courseTitle ? shortCourseName({ title: item.courseTitle }) : null;
  const overdue = Date.parse(item.dueAt) < now.getTime();
  const urgent = isUrgent(item.dueAt, now);
  const due = format(new Date(item.dueAt), 'EEE d MMM, h:mm a');
  const when = countdown(item.dueAt, now);

  const done = () => {
    swipe.current?.close();
    onDone(item);
  };

  return (
    <ReanimatedSwipeable
      ref={swipe}
      friction={2}
      rightThreshold={60}
      overshootRight={false}
      onSwipeableOpen={(direction) => direction === 'left' && done()}
      renderRightActions={() => (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          className="my-1 w-28 items-center justify-center rounded-card bg-[#2F9E44]"
        >
          <Ionicons name="checkmark" size={24} color="#fff" />
          <Text className="text-sm font-semibold text-white">Done</Text>
        </View>
      )}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${item.title}${course ? `, ${course}` : ''}, due ${due}, ${when}`}
        accessibilityHint="Opens details. Swipe left to mark done."
        onPress={() => router.push(`/deadline/${encodeURIComponent(item.id)}`)}
        className="my-1 flex-row items-center gap-3 rounded-card bg-surface p-3 active:opacity-80 dark:bg-surface-dark"
      >
        <View
          style={{ backgroundColor: item.courseColor ?? tokens.fry[500] }}
          className="w-1.5 self-stretch rounded-full"
        />
        <View className="flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <Ionicons name={SOURCE_ICON[item.source]} size={15} color={colors.inkMuted} />
            <Text
              numberOfLines={2}
              className="flex-1 text-base font-semibold text-ink dark:text-ink-dark"
            >
              {item.title}
            </Text>
          </View>
          {course ? (
            <Text numberOfLines={1} className="text-sm text-ink-muted dark:text-ink-muted-dark">
              {course}
            </Text>
          ) : null}
          <Text className="text-sm text-ink-muted dark:text-ink-muted-dark">
            {due} ·{' '}
            <Text
              className={
                overdue
                  ? 'font-semibold text-ketchup'
                  : urgent
                    ? 'font-semibold text-fry-600 dark:text-fry-300'
                    : ''
              }
            >
              {when}
            </Text>
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Mark ${item.title} done`}
          onPress={done}
          hitSlop={8}
          className="h-11 w-11 items-center justify-center rounded-full border border-[#EADFCB] dark:border-[#3A3126]"
        >
          <Ionicons name="checkmark" size={20} color={colors.inkMuted} />
        </Pressable>
      </Pressable>
    </ReanimatedSwipeable>
  );
}
