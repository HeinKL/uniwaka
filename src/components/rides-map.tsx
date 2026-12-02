import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import { useTheme } from '@/hooks/use-theme';

import {
  frameKey,
  MAP_PADDING,
  pinColors,
  SELECTED_RING,
  PIN_EMOJI,
  type RidesMapProps,
} from './rides-map.types';

/** Google Maps style that hides shop, café, park and transit icons, keeping the map uncluttered. */
const HIDE_PLACES = [
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
];

/**
 * Native map: Apple Maps on iOS, Google Maps on Android (works in Expo Go). Phones use their own
 * base map because OpenStreetMap's public tile servers block app traffic ("Access blocked");
 * the web map keeps the OpenStreetMap tiles.
 */
export function RidesMap({
  pins,
  selectedId,
  onSelect,
  route,
  fitTo,
  onPinDrag,
  onMapPress,
  padding = MAP_PADDING,
}: RidesMapProps) {
  const theme = useTheme();
  const ref = useRef<MapView>(null);
  const fitRef = useRef(fitTo);
  const paddingRef = useRef(padding);
  const fitKey = frameKey(fitTo, padding);

  const fit = (animated: boolean) => {
    if (fitRef.current.length === 0) return;
    // Padding is in points on both platforms: react-native-maps scales it to pixels on Android
    ref.current?.fitToCoordinates(fitRef.current, { edgePadding: paddingRef.current, animated });
  };

  // Keep the latest points, and re-frame only when they actually change
  useEffect(() => {
    fitRef.current = fitTo;
    paddingRef.current = padding;
  });
  useEffect(() => {
    fit(true);
  }, [fitKey]);

  const first = fitTo[0];

  return (
    <>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        initialRegion={first ? { ...first, latitudeDelta: 0.08, longitudeDelta: 0.08 } : undefined}
        onMapReady={() => fit(false)}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        mapType="standard"
        showsPointsOfInterests={false}
        // Google ignores the line above, so hide its business and place icons with a style
        customMapStyle={Platform.OS === 'android' ? HIDE_PLACES : undefined}
        // Always light, so the pins' colours read the same in dark mode
        userInterfaceStyle="light"
        onPress={(e) => {
          if (e.nativeEvent.action === 'marker-press') return;
          onSelect(null);
          onMapPress?.(e.nativeEvent.coordinate);
        }}>
        {route ? (
          <Polyline
            coordinates={route}
            strokeColor={theme.primary}
            strokeWidth={4}
            lineDashPattern={[8, 6]}
          />
        ) : null}
        {pins.map((pin) => {
          const selected = pin.id === selectedId;
          return (
            <Marker
              // Re-mount on selection or status change so the static marker snapshot updates
              key={`${pin.id}-${selected}-${pin.status ?? ''}-${pin.count ?? 1}`}
              coordinate={pin.coordinate}
              title={pin.title}
              tracksViewChanges={false}
              draggable={pin.draggable}
              onDragEnd={(e) => onPinDrag?.(pin.id, e.nativeEvent.coordinate)}
              onPress={() => onSelect(pin.id)}>
              <View style={styles.pinWrap}>
                <View
                  style={[
                    styles.pin,
                    {
                      backgroundColor: pinColors(pin, theme).fill,
                      borderColor: selected ? SELECTED_RING.color : pinColors(pin, theme).ring,
                      borderWidth: selected ? SELECTED_RING.width : pinColors(pin, theme).ringWidth,
                      opacity: selected ? 1 : pinColors(pin, theme).opacity,
                      transform: [{ scale: selected ? 1.25 : 1 }],
                    },
                  ]}>
                  <Text style={styles.emoji}>{PIN_EMOJI[pin.kind]}</Text>
                </View>
                {pin.count && pin.count > 1 ? (
                  <View style={[styles.count, { backgroundColor: theme.text }]}>
                    <Text style={[styles.countText, { color: theme.background }]}>{pin.count}</Text>
                  </View>
                ) : null}
              </View>
            </Marker>
          );
        })}
      </MapView>
    </>
  );
}

const styles = StyleSheet.create({
  pin: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    margin: 6,
  },
  emoji: {
    fontSize: 18,
  },
  // Room around the pin for the selected scale-up and the count badge
  pinWrap: {
    padding: 2,
  },
  count: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  countText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
