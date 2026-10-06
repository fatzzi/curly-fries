import { useRouter } from 'expo-router';
import { useState } from 'react';

import { useAuth } from '@/auth';
import { Body, Button, Screen, Title } from '@/components/ui';
import { LoginForm } from '@/features/auth/LoginForm';
import { WebViewLogin } from '@/features/auth/WebViewLogin';

/** Sign in again after the session expired; synced data is untouched. */
export default function ReloginScreen() {
  const router = useRouter();
  const baseUrl = useAuth((s) => s.baseUrl);
  const [browser, setBrowser] = useState(false);

  if (!baseUrl) {
    return (
      <Screen>
        <Body>There is no account to sign in to.</Body>
        <Button title="Close" onPress={() => router.back()} />
      </Screen>
    );
  }
  if (browser) return <WebViewLogin baseUrl={baseUrl} onSignedIn={() => router.back()} />;

  return (
    <Screen>
      <Title>Session expired</Title>
      <Body>
        Sign in again to keep syncing. Your downloaded files and notes stay on your phone.
      </Body>
      <LoginForm
        baseUrl={baseUrl}
        onSignedIn={() => router.back()}
        onUseBrowser={() => setBrowser(true)}
      />
      <Button title="Not now" variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}
