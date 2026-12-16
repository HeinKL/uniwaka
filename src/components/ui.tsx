import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { AppIcon, type AppIconName } from '@/components/app-icon';
import { ThemedText } from '@/components/themed-text';
import { Spacing, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { initials } from '@/utils/format';

export function Icon({
  name,
  size = 16,
  color = 'textSecondary',
}: {
  name: SymbolViewProps['name'];
  size?: number;
  color?: ThemeColor;
}) {
  const theme = useTheme();
  return <SymbolView name={name} size={size} tintColor={theme[color]} />;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }, style]}>
      {children}
    </View>
  );
}

type ButtonProps = {
  label: string;
  /** A Lucide icon before the label */
  icon?: AppIconName;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
};

export function Button({ label, icon, onPress, variant = 'primary', disabled }: ButtonProps) {
  const theme = useTheme();
  // Uniwaka's look: brand-blue pill for the one main action, light blue (a tint) for the rest
  const bg =
    variant === 'primary'
      ? theme.primary
      : variant === 'danger'
        ? 'transparent'
        : theme.primarySoft;
  const fg =
    variant === 'primary' ? theme.primaryText : variant === 'danger' ? theme.danger : theme.primary;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
        variant === 'danger' && { borderWidth: 1, borderColor: theme.danger },
      ]}>
      {icon ? <AppIcon name={icon} size={18} color={fg} /> : null}
      <ThemedText style={[styles.buttonLabel, { color: fg }]}>{label}</ThemedText>
    </Pressable>
  );
}

export function Chip({
  label,
  icon,
  selected,
  onPress,
}: {
  label: string;
  icon?: AppIconName;
  selected?: boolean;
  onPress?: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? theme.primary : theme.backgroundSelected,
          opacity: pressed ? 0.7 : 1,
        },
      ]}>
      {icon ? (
        <AppIcon name={icon} size={15} color={selected ? theme.primaryText : theme.text} />
      ) : null}
      <ThemedText type="small" style={{ color: selected ? theme.primaryText : theme.text }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.primarySoft },
      ]}>
      <ThemedText style={{ color: theme.primary, fontWeight: 700, fontSize: size * 0.38 }}>
        {initials(name)}
      </ThemedText>
    </View>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <TextInput
        placeholderTextColor={theme.textSecondary}
        {...props}
        style={[
          styles.input,
          {
            color: theme.text,
            backgroundColor: theme.primarySoft,
            borderColor: theme.primarySoft,
          },
          props.multiline && { minHeight: 88, textAlignVertical: 'top' },
          props.style,
        ]}
      />
    </View>
  );
}

export function ProgressBar({ value, max }: { value: number; max: number }) {
  const theme = useTheme();
  const pct = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  return (
    <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
      <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: theme.primary }]} />
    </View>
  );
}

/** Small rounded action, e.g. "+ Offer" in a screen header. */
export function PillButton({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: theme.primary, opacity: pressed ? 0.75 : 1 },
      ]}>
      <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

export function SectionLabel({ children }: { children: string }) {
  return (
    <ThemedText type="heading" style={styles.sectionLabel}>
      {children}
    </ThemedText>
  );
}

/** Red notification count in a circle (hidden when 0). Position it with `style`. */
export function Badge({ count, style }: { count: number; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  if (!count) return null;
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: theme.danger, borderColor: theme.backgroundElement },
        style,
      ]}>
      <ThemedText style={styles.badgeText}>{count > 9 ? '9+' : count}</ThemedText>
    </View>
  );
}

/**
 * Uniwaka's route card, laid out like a ride app's pickup / drop-off pair: two stacked rows joined
 * by a line, each a place name on one line (cut with … if long) and, on the right, a short note
 * such as the time. `from` is the top row (your spot when going to Unitec, Unitec when going
 * home). Pass `onFlip` for the up-down swap button.
 */
export function Ribbon({
  from,
  fromIcon,
  fromNote,
  to,
  toIcon,
  toNote,
  onPress,
  onFlip,
}: {
  from: string;
  /** Icon before the `from` name (a pin for your spot, the campus cap for Unitec) */
  fromIcon?: AppIconName;
  fromNote?: string;
  to: string;
  toIcon?: AppIconName;
  toNote?: string;
  onPress?: () => void;
  /** Shows a swap button to flip direction */
  onFlip?: () => void;
}) {
  const theme = useTheme();
  const end = (title: string, icon: AppIconName | undefined, note: string | undefined) => (
    <View style={styles.ribbonEnd}>
      <View style={styles.ribbonIcon}>
        {icon ? <AppIcon name={icon} size={20} themeColor="primary" /> : null}
      </View>
      <ThemedText type="heading" numberOfLines={1} style={styles.ribbonName}>
        {title}
      </ThemedText>
      {note ? (
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {note}
        </ThemedText>
      ) : null}
    </View>
  );
  return (
    <View style={[styles.ribbon, { backgroundColor: theme.primarySoft }]}>
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={`${from} to ${to}${onPress ? '. Change' : ''}`}
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => [styles.ribbonMain, pressed && { opacity: 0.7 }]}>
        {end(from, fromIcon, fromNote)}
        <View style={styles.ribbonJoin}>
          <View style={styles.ribbonIcon}>
            <View style={[styles.ribbonLine, { backgroundColor: theme.primary }]} />
          </View>
          <View style={[styles.ribbonRule, { backgroundColor: theme.border }]} />
        </View>
        {end(to, toIcon, toNote)}
      </Pressable>
      {onFlip ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Swap direction"
          onPress={onFlip}
          hitSlop={6}
          style={({ pressed }) => [
            styles.flip,
            { backgroundColor: theme.background, opacity: pressed ? 0.7 : 1 },
          ]}>
          <AppIcon name="swap" size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** An icon in a light-blue circle, the left side of a list row. */
export function IconCircle({ icon, size = 36 }: { icon: AppIconName; size?: number }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.primarySoft },
      ]}>
      <AppIcon name={icon} size={size * 0.5} themeColor="primary" />
    </View>
  );
}

/**
 * A list row: something on the left (avatar or icon), a title and line under it, and something
 * on the right. Rows are separated by a thin line; pass `first` to the top one.
 */
export function Row({
  left,
  title,
  subtitle,
  right,
  onPress,
  first,
}: {
  left?: ReactNode;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
  first?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
        pressed && { opacity: 0.6 },
      ]}>
      {left}
      <View style={{ flex: 1 }}>
        <ThemedText type="bodyBold" numberOfLines={2}>
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={3}>
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {right}
    </Pressable>
  );
}

/** Free seats as dots: ● taken, ○ free. */
export function SeatDots({ taken, total }: { taken: number; total: number }) {
  const theme = useTheme();
  return (
    <ThemedText
      accessibilityLabel={`${total - taken} of ${total} seats free`}
      style={{ color: theme.primary, letterSpacing: 2, fontSize: 12 }}>
      {'●'.repeat(Math.min(taken, total))}
      {'○'.repeat(Math.max(0, total - taken))}
    </ThemedText>
  );
}

/** A small rounded label, e.g. "Free" or a status. Defaults to a light-blue tint with brand-blue text. */
export function Tag({
  label,
  icon,
  bg,
  fg,
}: {
  label: string;
  icon?: AppIconName;
  bg?: string;
  fg?: string;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.tag, { backgroundColor: bg ?? theme.primarySoft }]}>
      {icon ? (
        <AppIcon name={icon} size={13} color={fg ?? theme.primary} strokeWidth={2.5} />
      ) : null}
      <ThemedText type="small" style={{ color: fg ?? theme.primary, fontWeight: 800 }}>
        {label}
      </ThemedText>
    </View>
  );
}

/** A two-way switch, e.g. Rider | Driver or To | From Unitec. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  small,
  style,
}: {
  /** `badge`: a notification count shown on that option (hidden when 0) */
  options: { value: T; label: string; icon?: AppIconName; badge?: number }[];
  value: T;
  onChange: (v: T) => void;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.segmented, { backgroundColor: theme.backgroundSelected }, style]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={
              o.badge ? `${o.label}, ${o.badge} new request${o.badge === 1 ? '' : 's'}` : o.label
            }
            onPress={() => onChange(o.value)}
            style={[
              styles.segment,
              small && styles.segmentSmall,
              on && { backgroundColor: theme.primary },
            ]}>
            {o.icon ? (
              <AppIcon name={o.icon} size={16} color={on ? theme.primaryText : theme.text} />
            ) : null}
            <ThemedText
              type={small ? 'small' : 'smallBold'}
              style={{ color: on ? theme.primaryText : theme.text }}>
              {o.label}
            </ThemedText>
            <Badge count={o.badge ?? 0} style={styles.segmentBadge} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  ribbon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: 18,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 10,
  },
  ribbonMain: { flex: 1 },
  ribbonEnd: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32 },
  ribbonIcon: { width: 20, alignItems: 'center' },
  ribbonName: { flex: 1 },
  ribbonJoin: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 12 },
  ribbonLine: { width: 2, height: 12, borderRadius: 1, opacity: 0.45 },
  ribbonRule: { flex: 1, height: StyleSheet.hairlineWidth },
  flip: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 2,
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: 999,
    padding: 3,
    gap: 3,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 999,
  },
  segmentSmall: {
    paddingVertical: 6,
  },
  segmentBadge: {
    top: -6,
    right: 6,
  },
  badge: {
    position: 'absolute',
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#fff',
    fontSize: 11,
    lineHeight: 14,
    fontWeight: 700,
  },
  card: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  button: {
    minHeight: 50,
    borderRadius: 999,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  buttonLabel: {
    fontWeight: 800,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: {
    gap: Spacing.one,
  },
  input: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  track: {
    height: 10,
    borderRadius: 5,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 5,
  },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  sectionLabel: {
    marginTop: Spacing.three,
  },
});
