import {
  ArrowUpDown,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Bell,
  Car,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ChevronRight,
  Clock,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  FlaskConical,
  Flag,
  GraduationCap,
  Hand,
  Hourglass,
  House,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Navigation,
  Pencil,
  Play,
  Repeat,
  Sprout,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import type { ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Every icon in the app, as Lucide line icons (never emoji, so they look the same on iOS,
 * Android and web). Use `AppIcon` for one icon and `IconText` for an icon beside a line of text.
 */
const ICONS = {
  // places and people
  pin: MapPin,
  campus: GraduationCap,
  rider: Hand,
  car: Car,
  home: House,
  map: MapIcon,
  locate: LocateFixed,
  flag: Flag,
  // app
  bell: Bell,
  chat: MessageCircle,
  clock: Clock,
  hourglass: Hourglass,
  edit: Pencil,
  sprout: Sprout,
  test: FlaskConical,
  repeat: Repeat,
  // actions
  close: X,
  check: Check,
  back: ChevronLeft,
  next: ChevronRight,
  'chevron-up': ChevronUp,
  'chevron-down': ChevronDown,
  swap: ArrowUpDown,
  play: Play,
  compass: Compass,
  navigate: ArrowUpRight,
  // turn-by-turn
  'turn-straight': ArrowUp,
  'turn-left': CornerUpLeft,
  'turn-right': CornerUpRight,
  'turn-slight-left': ArrowUpLeft,
  'turn-slight-right': ArrowUpRight,
  'turn-around': Undo2,
  'turn-arrive': Flag,
  'turn-go': Navigation,
} satisfies Record<string, LucideIcon>;

export type AppIconName = keyof typeof ICONS;

export function AppIcon({
  name,
  size = 16,
  color,
  themeColor = 'text',
  strokeWidth = 2,
}: {
  name: AppIconName;
  size?: number;
  /** A literal colour (e.g. a status colour) */
  color?: string;
  /** Otherwise a theme colour */
  themeColor?: ThemeColor;
  strokeWidth?: number;
}) {
  const theme = useTheme();
  const Glyph = ICONS[name];
  return <Glyph size={size} color={color ?? theme[themeColor]} strokeWidth={strokeWidth} />;
}

/**
 * An icon beside a line of text, in the text's own colour. Use instead of an emoji at the start
 * of a string. Pass the text's `type` / `themeColor` / `style` as for `ThemedText`.
 */
export function IconText({
  icon,
  children,
  iconSize,
  color,
  themeColor,
  type = 'small',
  numberOfLines,
  style,
  rowStyle,
}: {
  icon: AppIconName;
  children: ReactNode;
  iconSize?: number;
  color?: string;
  themeColor?: ThemeColor;
  type?: 'default' | 'small' | 'smallBold';
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
  rowStyle?: StyleProp<import('react-native').ViewStyle>;
}) {
  const flat = StyleSheet.flatten(style);
  const tint = color ?? (typeof flat?.color === 'string' ? flat.color : undefined);
  return (
    <View style={[styles.line, rowStyle]}>
      <AppIcon
        name={icon}
        size={iconSize ?? (type === 'default' ? 18 : 15)}
        color={tint}
        themeColor={themeColor}
      />
      <ThemedText
        type={type}
        themeColor={themeColor}
        numberOfLines={numberOfLines}
        style={[styles.text, style]}>
        {children}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  text: {
    flexShrink: 1,
  },
});
