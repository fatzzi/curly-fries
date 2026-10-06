import { useRouter } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { useAuth } from '@/auth';

/** Shown when the Sakai session expired and could not be renewed silently. Local data stays usable. */
export function SessionBanner() {
  const status = useAuth((s) => s.status);
  const router = useRouter();
  if (status !== 'sessionExpired') return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Session expired. Sign in again."
      onPress={() => router.push('/relogin')}
      className="mx-4 mt-2 min-h-[44px] justify-center rounded-card bg-fry-100 px-4 py-2 dark:bg-fry-700"
    >
      <Text className="text-sm font-medium text-ink dark:text-ink-dark">
        Your session expired. Tap to sign in again.
      </Text>
    </Pressable>
  );
}
