import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import type { ReactNode } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import migrations from '../../drizzle/migrations';
import { getDb } from './client';

/** Opens the database and applies pending migrations before rendering the app. */
export function DbProvider({ children }: { children: ReactNode }) {
  // getDb() returns the app's expo-sqlite database; the migrator needs the concrete driver type.
  const { success, error } = useMigrations(getDb() as any, migrations);

  if (error) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas p-6 dark:bg-canvas-dark">
        <Text className="text-center text-base text-ink dark:text-ink-dark">
          Could not open the local database: {error.message}
        </Text>
      </View>
    );
  }
  if (!success) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas dark:bg-canvas-dark">
        <ActivityIndicator />
      </View>
    );
  }
  return <>{children}</>;
}
