import { Stack } from 'expo-router';

import { useThemeColors } from '@/theme';

export const unstable_settings = { anchor: 'welcome' };

export default function AuthLayout() {
  const colors = useThemeColors();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.ink,
        headerTitleStyle: { color: colors.ink },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Stack.Screen name="welcome" options={{ headerShown: false }} />
      <Stack.Screen name="connect" options={{ title: 'Connect', headerBackTitle: 'Back' }} />
      <Stack.Screen name="login" options={{ title: 'Sign in', headerBackTitle: 'Back' }} />
      <Stack.Screen name="browser-login" options={{ title: 'Sign in', headerBackTitle: 'Back' }} />
    </Stack>
  );
}
