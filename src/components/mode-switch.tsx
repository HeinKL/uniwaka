import { StyleSheet } from 'react-native';

import { Segmented } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useMode, type Mode } from '@/store/mode';

/** Same size on every page, so the switch never moves when changing tabs. */
export const MODE_SWITCH_WIDTH = 220;

/**
 * The app-wide Rider | Driver switch. Sits top-left on Home, Trips and Profile. It never shows a
 * count: waiting requests are counted on the bell notifications button only.
 */
export function ModeSwitch({
  floating,
  onChange,
}: {
  /** Over the map (Home): solid background and a shadow */
  floating?: boolean;
  onChange?: (mode: Mode) => void;
}) {
  const theme = useTheme();
  const [mode, setMode] = useMode();

  return (
    <Segmented
      options={[
        { value: 'riding', label: 'Rider', icon: 'rider' },
        { value: 'driving', label: 'Driver', icon: 'car' },
      ]}
      value={mode}
      onChange={(m) => {
        setMode(m);
        onChange?.(m);
      }}
      style={[
        styles.switch,
        floating && [styles.floating, { backgroundColor: theme.backgroundElement }],
      ]}
    />
  );
}

const styles = StyleSheet.create({
  switch: {
    width: MODE_SWITCH_WIDTH,
    alignSelf: 'flex-start',
  },
  floating: {
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
  },
});
