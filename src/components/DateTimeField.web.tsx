import { format } from 'date-fns';
import { createElement } from 'react';
import { Text, View } from 'react-native';

import { useThemeColors } from '@/theme';

interface Props {
  label: string;
  value: Date;
  onChange: (d: Date) => void;
}

/**
 * Browsers have a native date-time input (on iPhone it opens Safari's date wheels), which is better
 * than any JS picker. `datetime-local` values are in the device's local time.
 */
export function DateTimeField({ label, value, onChange }: Props) {
  const colors = useThemeColors();
  return (
    <View className="gap-1">
      <Text className="text-sm font-medium text-ink dark:text-ink-dark">{label}</Text>
      {createElement('input', {
        type: 'datetime-local',
        'aria-label': label,
        value: format(value, "yyyy-MM-dd'T'HH:mm"),
        onChange: (e: { target: { value: string } }) => {
          const d = new Date(e.target.value);
          if (!Number.isNaN(d.getTime())) onChange(d);
        },
        style: {
          minHeight: 48,
          fontSize: 16,
          padding: '0 12px',
          borderRadius: 14,
          border: `1px solid ${colors.border}`,
          background: 'transparent',
          color: colors.ink,
          colorScheme: 'light dark',
        },
      })}
    </View>
  );
}
