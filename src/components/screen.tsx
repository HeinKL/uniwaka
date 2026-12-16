import type { ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ModeSwitch } from '@/components/mode-switch';
import { ThemedText } from '@/components/themed-text';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type ScreenProps = {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  /** Optional element shown to the right of the title, e.g. an action button. */
  headerRight?: ReactNode;
  /** Set false for screens pushed on the stack (no tab bar below). */
  withTabBar?: boolean;
  /** Pad for the status bar / notch. Defaults to `withTabBar` (stack screens have a header). */
  safeTop?: boolean;
  /** Show the app-wide Rider | Driver switch at the top (the main tab pages). */
  modeSwitch?: boolean;
};

/**
 * Distance from the top of the screen to the first thing on a page: below the status bar on
 * phones, below the tab bar on web. Home uses it too, so the mode switch sits in the same place.
 */
export function useTopInset() {
  const insets = useSafeAreaInsets();
  return Platform.OS === 'web' ? Spacing.six + Spacing.three : insets.top + Spacing.three;
}

/** Scrollable, safe-area-aware page container shared by every screen. */
export function Screen({
  title,
  subtitle,
  children,
  headerRight,
  withTabBar = true,
  safeTop = withTabBar,
  modeSwitch = false,
}: ScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  // On iOS, stack and modal headers are translucent and float over the content. Let the
  // scroll view inset itself below the header (and above the home indicator) natively.
  const iosUnderHeader = Platform.OS === 'ios' && !safeTop;
  const paddingTop = useTopInset();
  // Tab pages leave room for the floating bell button (52 pt) so it never covers the end of the
  // page. On Android the page already stops at the tab bar; iOS scrolls under it.
  const tabRoom =
    Platform.OS === 'android' ? 52 + Spacing.three : BottomTabInset + 52 + Spacing.two;
  const paddingBottom =
    (iosUnderHeader || (withTabBar && Platform.OS === 'android') ? 0 : insets.bottom) +
    (withTabBar ? tabRoom : 0) +
    Spacing.three;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.background }}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior={iosUnderHeader ? 'automatic' : 'never'}
      contentContainerStyle={[
        styles.content,
        { paddingTop: safeTop ? paddingTop : Spacing.three, paddingBottom },
      ]}>
      <View style={styles.inner}>
        {modeSwitch ? <ModeSwitch /> : null}
        {title ? (
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <ThemedText style={styles.title}>{title}</ThemedText>
              {headerRight}
            </View>
            {subtitle ? <ThemedText themeColor="textSecondary">{subtitle}</ThemedText> : null}
          </View>
        ) : null}
        {children}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  inner: {
    flex: 1,
    maxWidth: MaxContentWidth,
    gap: Spacing.three,
  },
  header: {
    gap: Spacing.one,
    marginBottom: Spacing.one,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  title: {
    flexShrink: 1,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: 800,
    letterSpacing: -0.4,
  },
});
