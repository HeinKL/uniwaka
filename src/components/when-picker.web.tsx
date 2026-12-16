import type { CSSProperties } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { withDate, withTime, type WhenPickerProps } from './when-picker.types';

const pad = (n: number) => String(n).padStart(2, '0');
const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toTimeInput = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Web: the browser's own date and time inputs (the native picker package doesn't support web). */
export function WhenPicker({
  value,
  onChange,
  minimumDate,
  maximumDate,
  timeLabel,
  timeOnly,
}: WhenPickerProps) {
  const theme = useTheme();
  const input: CSSProperties = {
    font: 'inherit',
    fontSize: 16,
    color: theme.text,
    backgroundColor: theme.backgroundElement,
    border: `1px solid ${theme.border}`,
    borderRadius: 12,
    padding: '11px 14px',
    width: '100%',
    boxSizing: 'border-box',
    colorScheme: 'light dark',
  };

  return (
    <View style={styles.row}>
      {timeOnly ? null : (
        <View style={styles.box}>
          <ThemedText type="smallBold">Day</ThemedText>
          <input
            type="date"
            aria-label="Day"
            style={input}
            value={toDateInput(value)}
            min={toDateInput(minimumDate)}
            max={toDateInput(maximumDate)}
            onChange={(e) => {
              const [y, m, d] = e.target.value.split('-').map(Number);
              if (y && m && d) onChange(withDate(value, new Date(y, m - 1, d)));
            }}
          />
        </View>
      )}
      <View style={styles.box}>
        <ThemedText type="smallBold">{timeLabel}</ThemedText>
        <input
          type="time"
          aria-label={timeLabel}
          style={input}
          step={300}
          value={toTimeInput(value)}
          onChange={(e) => {
            const [h, m] = e.target.value.split(':').map(Number);
            if (Number.isFinite(h) && Number.isFinite(m)) {
              const t = new Date(value);
              t.setHours(h, m, 0, 0);
              onChange(withTime(value, t));
            }
          }}
        />
      </View>
    </View>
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
    flexBasis: 150,
    gap: Spacing.two,
  },
});
