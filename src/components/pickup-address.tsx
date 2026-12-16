import { IconText } from '@/components/app-icon';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { Coord } from '@/data/types';
import { useTheme } from '@/hooks/use-theme';
import { streetAddress } from '@/utils/place-search';

/** Driving directions to a point in the phone's own maps app (Apple Maps on iPhone, else Google). */
export function directionsUrl({ latitude, longitude }: Coord) {
  const to = `${latitude},${longitude}`;
  return Platform.OS === 'ios'
    ? `http://maps.apple.com/?daddr=${to}&dirflg=d`
    : `https://www.google.com/maps/dir/?api=1&destination=${to}&travelmode=driving`;
}

/**
 * A rider's pickup (or drop-off) for the driver who accepted them: the spot's name, its full
 * street address, and a Directions button that opens the phone's maps app. Only shown after
 * accepting; before that the driver sees just the spot name.
 */
export function PickupAddress({ place, spot }: { place: string; spot: Coord }) {
  const theme = useTheme();
  const [address, setAddress] = useState<string | null | undefined>(undefined);
  const key = `${spot.latitude},${spot.longitude}`;

  useEffect(() => {
    let active = true;
    streetAddress(spot).then((a) => active && setAddress(a));
    return () => {
      active = false;
    };
    // Look up again only when the point itself changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <IconText icon="pin" type="smallBold">
          {place}
        </IconText>
        {address === undefined ? (
          <ThemedText type="small" themeColor="textSecondary">
            Finding the street address…
          </ThemedText>
        ) : address && address !== place ? (
          <ThemedText type="small" themeColor="textSecondary" selectable>
            {address}
          </ThemedText>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Directions to ${address ?? place}`}
        onPress={() => Linking.openURL(directionsUrl(spot))}
        hitSlop={6}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: theme.primarySoft, opacity: pressed ? 0.7 : 1 },
        ]}>
        <ThemedText type="smallBold" themeColor="primary">
          Directions
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  button: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
});
