import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { getAuthService, type ConnectResult } from '@/auth';
import { Body, Button, Card, Screen, TextField, Title } from '@/components/ui';

export default function ConnectScreen() {
  const router = useRouter();
  const [url, setUrl] = useState(process.env.EXPO_PUBLIC_DEFAULT_SAKAI_URL ?? '');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ConnectResult | null>(null);

  async function test() {
    setBusy(true);
    setResult(null);
    try {
      setResult(await getAuthService().connect(url));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={['bottom']}>
      <Title>Your university</Title>
      <Body>Enter the address of your university&apos;s Sakai site.</Body>
      <TextField
        label="Sakai address"
        value={url}
        onChangeText={(v) => {
          setUrl(v);
          setResult(null);
        }}
        placeholder="lms.university.edu"
        keyboardType="url"
        returnKeyType="go"
        onSubmitEditing={test}
      />
      <Button title="Test connection" onPress={test} loading={busy} disabled={!url.trim()} />

      {result && !result.ok ? (
        <Card>
          <Text accessibilityRole="alert" className="text-base text-ketchup">
            {result.message}
          </Text>
        </Card>
      ) : null}

      {result?.ok ? (
        <>
          <Card>
            <Text className="text-base font-semibold text-ink dark:text-ink-dark">
              {result.looksLikeSakai ? 'Connected' : 'Reached the server'}
            </Text>
            <Body>
              {result.looksLikeSakai
                ? result.baseUrl
                : `${result.baseUrl}: this doesn’t clearly look like Sakai, but you can still try signing in.`}
            </Body>
            <Body>
              {result.methods.direct
                ? 'Username and password sign-in is available.'
                : 'Use browser sign-in (this server may use single sign-on).'}
            </Body>
          </Card>
          <Button
            title="Continue"
            onPress={() =>
              router.push({
                pathname: '/login',
                params: { baseUrl: result.baseUrl, direct: result.methods.direct ? '1' : '0' },
              })
            }
          />
        </>
      ) : null}
    </Screen>
  );
}
