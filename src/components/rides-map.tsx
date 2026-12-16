import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import { AppIcon } from '@/components/app-icon';
import { useTheme } from '@/hooks/use-theme';

import {
  frameKey,
  MAP_PADDING,
  pinColors,
  SELECTED_RING,
  PIN_ICON,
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
            <PinMarker
              // Re-mount on selection or status change so the marker image is drawn again
              key={`${pin.id}-${selected}-${pin.status ?? ''}-${pin.count ?? 1}`}
              pin={pin}
              selected={selected}
              onSelect={onSelect}
              onPinDrag={onPinDrag}
            />
          );
        })}
      </MapView>
    </>
  );
}

type PinMarkerProps = {
  pin: RidesMapProps['pins'][number];
  selected: boolean;
  onSelect: RidesMapProps['onSelect'];
  onPinDrag: RidesMapProps['onPinDrag'];
};

/**
 * One pin. A map marker is drawn once as an image; the SVG icon inside needs a moment to paint,
 * so the marker tracks its view for a short while after it mounts, then stops (cheaper).
 */
function PinMarker({ pin, selected, onSelect, onPinDrag }: PinMarkerProps) {
  const theme = useTheme();
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), 500);
    return () => clearTimeout(timer);
  }, []);
  const colors = pinColors(pin, theme);
  return (
    <Marker
      coordinate={pin.coordinate}
      title={pin.title}
      tracksViewChanges={!settled}
      draggable={pin.draggable}
      onDragEnd={(e) => onPinDrag?.(pin.id, e.nativeEvent.coordinate)}
      onPress={() => onSelect(pin.id)}>
      <View style={styles.pinWrap}>
        <View
          style={[
            styles.pin,
            // A bigger pin rather than a scale transform, which the marker image clips
            selected && styles.pinSelected,
            {
              backgroundColor: colors.fill,
              borderColor: selected ? SELECTED_RING.color : colors.ring,
              borderWidth: selected ? SELECTED_RING.width : colors.ringWidth,
              opacity: selected ? 1 : colors.opacity,
            },
          ]}>
          <AppIcon name={PIN_ICON[pin.kind]} size={20} color="#fff" strokeWidth={2.2} />
        </View>
        {pin.count && pin.count > 1 ? (
          <View style={[styles.count, { backgroundColor: theme.text }]}>
            <Text style={[styles.countText, { color: theme.background }]}>{pin.count}</Text>
          </View>
        ) : null}
      </View>
    </Marker>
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
  pinSelected: {
    width: 46,
    height: 46,
    borderRadius: 23,
    margin: 2,
  },
  // Room around the pin for the count badge and the selected ring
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
