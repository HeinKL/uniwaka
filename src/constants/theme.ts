/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#000000',
    background: '#ffffff',
    backgroundElement: '#F0F0F3',
    backgroundSelected: '#E0E1E6',
    textSecondary: '#60646C',
    // Brand blue #028DF4; every other blue here is a shade or tint of it
    primary: '#028DF4',
    primaryText: '#ffffff',
    primarySoft: '#E6F3FE',
    border: '#E0E1E6',
    danger: '#D93F3F',
    rider: '#0A5CAD',
    riderText: '#ffffff',
    riderSoft: '#E1EDF8',
    // Rider trip status: available = rider (deep brand blue), requested = yellow, accepted = teal, inactive = grey
    requested: '#E3A008',
    requestedSoft: '#FDF3D0',
    requestedText: '#3D2B00',
    accepted: '#0E9F8E',
    acceptedSoft: '#D5F2EE',
    acceptedText: '#ffffff',
    inactive: '#9AA0A8',
    campus: '#7A2E8E',
    me: '#E8833A',
  },
  dark: {
    text: '#ffffff',
    background: '#000000',
    backgroundElement: '#212225',
    backgroundSelected: '#2E3135',
    textSecondary: '#B0B4BA',
    primary: '#3FA9FF',
    primaryText: '#02111F',
    primarySoft: '#0A2A44',
    border: '#2E3135',
    danger: '#FF6B6B',
    rider: '#8FBDEE',
    riderText: '#06101F',
    riderSoft: '#10253C',
    requested: '#F5C518',
    requestedSoft: '#3A2F08',
    requestedText: '#2A1E00',
    accepted: '#2CCDB8',
    acceptedSoft: '#0B332F',
    acceptedText: '#03201C',
    inactive: '#7C838C',
    campus: '#C77DDB',
    me: '#F5A05F',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
