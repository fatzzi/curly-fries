import { addDays, setHours, setMinutes, startOfHour } from 'date-fns';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { DateTimeField } from '@/components/DateTimeField';
import { Button, ErrorText, Screen, TextField } from '@/components/ui';
import { useAddManualDeadline, useVisibleCourses } from '@/features/deadlines/hooks';
import { shortCourseName } from '@/lib/courseLabel';

/** Default due time: tomorrow at 11:55 PM (a common Sakai cut-off). */
const defaultDue = () => setMinutes(setHours(startOfHour(addDays(new Date(), 1)), 23), 55);

export default function NewDeadlineScreen() {
  const router = useRouter();
  const { data: courses = [] } = useVisibleCourses();
  const add = useAddManualDeadline();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(defaultDue);
  const [courseId, setCourseId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  function save() {
    if (!title.trim()) {
      setError('Give it a title.');
      return;
    }
    add.mutate(
      {
        title: title.trim(),
        dueAt: due.toISOString(),
        courseId,
        description: notes.trim() ? notes.trim().replace(/[<>&]/g, '') : null,
      },
      { onSuccess: () => router.back() },
    );
  }

  return (
    <Screen edges={['bottom']}>
      <TextField
        label="Title"
        value={title}
        onChangeText={(t) => {
          setTitle(t);
          setError(null);
        }}
        placeholder="e.g. Read chapter 4"
        autoCapitalize="sentences"
        returnKeyType="done"
      />
      <DateTimeField label="Due" value={due} onChange={setDue} />

      <View className="gap-2">
        <Text className="text-sm font-medium text-ink dark:text-ink-dark">Course (optional)</Text>
        <View className="flex-row flex-wrap gap-2">
          {[{ id: null as string | null, label: 'None' }]
            .concat(courses.map((c) => ({ id: c.id, label: shortCourseName(c) })))
            .map((c) => {
              const selected = courseId === c.id;
              return (
                <Pressable
                  key={c.id ?? 'none'}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={c.label}
                  onPress={() => setCourseId(c.id)}
                  className={`min-h-[40px] justify-center rounded-full border px-3 ${
                    selected
                      ? 'border-fry-500 bg-fry-100 dark:bg-fry-700'
                      : 'border-[#EADFCB] dark:border-[#3A3126]'
                  }`}
                >
                  <Text className="text-sm text-ink dark:text-ink-dark">{c.label}</Text>
                </Pressable>
              );
            })}
        </View>
      </View>

      <TextField
        label="Notes (optional)"
        value={notes}
        onChangeText={setNotes}
        multiline
        autoCapitalize="sentences"
      />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button title="Save deadline" onPress={save} loading={add.isPending} />
    </Screen>
  );
}
