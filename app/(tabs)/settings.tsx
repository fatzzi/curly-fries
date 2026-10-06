import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Alert, Pressable, Text } from 'react-native';

import { getAuthService, useAuth } from '@/auth';
import { Body, Button, Card, Screen, Title } from '@/components/ui';

const STATUS_LABEL = {
  loading: 'Loading',
  signedOut: 'Signed out',
  signedIn: 'Signed in',
  sessionExpired: 'Session expired',
  demo: 'Demo mode',
} as const;

export default function SettingsScreen() {
  const router = useRouter();
  const { status, baseUrl, user, canSilentRelogin } = useAuth((s) => s);
  const auth = getAuthService();

  function confirmSignOut() {
    if (status === 'demo') {
      Alert.alert('Exit demo mode?', 'The demo data will be removed.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Exit demo',
          style: 'destructive',
          onPress: () => void auth.signOut({ clearData: true }),
        },
      ]);
      return;
    }
    Alert.alert('Sign out?', 'Your saved password and session are always removed.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out, keep my data', onPress: () => void auth.signOut({ clearData: false }) },
      {
        text: 'Sign out and delete data',
        style: 'destructive',
        onPress: () => {
          Alert.alert(
            'Delete all local data?',
            'Synced courses, files, deadlines and downloads will be removed from this phone.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: () => void auth.signOut({ clearData: true }),
              },
            ],
          );
        },
      },
    ]);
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
