import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';

import { getAuthService, useAuth } from '@/auth';
import { Body, Button, Card, Screen, Title } from '@/components/ui';
import { getBooleanSetting, lastSuccessfulSyncAt, setSetting } from '@/db';
import { getDb } from '@/db/client';
import { getDownloadManager } from '@/features/files';
import { formatBytes } from '@/features/files/browse';
import { useDownloadStats } from '@/features/files/hooks';
import { SyncStatus } from '@/features/sync/SyncStatus';
import { confirmAction } from '@/lib/confirm';
import { getSyncEngine, useSync } from '@/sync';
import { applyBackgroundSync, backgroundSyncSupported } from '@/sync/background';

const STATUS_LABEL = {
  loading: 'Loading',
  signedOut: 'Signed out',
  signedIn: 'Signed in',
  sessionExpired: 'Session expired',
  demo: 'Demo mode',
} as const;

function SyncCard() {
  const status = useAuth((s) => s.status);
  const running = useSync((s) => s.running);
  const last = useSync((s) => s.last);
  const db = getDb();
  const [background, setBackground] = useState(() => getBooleanSetting(db, 'backgroundSync', true));

  function toggleBackground(on: boolean) {
    setSetting(db, 'backgroundSync', on ? 'true' : 'false');
    setBackground(on);
    void applyBackgroundSync(status === 'signedIn');
  }

  return (
    <Card>
      <Text className="text-lg font-semibold text-ink dark:text-ink-dark">Sync</Text>
      <SyncStatus lastSyncedAt={lastSuccessfulSyncAt(db)} />
      {last && last.status !== 'failed' ? (
        <Body>
          Last sync: {last.counts.courses} courses, {last.counts.deadlines} deadlines,{' '}
          {last.counts.files} files, {last.counts.announcements} announcements.
        </Body>
      ) : null}
      <Button
        title="Sync everything now"
        loading={running}
        disabled={status !== 'signedIn' && status !== 'demo'}
        onPress={() => void getSyncEngine().run({ reason: 'manual', full: true })}
      />
      {backgroundSyncSupported ? (
        <View className="flex-row items-center justify-between gap-3">
          <Text className="flex-1 text-base text-ink dark:text-ink-dark">
            Sync in the background (about hourly, when Android allows)
          </Text>
          <Switch
            value={background}
            onValueChange={toggleBackground}
            accessibilityLabel="Background sync"
          />
        </View>
      ) : (
        <Body>
          This web app syncs when you open it and when you come back to it (iPhone web apps cannot
          sync in the background).
        </Body>
      )}
    </Card>
  );
}

function StorageCard() {
  const { data: stats } = useDownloadStats();
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <Text className="text-lg font-semibold text-ink dark:text-ink-dark">Storage</Text>
      <Body>
        {stats && stats.count > 0
          ? `${stats.count} downloaded file${stats.count > 1 ? 's' : ''} · ${formatBytes(stats.bytes)}`
          : 'No files downloaded yet. Files you open are kept on this device for offline use.'}
      </Body>
      {stats && stats.count > 0 ? (
        <Button
          title="Remove all downloads"
          variant="secondary"
          loading={busy}
          onPress={async () => {
            const ok = await confirmAction({
              title: 'Remove all downloaded files?',
              message: 'Course lists and deadlines stay. You can download files again any time.',
              confirmText: 'Remove',
              destructive: true,
            });
            if (!ok) return;
            setBusy(true);
            await getDownloadManager().removeAll();
            setBusy(false);
          }}
        />
      ) : null}
    </Card>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const { status, baseUrl, user, canSilentRelogin } = useAuth((s) => s);
  const auth = getAuthService();

  async function confirmSignOut() {
    if (status === 'demo') {
      const exit = await confirmAction({
        title: 'Exit demo mode?',
        message: 'The demo data will be removed.',
        confirmText: 'Exit demo',
        destructive: true,
      });
      if (exit) {
        await getDownloadManager().removeAll();
        await auth.signOut({ clearData: true });
      }
      return;
    }
    const go = await confirmAction({
      title: 'Sign out?',
      message: 'Your saved password and session are removed.',
      confirmText: 'Sign out',
    });
    if (!go) return;
    const wipe = await confirmAction({
      title: 'Also delete your synced data from this device?',
      message: 'Courses, files, deadlines and downloads. Choose Keep to stay readable offline.',
      confirmText: 'Delete data',
      cancelText: 'Keep data',
      destructive: true,
    });
    if (wipe) await getDownloadManager().removeAll();
    await auth.signOut({ clearData: wipe });
  }

  return (
    <Screen>
      <Title>Settings</Title>

      <Card>
        <Text className="text-lg font-semibold text-ink dark:text-ink-dark">Account</Text>
        <Body>{STATUS_LABEL[status]}</Body>
        {baseUrl ? <Body>{baseUrl}</Body> : null}
        {user ? <Body muted={false}>{user.displayName}</Body> : null}
        {status === 'signedIn' && canSilentRelogin ? (
          <Body>Password saved on this device for automatic re-login.</Body>
        ) : null}
        {status === 'sessionExpired' ? (
          <Button title="Sign in again" onPress={() => router.push('/relogin')} />
        ) : null}
        <Button
          title={status === 'demo' ? 'Exit demo mode' : 'Sign out'}
          variant="secondary"
          onPress={confirmSignOut}
        />
      </Card>

      <SyncCard />
      <StorageCard />

      <Card>
        <Text className="text-lg font-semibold text-ink dark:text-ink-dark">Developer</Text>
        <Body>Check which Sakai endpoints work on your university and inspect raw responses.</Body>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open developer tools"
          onPress={() => router.push('/debug')}
          className="min-h-[44px] justify-center"
        >
          <Text className="text-base font-semibold text-fry-600 dark:text-fry-300">
            Open developer tools
          </Text>
        </Pressable>
      </Card>

      <Card>
        <Text className="text-lg font-semibold text-ink dark:text-ink-dark">About</Text>
        <Body>Curly Fries {Constants.expoConfig?.version ?? ''} · MIT license</Body>
        <Body>
          Unofficial. Not affiliated with Sakai, Apereo or any university. No analytics; data leaves
          this phone only to your own Sakai server.
        </Body>
      </Card>
    </Screen>
  );
}
