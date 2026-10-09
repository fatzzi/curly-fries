import { useState } from 'react';
import { Switch, Text, View } from 'react-native';

import { getAuthService, platformDeps } from '@/auth';
import { describeError } from '@/auth/messages';
import { Body, Button, ErrorText, TextField } from '@/components/ui';
import { DirectLoginUnavailableError } from '@/sakai/errors';

interface Props {
  baseUrl: string;
  /** Called after a successful sign-in (route guards also react to the new auth state). */
  onSignedIn?: () => void;
  onUseBrowser: () => void;
  /** Hide the password form when the server is known not to support it. */
  directAvailable?: boolean;
}

/** Username/password sign-in (Strategy A) with an escape hatch to browser login (Strategy B). */
export function LoginForm({ baseUrl, onSignedIn, onUseBrowser, directAvailable = true }: Props) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsBrowser, setNeedsBrowser] = useState(!directAvailable);

  async function submit() {
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await getAuthService().signInDirect({ baseUrl, username, password, remember });
      onSignedIn?.();
    } catch (e) {
      if (e instanceof DirectLoginUnavailableError) setNeedsBrowser(true);
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View className="gap-4">
      {directAvailable ? (
        <>
          <TextField
            label="Username"
            value={username}
            onChangeText={setUsername}
            textContentType="username"
            autoComplete="username"
            returnKeyType="next"
          />
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            textContentType="password"
            autoComplete="current-password"
            returnKeyType="go"
            onSubmitEditing={submit}
          />
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text className="text-base text-ink dark:text-ink-dark">
                Stay signed in on this device
              </Text>
              <Body>
                {platformDeps.supportsBrowserLogin
                  ? 'Saves your password in the phone’s secure storage so the app can sign back in when your session times out.'
                  : 'Saves your password, encrypted, in this browser only so the app can sign back in when your session times out. Leave off on shared or unlocked devices.'}
              </Body>
            </View>
            <Switch
              value={remember}
              onValueChange={setRemember}
              accessibilityLabel="Stay signed in on this device"
            />
          </View>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button title="Sign in" onPress={submit} loading={busy} />
        </>
      ) : null}
      {platformDeps.supportsBrowserLogin ? (
        <>
          <Button
            title="Sign in with browser"
            variant={needsBrowser ? 'primary' : 'secondary'}
            onPress={onUseBrowser}
            disabled={busy}
          />
          <Body>
            Browser login works for single sign-on and multi-factor logins. You type your password
            into your university&apos;s own sign-in page, never into this app.
          </Body>
        </>
      ) : needsBrowser || !directAvailable ? (
        <Body>
          This university may use single sign-on, which the web version can&apos;t do. Use the
          Android app instead.
        </Body>
      ) : null}
      {!directAvailable && error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}
