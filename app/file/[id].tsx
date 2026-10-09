import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Body, Button, Card, ErrorText } from '@/components/ui';
import { formatBytes } from '@/features/files/browse';
import { KIND_ICON } from '@/features/files/FileBrowser';
import { useFile } from '@/features/files/hooks';
import { getDownloadManager, readDownload, useDownloads } from '@/features/files';
import { hasInAppPdfViewer, openLocal } from '@/features/files/openLocal';
import { PdfViewer } from '@/features/files/PdfViewer';
import { markFileSeen } from '@/db';
import { getDb } from '@/db/client';
import { confirmAction } from '@/lib/confirm';
import { useThemeColors } from '@/theme';

/**
 * One file: downloads it on first open (then it works offline). PDFs are shown in the app's viewer on
 * the web; other types (and PDFs on native, for now) open in another app via the system sheet.
 */
export default function FileScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = decodeURIComponent(raw ?? '');
  const router = useRouter();
  const colors = useThemeColors();
  const { data: file, isLoading } = useFile(id);
  const job = useDownloads((s) => s.jobs.find((j) => j.fileId === id));
  const [blob, setBlob] = useState<Blob | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const dm = getDownloadManager();

  const isPdf = file?.kind === 'pdf';
  const showViewer = isPdf && hasInAppPdfViewer;

  // Opening a file counts as seeing it; PDFs for the viewer are fetched straight away.
  useEffect(() => {
    if (!file) return;
    markFileSeen(getDb(), file.id);
    if (showViewer && !file.localPath) dm.enqueue([file.id]);
  }, [file?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load the stored copy for the viewer once it is on the device.
  useEffect(() => {
    let cancelled = false;
    if (showViewer && file?.localPath) {
      void readDownload(file.localPath).then((b) => {
        if (cancelled) return;
        if (b) setBlob(b);
        else setMessage('The downloaded copy is missing. Download it again.');
      });
    }
    return () => {
      cancelled = true;
    };
  }, [showViewer, file?.localPath]);

  if (isLoading) return null;
  if (!file) {
    return (
      <SafeAreaView className="flex-1 bg-canvas p-4 dark:bg-canvas-dark" edges={['bottom']}>
        <Body>This file is no longer available (it may have been removed on Sakai).</Body>
      </SafeAreaView>
    );
  }

  const busy = job?.status === 'queued' || job?.status === 'downloading';

  if (showViewer && blob) {
    return (
      <SafeAreaView className="flex-1 bg-canvas dark:bg-canvas-dark" edges={['bottom']}>
        <Stack.Screen options={{ title: file.name }} />
        <PdfViewer blob={blob} fileId={file.id} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-canvas dark:bg-canvas-dark" edges={['bottom']}>
      <Stack.Screen options={{ title: file.name }} />
      <View className="gap-4 p-4">
        <Card>
          <View className="flex-row items-center gap-3">
            <Ionicons name={KIND_ICON[file.kind]} size={32} color={colors.inkMuted} />
            <Text className="flex-1 text-lg font-semibold text-ink dark:text-ink-dark">
              {file.name}
            </Text>
          </View>
          <Body>
            {[
              formatBytes(file.localSize ?? file.size),
              file.modifiedAt ? `updated ${format(new Date(file.modifiedAt), 'd MMM yyyy')}` : null,
            ]
              .filter(Boolean)
              .join(' · ') || 'Course file'}
          </Body>
          {file.localPath ? <Body muted={false}>✓ On this device (works offline)</Body> : null}
        </Card>

        {busy ? (
          <View className="flex-row items-center gap-3">
            <ActivityIndicator />
            <Body>Downloading…</Body>
            <Button title="Cancel" variant="secondary" onPress={() => dm.cancel(file.id)} />
          </View>
        ) : null}
        {job?.status === 'failed' ? <ErrorText>{job.error ?? 'Download failed.'}</ErrorText> : null}

        {!file.localPath && !busy ? (
          <Button title="Download" onPress={() => dm.enqueue([file.id])} />
        ) : null}
        {file.localPath && !showViewer ? (
          <Button
            title={isPdf ? 'Open PDF' : 'Open in another app'}
            onPress={async () => setMessage(await openLocal(file))}
          />
        ) : null}
        {file.localPath ? (
          <Button
            title="Remove from this device"
            variant="secondary"
            onPress={async () => {
              const ok = await confirmAction({
                title: 'Remove the downloaded copy?',
                message: 'You can download it again any time.',
                confirmText: 'Remove',
              });
              if (!ok) return;
              await dm.remove(file.id);
              setBlob(null);
              if (showViewer) router.back();
            }}
          />
        ) : null}
        {message ? <ErrorText>{message}</ErrorText> : null}
      </View>
    </SafeAreaView>
  );
}
