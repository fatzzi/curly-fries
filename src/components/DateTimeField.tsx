import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { format } from 'date-fns';
import { Platform, Pressable, Text, View } from 'react-native';

interface Props {
  label: string;
  value: Date;
  onChange: (d: Date) => void;
}

/** Date + time input. Android opens the system dialogs (date, then time); iOS shows a compact picker. */
export function DateTimeField({ label, value, onChange }: Props) {
  if (Platform.OS === 'android') {
    const pick = () =>
      DateTimePickerAndroid.open({
        value,
        mode: 'date',
        onChange: (e, date) => {
          if (e.type !== 'set' || !date) return;
          DateTimePickerAndroid.open({
            value: date,
            mode: 'time',
            onChange: (e2, time) => {
              if (e2.type === 'set' && time) onChange(time);
            },
          });
        },
      });
    return (
      <View className="gap-1">
        <Text className="text-sm font-medium text-ink dark:text-ink-dark">{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${format(value, 'PPPp')}. Change`}
          onPress={pick}
          className="min-h-[48px] justify-center rounded-card border border-[#EADFCB] bg-surface px-3 dark:border-[#3A3126] dark:bg-surface-dark"
        >
          <Text className="text-base text-ink dark:text-ink-dark">
            {format(value, 'EEE d MMM yyyy, h:mm a')}
          </Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View className="gap-1">
      <Text className="text-sm font-medium text-ink dark:text-ink-dark">{label}</Text>
      <DateTimePicker
        accessibilityLabel={label}
        value={value}
        mode="datetime"
        display="compact"
        onChange={(_e, d) => d && onChange(d)}
        style={{ alignSelf: 'flex-start' }}
      />
    </View>
  );
}
