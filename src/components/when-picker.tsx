import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, useColorScheme, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatPickerDay, formatTime } from '@/utils/format';

import { withDate, withTime, type WhenPickerProps } from './when-picker.types';

/**
 * Day and time fields using the phone's own pickers: compact pop-ups on iOS,
 * calendar / clock dialogs on Android. (Web uses the browser's inputs; see .web.tsx.)
 */
export function WhenPicker({
  value,
  onChange,
  minimumDate,
  maximumDate,
  timeLabel,
  timeOnly,
}: WhenPickerProps) {
  const theme = useTheme();
  const scheme = useColorScheme();

  if (Platform.OS === 'ios') {
    const common = {
      value,
      display: 'compact' as const,
      locale: 'en-NZ',
      accentColor: theme.primary,
      themeVariant: scheme === 'dark' ? ('dark' as const) : ('light' as const),
    };
    return (
      <View style={styles.row}>
        {timeOnly ? null : (
          <Box label="Day" wide>
            <DateTimePicker
              {...common}
              mode="date"
              minimumDate={minimumDate}
              maximumDate={maximumDate}
              onValueChange={(_, d) => onChange(withDate(value, d))}
            />
          </Box>
        )}
        <Box label={timeLabel}>
          <DateTimePicker
            {...common}
            mode="time"
            minuteInterval={5}
            onValueChange={(_, d) => onChange(withTime(value, d))}
          />
        </Box>
      </View>
    );
  }

  // Android: tap a field to open the system dialog
  const open = (mode: 'date' | 'time') =>
    DateTimePickerAndroid.open({
      value,
      mode,
      minimumDate,
      maximumDate,
      is24Hour: false,
      minuteInterval: 5,
      onValueChange: (_, d) => onChange(mode === 'date' ? withDate(value, d) : withTime(value, d)),
    });

  return (
    <View style={styles.row}>
      {timeOnly ? null : (
        <Box label="Day" wide>
          <FieldButton text={formatPickerDay(value)} onPress={() => open('date')} />
        </Box>
      )}
      <Box label={timeLabel}>
        <FieldButton text={formatTime(value.toISOString())} onPress={() => open('time')} />
      </Box>
    </View>
  );
}

function Box({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <View style={[styles.box, wide && styles.boxWide]}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <View style={styles.boxBody}>{children}</View>
    </View>
  );
}

function FieldButton({ text, onPress }: { text: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.field,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
          opacity: pressed ? 0.7 : 1,
        },
      ]}>
      <ThemedText numberOfLines={1} style={styles.fieldText}>
        {text}
      </ThemedText>
      <ThemedText themeColor="textSecondary">▾</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
  },
  box: {
    flexGrow: 1,
    flexBasis: 100,
    gap: Spacing.two,
  },
  // The day ("Today, Tue 15 Dec") needs more room than the time
  boxWide: {
    flexGrow: 2,
    flexBasis: 185,
  },
  boxBody: {
    alignItems: 'flex-start',
  },
  field: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  fieldText: {
    flex: 1,
  },
});
