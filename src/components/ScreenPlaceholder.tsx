import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

interface Props {
  title: string;
  subtitle: string;
}

export function ScreenPlaceholder({ title, subtitle }: Props) {
  return (
    <SafeAreaView className="flex-1 bg-canvas dark:bg-canvas-dark" edges={['top']}>
      <View className="flex-1 gap-2 px-4 pt-6">
        <Text accessibilityRole="header" className="text-3xl font-bold text-ink dark:text-ink-dark">
          {title}
        </Text>
        <Text className="text-base text-ink-muted dark:text-ink-muted-dark">{subtitle}</Text>
      </View>
    </SafeAreaView>
  );
}
