import { AppIcon } from '@/components/app-icon';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** What's on a day: your rides, seats/requests you're riding in, and repeats of weekly rides. */
export type DayMarks = { driving: number; riding: number; repeats: number };

type Props = {
  /** The seven days shown, Monday first */
  days: Date[];
  /** Today, to highlight it and dim earlier days */
  today: Date;
  marks: (day: Date) => DayMarks;
  /** Index (0 = Monday) of the selected day, or null for none */
  selected: number | null;
  onSelect: (index: number | null) => void;
  /** Weeks from this one: 0 = this week, -1 = last week, … */
  offset: number;
  onOffset: (offset: number) => void;
  minOffset: number;
  maxOffset: number;
  /** Trips shared this week vs the weekly goal; shown for this week only */
  goal?: { done: number; target: number };
  /** Which kinds of dots to explain under the days (default: all) */
  legend?: ('driving' | 'riding' | 'repeats')[];
};

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

function weekTitle(offset: number, monday: Date) {
  if (offset === 0) return 'This week';
  if (offset === 1) return 'Next week';
  if (offset === -1) return 'Last week';
  return `Week of ${monday.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' })}`;
}

/**
 * Monday–Sunday strip with dots for days that have trips. Tap a day to filter the list
 * below it, tap it again to show everything. Arrows move between weeks.
 */
export function WeekStrip({
  days,
  today,
  marks,
  selected,
  onSelect,
  offset,
  onOffset,
  minOffset,
  maxOffset,
  goal,
  legend = ['driving', 'riding', 'repeats'],
}: Props) {
  const theme = useTheme();

  const arrow = (dir: -1 | 1) => {
    const disabled = dir < 0 ? offset <= minOffset : offset >= maxOffset;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={dir < 0 ? 'Previous week' : 'Next week'}
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={8}
        onPress={() => onOffset(offset + dir)}
        style={({ pressed }) => [
          styles.arrow,
          {
            backgroundColor: theme.backgroundSelected,
            opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
          },
        ]}>
        <AppIcon name={dir < 0 ? 'back' : 'next'} size={20} />
      </Pressable>
    );
  };

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        {arrow(-1)}
        <View style={styles.headerText}>
          <ThemedText type="smallBold">{weekTitle(offset, days[0])}</ThemedText>
          {goal ? (
            <ThemedText type="small" themeColor="primary">
              {goal.done} / {goal.target} trips shared
            </ThemedText>
          ) : null}
        </View>
        {arrow(1)}
      </View>

      <View style={styles.days}>
        {days.map((day, i) => {
          const m = marks(day);
          const isToday = sameDay(day, today);
          const isSelected = selected === i;
          const before = day.getTime() < today.getTime() && !isToday;
          const label = day.toLocaleDateString('en-NZ', { weekday: 'short' });
          const total = m.driving + m.riding + m.repeats;
          return (
            <Pressable
              key={day.toDateString()}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${day.toLocaleDateString('en-NZ', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}${total ? `, ${total} trip${total === 1 ? '' : 's'}` : ', no trips'}`}
              onPress={() => onSelect(isSelected ? null : i)}
              style={({ pressed }) => [
                styles.day,
                {
                  backgroundColor: isSelected ? theme.primary : 'transparent',
                  borderColor: isToday && !isSelected ? theme.primary : 'transparent',
                  opacity: pressed ? 0.7 : before && !isSelected ? 0.55 : 1,
                },
              ]}>
              <ThemedText
                type="small"
                style={{ color: isSelected ? theme.primaryText : theme.textSecondary }}>
                {label}
              </ThemedText>
              <ThemedText
                type="smallBold"
                style={[styles.date, { color: isSelected ? theme.primaryText : theme.text }]}>
                {day.getDate()}
              </ThemedText>
              <View style={styles.dots}>
                {m.driving ? (
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: isSelected ? theme.primaryText : theme.primary },
                    ]}
                  />
                ) : null}
                {m.riding ? (
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: isSelected ? theme.primaryText : theme.rider },
                    ]}
                  />
                ) : null}
                {m.repeats ? (
                  <View
                    style={[
                      styles.dot,
                      styles.ring,
                      { borderColor: isSelected ? theme.primaryText : theme.primary },
                    ]}
                  />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.legend}>
        {legend.includes('driving') ? <Legend color={theme.primary} label="Driving" /> : null}
        {legend.includes('riding') ? <Legend color={theme.rider} label="Riding" /> : null}
        {legend.includes('repeats') ? (
          <Legend color={theme.primary} label="Repeats weekly" ring />
        ) : null}
      </View>
    </Card>
  );
}

function Legend({ color, label, ring }: { color: string; label: string; ring?: boolean }) {
  return (
    <View style={styles.legendItem}>
      <View
        style={[
          styles.dot,
          ring ? [styles.ring, { borderColor: color }] : { backgroundColor: color },
        ]}
      />
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  headerText: {
    flex: 1,
    alignItems: 'center',
  },
  arrow: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  days: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.one,
  },
  day: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: Spacing.two,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  date: {
    fontSize: 18,
    fontWeight: 700,
  },
  dots: {
    flexDirection: 'row',
    gap: 3,
    height: 7,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  ring: {
    borderWidth: 1.5,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.three,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
});
