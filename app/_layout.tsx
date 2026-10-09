import '../global.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { getAuthService, useAuth } from '@/auth';
import { DbProvider } from '@/db/DbProvider';
import { registerServiceWorker } from '@/lib/pwa';
// Defines the background task at module load so the OS can start it (no-op on the web).
import { applyBackgroundSync } from '@/sync/background';
import { useAutoSync } from '@/sync/useAutoSync';
import { useThemeColors } from '@/theme';

/** Restores the session at launch, then shows the app or onboarding depending on auth state. */
function AuthGate() {
  const status = useAuth((s) => s.status);
  const colors = useThemeColors();

  useEffect(() => {
    void getAuthService().init();
  }, []);

  useAutoSync();
  useEffect(() => {
    if (status !== 'loading') void applyBackgroundSync(status === 'signedIn');
  }, [status]);

  if (status === 'loading') {
    return (
      <View className="flex-1 items-center justify-center bg-canvas dark:bg-canvas-dark">
        <ActivityIndicator />
      </View>
    );
  }

  // An expired session still shows the app (offline-first): the user is nudged to sign in again.
  const inApp = status !== 'signedOut';

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        // Headers follow the light/dark theme (the default header is always white).
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.ink,
        headerTitleStyle: { color: colors.ink },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Stack.Protected guard={inApp}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="relogin" options={{ presentation: 'modal' }} />
        <Stack.Screen name="debug" options={{ headerShown: true, title: 'Developer' }} />
        <Stack.Screen name="deadline/[id]" options={{ headerShown: true, title: 'Deadline' }} />
        <Stack.Screen name="course/[id]" options={{ headerShown: true, title: 'Course' }} />
        <Stack.Screen name="file/[id]" options={{ headerShown: true, title: 'File' }} />
        <Stack.Screen name="search" options={{ headerShown: true, title: 'Search' }} />
        <Stack.Screen
          name="deadline/new"
          options={{ headerShown: true, title: 'New deadline', presentation: 'modal' }}
        />
      </Stack.Protected>
      <Stack.Protected guard={!inApp}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());

  useEffect(() => {
    registerServiceWorker();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <DbProvider>
            <StatusBar style="auto" />
            <AuthGate />
          </DbProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
