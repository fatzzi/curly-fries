import { View } from 'react-native';

import { ScreenPlaceholder } from '@/components/ScreenPlaceholder';
import { SessionBanner } from '@/features/auth/SessionBanner';

export default function HomeScreen() {
  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <ScreenPlaceholder title="Home" subtitle="Upcoming deadlines and new files will live here." />
      <View className="absolute inset-x-0 bottom-4">
        <SessionBanner />
      </View>
    </View>
  );
}
