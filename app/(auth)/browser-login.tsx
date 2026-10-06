import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Body } from '@/components/ui';
import { WebViewLogin } from '@/features/auth/WebViewLogin';

export default function BrowserLoginScreen() {
  const { baseUrl } = useLocalSearchParams<{ baseUrl: string }>();
  return (
    <SafeAreaView className="flex-1 bg-canvas dark:bg-canvas-dark" edges={['bottom']}>
      {baseUrl ? <WebViewLogin baseUrl={baseUrl} /> : <Body>Missing server address.</Body>}
    </SafeAreaView>
  );
}
