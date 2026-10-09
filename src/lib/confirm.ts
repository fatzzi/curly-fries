import { Alert, Platform } from 'react-native';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}

/**
 * Yes/no confirmation that works everywhere. `Alert.alert` does nothing on react-native-web, so the
 * web build falls back to the browser's own confirm dialog.
 */
export function confirmAction(o: ConfirmOptions): Promise<boolean> {
  if (Platform.OS === 'web') {
    const text = o.message ? `${o.title}\n\n${o.message}` : o.title;
    return Promise.resolve(typeof window !== 'undefined' && window.confirm(text));
  }
  return new Promise((resolve) => {
    Alert.alert(
      o.title,
      o.message,
      [
        { text: o.cancelText ?? 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        {
          text: o.confirmText ?? 'OK',
          style: o.destructive ? 'destructive' : 'default',
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
