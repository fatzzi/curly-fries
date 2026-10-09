import { Ionicons } from '@expo/vector-icons';
import { addDays, addMonths, format, isSameDay, isSameMonth, startOfMonth } from 'date-fns';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Screen, Title } from '@/components/ui';
import type { DeadlineWithCourse } from '@/db';
import { exportToCalendar } from '@/features/deadlines/calendarExport';
import { SOURCE_ICON } from '@/features/deadlines/DeadlineCard';
import { monthGrid } from '@/features/deadlines/grouping';
import { useCalendarDeadlines, useDashboard, useNow } from '@/features/deadlines/hooks';
import { shortCourseName } from '@/lib/courseLabel';
import { tokens, useThemeColors } from '@/theme';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export default function CalendarScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const now = useNow();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState(() => new Date());
  const [message, setMessage] = useState<string | null>(null);
  const weeks = useMemo(() => monthGrid(month), [month]);
  const from = weeks[0]![0]!.toISOString();
  const to = addDays(weeks[weeks.length - 1]![6]!, 1).toISOString();
  const { data: items = [] } = useCalendarDeadlines(from, to);
  const { data: dash } = useDashboard(now);

  const byDay = useMemo(() => {
    const m = new Map<string, DeadlineWithCourse[]>();
    for (const d of items) {
      const k = format(new Date(d.dueAt), 'yyyy-MM-dd');
      m.set(k, [...(m.get(k) ?? []), d]);
    }
    return m;
  }, [items]);
  const dayItems = byDay.get(format(selected, 'yyyy-MM-dd')) ?? [];
  const upcoming = (dash?.deadlines ?? []).filter((d) => Date.parse(d.dueAt) >= now.getTime());

  return (
    <Screen>
      <Title>Calendar</Title>

      <Card>
        <View className="flex-row items-center justify-between">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={() => setMonth((m) => addMonths(m, -1))}
            className="h-11 w-11 items-center justify-center"
          >
            <Ionicons name="chevron-back" size={22} color={colors.ink} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go to today"
            onPress={() => {
              setMonth(startOfMonth(new Date()));
              setSelected(new Date());
            }}
          >
            <Text
              accessibilityRole="header"
              className="text-lg font-semibold text-ink dark:text-ink-dark"
            >
              {format(month, 'MMMM yyyy')}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            onPress={() => setMonth((m) => addMonths(m, 1))}
            className="h-11 w-11 items-center justify-center"
          >
            <Ionicons name="chevron-forward" size={22} color={colors.ink} />
          </Pressable>
        </View>

        <View className="flex-row">
          {WEEKDAYS.map((w, i) => (
            <Text
              key={i}
              className="flex-1 text-center text-xs font-semibold text-ink-muted dark:text-ink-muted-dark"
            >
              {w}
            </Text>
          ))}
        </View>
        {weeks.map((week) => (
          <View key={week[0]!.toISOString()} className="flex-row">
            {week.map((day) => {
              const list = byDay.get(format(day, 'yyyy-MM-dd')) ?? [];
              const isSel = isSameDay(day, selected);
              const isToday = isSameDay(day, now);
              const inMonth = isSameMonth(day, month);
              return (
                <Pressable
                  key={day.toISOString()}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSel }}
                  accessibilityLabel={`${format(day, 'EEEE d MMMM')}${list.length ? `, ${list.length} due` : ''}`}
                  onPress={() => {
                    setSelected(day);
                    if (!inMonth) setMonth(startOfMonth(day));
                  }}
                  className={`h-12 flex-1 items-center justify-center rounded-xl ${isSel ? 'bg-fry-100 dark:bg-fry-700' : ''}`}
                >
                  <Text
                    className={`text-sm ${
                      isToday
                        ? 'font-bold text-fry-600 dark:text-fry-300'
                        : inMonth
                          ? 'text-ink dark:text-ink-dark'
                          : 'text-ink-muted opacity-50 dark:text-ink-muted-dark'
                    }`}
                  >
                    {format(day, 'd')}
                  </Text>
                  <View className="mt-0.5 h-1.5 flex-row gap-0.5">
                    {list.slice(0, 3).map((d) => (
                      <View
                        key={d.id}
                        style={{ backgroundColor: d.courseColor ?? tokens.fry[500] }}
                        className="h-1.5 w-1.5 rounded-full"
                      />
                    ))}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </Card>

      <Text
        accessibilityRole="header"
        className="text-lg font-semibold text-ink dark:text-ink-dark"
      >
        {format(selected, 'EEEE d MMMM')}
      </Text>
      {dayItems.length === 0 ? <Body>Nothing due this day.</Body> : null}
      {dayItems.map((d) => {
        const done = d.isCompletedLocally || d.status === 'submitted';
        const course = d.courseTitle ? shortCourseName({ title: d.courseTitle }) : null;
        return (
          <Pressable
            key={d.id}
            accessibilityRole="button"
            accessibilityLabel={`${d.title}${done ? ', done' : ''}, ${format(new Date(d.dueAt), 'h:mm a')}`}
            onPress={() => router.push(`/deadline/${encodeURIComponent(d.id)}`)}
            className="flex-row items-center gap-3 rounded-card bg-surface p-3 active:opacity-80 dark:bg-surface-dark"
          >
            <View
              style={{ backgroundColor: d.courseColor ?? tokens.fry[500] }}
              className="w-1.5 self-stretch rounded-full"
            />
            <Ionicons name={SOURCE_ICON[d.source]} size={18} color={colors.inkMuted} />
            <View className="flex-1">
              <Text
                numberOfLines={2}
                className={`text-base text-ink dark:text-ink-dark ${done ? 'line-through opacity-60' : 'font-medium'}`}
              >
                {d.title}
              </Text>
              <Text numberOfLines={1} className="text-sm text-ink-muted dark:text-ink-muted-dark">
                {[format(new Date(d.dueAt), 'h:mm a'), course].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </Pressable>
        );
      })}

      <Card>
        <Text className="text-lg font-semibold text-ink dark:text-ink-dark">Reminders</Text>
        <Body>
          {Platform.OS === 'web'
            ? 'Add your upcoming deadlines to the iPhone Calendar, with alerts 24 hours and 2 hours before. Export again after new deadlines appear.'
            : 'Add your upcoming deadlines to your calendar app, with alerts 24 hours and 2 hours before.'}
        </Body>
        <Button
          title={`Add ${upcoming.length} upcoming to Calendar`}
          variant="secondary"
          disabled={upcoming.length === 0}
          onPress={async () => setMessage(await exportToCalendar(upcoming))}
        />
        {message ? <ErrorText>{message}</ErrorText> : null}
      </Card>
    </Screen>
  );
}
