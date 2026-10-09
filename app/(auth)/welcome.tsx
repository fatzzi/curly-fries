import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { getAuthService } from '@/auth';
import { Body, Button, Card, Screen, Title } from '@/components/ui';
import { InstallHint } from '@/features/pwa/InstallHint';

export default function WelcomeScreen() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function demo() {
    setBusy(true);
    try {
      await getAuthService().enterDemo();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View className="items-center gap-2 pt-8">
        <Text accessibilityElementsHidden className="text-6xl">
          🍟
        </Text>
        <Title>Curly Fries</Title>
        <Body>Your Sakai courses, slides and deadlines in one place.</Body>
      </View>

      <Card>
        <Text className="text-base font-semibold text-ink dark:text-ink-dark">
          Private by design
        </Text>
        <Body>
          No account with us, no analytics. The app talks only to your university&apos;s Sakai
          server, and everything stays on your phone.
        </Body>
      </Card>

      <InstallHint />

      <Button title="Connect my university" onPress={() => router.push('/connect')} />
      <Button title="Try demo mode" variant="secondary" onPress={demo} loading={busy} />

      <Body>
        Unofficial app. Not affiliated with Sakai, Apereo or any university. Follow your
        university&apos;s IT policies.
      </Body>
    </Screen>
  );
}
