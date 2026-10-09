import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { initWebDb } from './client.web';

/** Web: loads the WASM database from IndexedDB and applies migrations before rendering the app. */
export function DbProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'loading' | 'ready' | { error: string }>('loading');

  useEffect(() => {
    initWebDb()
      .then(() => setState('ready'))
      .catch((e: unknown) =>
        setState({ error: e instanceof Error ? e.message : 'Could not open the local database.' }),
      );
  }, []);

  if (typeof state === 'object') {
    return (
      <View className="flex-1 items-center justify-center bg-canvas p-6 dark:bg-canvas-dark">
        <Text className="text-center text-base text-ink dark:text-ink-dark">
          Could not open the local database: {state.error}
        </Text>
      </View>
    );
  }
  if (state === 'loading') {
    return (
      <View className="flex-1 items-center justify-center bg-canvas dark:bg-canvas-dark">
        <ActivityIndicator />
      </View>
    );
  }
  return <>{children}</>;
}
