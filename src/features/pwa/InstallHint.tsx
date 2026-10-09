import { Text } from 'react-native';

import { Body, Card } from '@/components/ui';
import { shouldShowIosInstallHint } from '@/lib/pwa';

/** iPhone Safari only: explains how to install the web app so it behaves like a real app. */
export function InstallHint() {
  if (!shouldShowIosInstallHint()) return null;
  return (
    <Card>
      <Text className="text-base font-semibold text-ink dark:text-ink-dark">
        Install on your iPhone
      </Text>
      <Body>
        Tap the Share button in Safari, then &quot;Add to Home Screen&quot;. Open Curly Fries from
        the new icon: it runs full screen, works offline, and your data is kept safely.
      </Body>
    </Card>
  );
}
