import { format } from 'date-fns';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Screen, Title } from '@/components/ui';
import type { DeadlineStatus } from '@/domain';
import { exportToCalendar } from '@/features/deadlines/calendarExport';
import { SOURCE_LABEL } from '@/features/deadlines/DeadlineCard';
import { countdown } from '@/features/deadlines/grouping';
import {
  useDeadline,
  useDeleteManualDeadline,
  useNow,
  useSetDone,
} from '@/features/deadlines/hooks';
import { confirmAction } from '@/lib/confirm';
import { shortCourseName } from '@/lib/courseLabel';
import { htmlToText } from '@/lib/html';
import { tokens } from '@/theme';

const STATUS_TEXT: Record<DeadlineStatus, string | null> = {
  open: 'Open on Sakai',
  submitted: 'Submitted on Sakai',
  closed: 'Closed on Sakai',
  unknown: null,
};

export default function DeadlineScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = decodeURIComponent(raw ?? '');
  const router = useRouter();
  const now = useNow();
  const { data: d, isLoading } = useDeadline(id);
  const setDone = useSetDone();
  const remove = useDeleteManualDeadline();
  const [message, setMessage] = useState<string | null>(null);

  if (isLoading) return <Screen edges={['bottom']}>{null}</Screen>;
  if (!d) {
    return (
      <Screen edges={['bottom']}>
        <Body>This deadline no longer exists (it may have been removed on Sakai).</Body>
      </Screen>
    );
  }

  const course = d.courseTitle ? shortCourseName({ title: d.courseTitle }) : null;
  const notes = htmlToText(d.description);
  const status = STATUS_TEXT[d.status];

  async function addToCalendar() {
    setMessage(await exportToCalendar([d!]));
  }

  async function deleteIt() {
    const ok = await confirmAction({
      title: 'Delete this deadline?',
      message: d!.title,
      confirmText: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    remove.mutate(d!.id, { onSuccess: () => router.back() });
  }

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: SOURCE_LABEL[d.source] }} />
      <View className="flex-row items-center gap-2">
        <View
          style={{ backgroundColor: d.courseColor ?? tokens.fry[500] }}
          className="h-3 w-3 rounded-full"
        />
        <Text className="flex-1 text-sm text-ink-muted dark:text-ink-muted-dark">
          {course ?? 'No course'}
        </Text>
      </View>
      <Title>{d.title}</Title>

      <Card>
        <Text className="text-base font-semibold text-ink dark:text-ink-dark">
          Due {format(new Date(d.dueAt), "EEEE d MMMM yyyy 'at' h:mm a")}
        </Text>
        <Body>{countdown(d.dueAt, now)}</Body>
        {d.openAt ? <Body>Opened {format(new Date(d.openAt), 'd MMM, h:mm a')}</Body> : null}
        {status ? <Body>{status}</Body> : null}
        {d.isCompletedLocally ? <Body muted={false}>✓ You marked this done</Body> : null}
      </Card>

      {notes ? (
        <Card>
          <Text selectable className="text-base text-ink dark:text-ink-dark">
            {notes}
          </Text>
        </Card>
      ) : null}

      <Button
        title={d.isCompletedLocally ? 'Mark as not done' : 'Mark as done'}
        onPress={() => setDone.mutate({ id: d.id, done: !d.isCompletedLocally })}
      />
      {/* Calendar export doesn't work from an iPhone home-screen web app yet; native apps only. */}
      {Platform.OS !== 'web' ? (
        <Button title="Add to Calendar" variant="secondary" onPress={addToCalendar} />
      ) : null}
      {d.remoteUrl ? (
        <Button
          title="Open course in Sakai"
          variant="secondary"
          onPress={() => void Linking.openURL(d.remoteUrl!)}
        />
      ) : null}
      {d.source === 'manual' ? (
        <Button title="Delete deadline" variant="danger" onPress={deleteIt} />
      ) : null}
      {message ? <ErrorText>{message}</ErrorText> : null}
    </Screen>
  );
}
