import { useLocalSearchParams, useRouter } from 'expo-router';

import { Body, Screen, Title } from '@/components/ui';
import { LoginForm } from '@/features/auth/LoginForm';

export default function LoginScreen() {
  const router = useRouter();
  const { baseUrl, direct } = useLocalSearchParams<{ baseUrl: string; direct?: string }>();

  if (!baseUrl) {
    return (
      <Screen>
        <Body>Missing server address. Go back and enter it again.</Body>
      </Screen>
    );
  }

  return (
    <Screen edges={['bottom']}>
      <Title>Sign in</Title>
      <Body>{baseUrl}</Body>
      <LoginForm
        baseUrl={baseUrl}
        directAvailable={direct !== '0'}
        onUseBrowser={() => router.push({ pathname: '/browser-login', params: { baseUrl } })}
      />
    </Screen>
  );
}
